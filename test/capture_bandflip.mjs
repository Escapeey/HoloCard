/* capture_bandflip.mjs — 双卡「环带驱动换图」与单卡「图不随视角换」的机制校验（v0.1.0）。
 *
 * 双卡（v0.1.0 起）：A/B 遮罩不再走 Blender 的反射映射，而是直接取自镭射环带的相位（颜色渐变.002 的亮度）：
 *   相位 < 环带起点 → 图片 A；环带内 → 从 A 过渡到 B；> 环带终点 → 图片 B。
 *   分界线与环带同源，所以永远重合 —— 本测试逐像素验证「过渡像素的相位一定落在环带区间内」，并统计环带随视角扫过卡面。
 * 单卡：遮罩恒为 A（maskB ≡ 0），镭射为 0 的像素在两个视角下颜色完全一致。
 * 前置: node test/with-browser.mjs test/capture_bandflip.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newTab, connect, sleep } from "./cdp.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +process.env.PORT || 8767;
const CDP = +process.env.CDP_PORT || 9222;
const SITE = `http://localhost:${PORT}/`;
const OUT = path.join(ROOT, "docs", "analysis", "shots");
fs.mkdirSync(OUT, { recursive: true });
const W = 540, H = 960, SCALE = 260, DIST = 6;
const YAWS = [-0.3, -0.15, 0, 0.15, 0.3];
const PITCHES = [-0.2, 0, 0.2];

let fail = 0;
const check = (name, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

const tab = await newTab("about:blank", CDP);
const c = connect(tab.webSocketDebuggerUrl);
await c.open;
await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Log.enable");
await c.send("Network.enable"); await c.send("Network.setCacheDisabled", { cacheDisabled: true });

async function load(query) {
  await c.send("Page.navigate", { url: SITE + "?" + query });
  await c.waitEvent("Page.loadEventFired");
  await c.until(`!!(window.HoloApp && HoloApp.state.a && (HoloApp.state.mode === "single" || HoloApp.state.b) && HoloApp.renderer && HoloApp.renderer.hasImages())`, 60000);
  await sleep(150);
}
async function save(name) {
  const url = await c.eval(`HoloApp.renderer.canvas.toDataURL("image/png")`);
  fs.writeFileSync(path.join(OUT, name), Buffer.from(url.split(",")[1], "base64"));
}

// 页面内：读探针 3（相位）/ 5（maskA）/ 6（maskB），逐像素核对「过渡 ⊆ 环带」
const BAND_STATS = `(() => {
  const R = HoloApp.renderer, f = HoloApp.state.fixed, W = R.canvas.width, H = R.canvas.height;
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const grab = (probe) => { f.probe = probe; HoloApp.draw2d(); const p = HoloApp.readPixels(); const o = new Float32Array(W * H); for (let i = 0; i < W * H; i++) o[i] = lin(p[i * 4]); return o; };
  const t = grab(3), mA = grab(5), mB = grab(6);
  f.probe = 0; HoloApp.draw2d();
  const stops = HoloCore.EFFECTS[HoloApp.state.effect].laser.rampColor.stops;
  const b0 = stops[0][0], b1 = stops[stops.length - 1][0], EPS = 0.012;
  let n = 0, viol = 0, a = 0, b = 0, tr = 0, cx = 0, cy = 0;
  for (let y = 20; y < 940; y++) for (let x = 20; x < 520; x++) {
    const i = (H - 1 - y) * W + x; n++;
    const mb = mB[i], ma = mA[i], ph = t[i];
    if (Math.abs(ma + mb - 1) > 0.03) viol++;
    if (mb > 0.02 && mb < 0.98) { tr++; cx += x; cy += y; if (ph < b0 - EPS || ph > b1 + EPS) viol++; }
    else if (mb <= 0.02) { a++; if (ph > b1 + EPS) viol++; }
    else { b++; if (ph < b0 - EPS) viol++; }
  }
  return JSON.stringify({ n, viol, a: a / n, b: b / n, tr: tr / n, cx: tr ? cx / tr : -1, cy: tr ? cy / tr : -1, b0, b1 });
})()`;

for (const effect of ["twin", "dense"]) {
  let violTotal = 0, nTotal = 0, sweeps = [];
  for (const pitch of PITCHES) {
    for (const yaw of YAWS) {
      await load(`preset=Claude&b=DeepSeek&effect=${effect}&fix=1&yaw=${yaw}&pitch=${pitch}&dist=${DIST}&w=${W}&h=${H}&scale=${SCALE}&mask=0`); // mask=0：探针也用环带驱动遮罩
      const s = JSON.parse(await c.eval(BAND_STATS));
      violTotal += s.viol; nTotal += s.n;
      if (pitch === 0) {
        sweeps.push({ yaw, cx: s.cx, a: s.a, b: s.b, tr: s.tr });
        console.log(`${effect} yaw=${yaw.toFixed(2)}: A ${(s.a * 100).toFixed(1)}%  过渡 ${(s.tr * 100).toFixed(1)}%  B ${(s.b * 100).toFixed(1)}%  过渡带重心 x=${s.cx.toFixed(0)}px（环带 ${s.b0.toFixed(3)}–${s.b1.toFixed(3)}）`);
        if ([-0.3, 0, 0.3].includes(yaw)) {
          await save(`bandflip_${effect}_yaw${yaw}_full.png`);
          await c.eval(`(() => { HoloApp.state.fixed.probe = 4; HoloApp.draw2d(); })()`);
          await save(`bandflip_${effect}_yaw${yaw}_laser.png`);
          await c.eval(`(() => { HoloApp.state.fixed.probe = 6; HoloApp.draw2d(); })()`);
          await save(`bandflip_${effect}_yaw${yaw}_maskB.png`);
          await c.eval(`(() => { HoloApp.state.fixed.probe = 0; HoloApp.draw2d(); })()`);
        }
      }
    }
  }
  check(`${effect} 双卡：过渡像素的相位全部落在环带区间内（${nTotal} 像素 × ${YAWS.length * PITCHES.length} 视角，违规 ${violTotal}）`, violTotal === 0);
  const ends = [sweeps[0], sweeps[sweeps.length - 1]];
  check(`${effect} 双卡：环带随视角扫过卡面（两端视角的 A/B 占比明显不同）`, Math.abs(ends[0].a - ends[1].a) > 0.2 && ends[0].tr < 0.6 && ends[1].tr < 0.6, `yaw ${ends[0].yaw}: A ${(ends[0].a * 100).toFixed(0)}% / yaw ${ends[1].yaw}: A ${(ends[1].a * 100).toFixed(0)}%`);
}

// 单卡：遮罩恒为 A；镭射为 0 的像素在两个视角下颜色完全一致
const SINGLE = `(() => {
  const R = HoloApp.renderer, f = HoloApp.state.fixed;
  const grab = (probe) => { f.probe = probe; HoloApp.draw2d(); return HoloApp.readPixels(); };
  const laser0 = grab(4), img0 = grab(1);
  f.yaw = 0.4; const laser1 = grab(4), img1 = grab(1); f.yaw = 0;
  let n = 0, bad = 0, maxd = 0;
  for (let i = 0; i < laser0.length; i += 4) {
    if (laser0[i] + laser0[i + 1] + laser0[i + 2] > 0 || laser1[i] + laser1[i + 1] + laser1[i + 2] > 0) continue;
    n++;
    for (let k = 0; k < 3; k++) { const d = Math.abs(img0[i + k] - img1[i + k]); if (d > maxd) maxd = d; if (d > 2) bad++; }
  }
  const mb = grab(6); let mbMax = 0; for (let i = 0; i < mb.length; i += 4) mbMax = Math.max(mbMax, mb[i]);
  f.probe = 0; HoloApp.draw2d();
  return JSON.stringify({ n, bad, maxd, mbMax });
})()`;
for (const effect of ["twin", "dense"]) {
  await load(`mode=single&preset=Claude&effect=${effect}&fix=1&yaw=0&pitch=0&dist=${DIST}&w=${W}&h=${H}&scale=${SCALE}`);
  const s = JSON.parse(await c.eval(SINGLE));
  check(`${effect} 单卡：maskB 恒为 0`, s.mbMax <= 2, `max=${s.mbMax}`);
  check(`${effect} 单卡：镭射为 0 的像素在 yaw 0 / 0.4 下颜色一致`, s.bad === 0 && s.n > 10000, `n=${s.n} maxd=${s.maxd}`);
}

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
