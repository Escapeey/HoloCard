/* capture_probes.mjs — 节点级对照：网页着色器探针（uTruth 2..7）vs Blender 节点探针（docs/analysis/probe_*.json）。
 *
 * probe_blend.py 在 Blender 里把节点输出直接接到发光材质上、正交正面渲染成浮点 EXR，取样点与本测试逐像素对齐：
 *   探针 2 = 沃罗诺伊距离 D        探针 3 = 相位渐变（颜色转浮点=亮度）   探针 4 = 镭射色
 *   探针 5 = 图片 A 遮罩           探针 6 = 图片 B 遮罩                   探针 7 = 前三倍频程距离和（确定性部分）
 * 前置: node test/with-browser.mjs test/capture_probes.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newTab, connect, sleep } from "./cdp.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +process.env.PORT || 8767;
const CDP = +process.env.CDP_PORT || 9222;
const SITE = `http://localhost:${PORT}/`;
const FRONT_SCALE = 1920 / 4.4;
const SQRT3 = 1.7320508075688772;

// 密集镭射的 D = (Σd0..d5 + 0.5·d6) / (6.5·√3/2)。第 3、4 倍频程坐标 1e6~4e7，float32 间距 0.06~4 格，
// 两侧的插值舍入不同 ⇒ 单个倍频程可差 ≤0.5 格 ⇒ D 最多差 0.5/5.629 = 0.089；相位/镭射色再经陡峭色带放大，只做上限守卫。
const CASES = [
  { key: "twin", blend: "双面闪卡", effect: "twin", probes: [
    { mode: 2, socket: "沃罗诺伊纹理.Distance", max: 0.008 },
    { mode: 3, socket: "颜色渐变.002.Color", max: 0.008 },
    { mode: 4, socket: "颜色渐变.003.Color", max: 0.008 },
    { mode: 5, socket: "颜色渐变.001.Color", max: 0.008 },
    { mode: 6, socket: "颜色渐变.Color", max: 0.008 },
  ] },
  // 玻璃碎片：探针 2 = 混合着色器因子 f，3 = 自发光颜色，4 = 视角带（= 运算.003 / 10），5 = 碎片格色，6 = 细噪声距离，7 = PINGPONG
  { key: "glass", blend: "玻璃碎片镭射", effect: "glass", pageMode: "single", probes: [
    { mode: 5, socket: "沃罗诺伊纹理.Color", scale: 0.5, max: 0.01 }, // 探针输出减半（未归一化值可 >1）
    { mode: 6, socket: "沃罗诺伊纹理.001.Distance", scale: 0.5, max: 0.01 },
    { mode: 7, socket: "运算.002.Value", max: 0.01 },
    { mode: 2, socket: "混合.004.Result", max: 0.02 },
    { mode: 4, socket: "运算.003.Value", scale: 0.1, max: 0.01 },
    { mode: 3, socket: "色相/饱和度/明度.Color", max: 0.012 }, // GPU 的 sin/cos 精度约 1e-3
  ] },
  { key: "dense", blend: "密集镭射", effect: "dense", probes: [
    { mode: 7, row: { file: "probe_密集镭射_row.json", detail: 2, norm: 6.5 * SQRT3 / 2 }, max: 0.004 },
    { mode: 2, socket: "沃罗诺伊纹理.Distance", max: 0.09, mean: 0.02 },
    { mode: 3, socket: "颜色渐变.003.Color", max: 0.2 },
    { mode: 4, socket: "颜色渐变.002.Color", max: 0.7 },
    { mode: 5, socket: "颜色渐变.Color", max: 0.002 },
    { mode: 6, socket: "颜色渐变.001.Color", max: 0.002 },
  ] },
];

let fail = 0;
const check = (name, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

const tab = await newTab("about:blank", CDP);
const c = connect(tab.webSocketDebuggerUrl);
await c.open;
await c.send("Page.enable");
await c.send("Runtime.enable");
await c.send("Log.enable");
await c.send("Network.enable");
await c.send("Network.setCacheDisabled", { cacheDisabled: true });

async function readWeb(effect, mode, pts, pageMode) {
  await c.send("Page.navigate", { url: SITE + `?preset=Claude&b=DeepSeek&mode=${pageMode || "dual"}&effect=${effect}&fix=1&w=1080&h=1920&scale=${FRONT_SCALE}&dist=10&ortho=1&probe=${mode}` });
  await c.waitEvent("Page.loadEventFired");
  await c.until(`!!(window.HoloApp && HoloApp.state.a && (HoloApp.state.mode === "single" || HoloApp.state.b) && HoloApp.renderer && HoloApp.renderer.hasImages())`, 60000);
  await sleep(150);
  return JSON.parse(await c.eval(`(() => {
    HoloApp.generate();
    const p = HoloApp.readPixels(), lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const pts = ${JSON.stringify(pts)};
    return JSON.stringify(pts.map((q) => { const i = ((1920 - 1 - q.y) * 1080 + q.x) * 4; return [lin(p[i]), lin(p[i + 1]), lin(p[i + 2])]; }));
  })()`));
}

function report(name, web, bl, pts) {
  let sum = 0, max = 0, n = 0, worst = "";
  pts.forEach((q, i) => {
    const b = bl[i];
    for (let k = 0; k < 3; k++) {
      const d = Math.abs(web[i][k] - b[k]);
      sum += d; n++;
      if (d > max) { max = d; worst = `${q.k} web=${web[i].map((v) => v.toFixed(4))} blender=${b.map((v) => v.toFixed(4))}`; }
    }
  });
  return { mean: sum / n, max, worst };
}

for (const cs of CASES) {
  for (const pr of cs.probes) {
    let pts, bl, label;
    if (pr.row) {
      // 逐行探针：Blender 在 Detail=2 时的归一化距离 D2 = (d0+d1+d2)/(3·√3/2) → 前三倍频程对 D 的贡献 = D2·3·(√3/2)/norm
      const J = JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "analysis", pr.row.file), "utf8"));
      const D2 = J.rows[pr.row.detail.toFixed(1)];
      pts = []; bl = [];
      for (let x = 110; x <= 970; x += 4) { pts.push({ k: `${x},${J.row_y}`, x, y: J.row_y }); bl.push([0, 1, 2].map(() => D2[x] * 3 * (SQRT3 / 2) / pr.row.norm)); }
      label = `前三倍频程距离和（Detail=${pr.row.detail} 行探针）`;
    } else {
      const J = JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "analysis", `probe_${cs.blend}.json`), "utf8"));
      const src = J.probes[pr.socket];
      pts = []; bl = [];
      for (const k of Object.keys(src)) {
        let m = k.match(/^(\d+),(\d+)$/);
        if (m) { pts.push({ k, x: +m[1], y: +m[2] }); bl.push(src[k]); continue; }
        m = k.match(/^card\((-?\d+),(-?\d+)\)$/);
        if (m) { pts.push({ k, x: Math.round(540 + +m[1]), y: Math.round(960 - +m[2]) }); bl.push(src[k]); }
      }
      label = pr.socket;
    }
    if (pr.scale) bl = bl.map((v) => v.map((x) => x * pr.scale));
    const web = await readWeb(cs.effect, pr.mode, pts, cs.pageMode);
    const r = report(label, web, bl, pts);
    console.log(`${cs.blend} 探针${pr.mode} ${label}: n=${pts.length * 3} mean|Δ|=${r.mean.toFixed(5)} max=${r.max.toFixed(5)}`);
    check(`${cs.blend} 探针${pr.mode} ${label} max<=${pr.max}` + (pr.mean ? ` mean<=${pr.mean}` : ""), r.max <= pr.max && (pr.mean == null || r.mean <= pr.mean), r.max > pr.max || (pr.mean != null && r.mean > pr.mean) ? r.worst : "");
  }
}

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
