/* capture_truth.mjs — 真值对照：网页渲染 vs Blender 渲染（逐像素 + 行/列带均值曲线）。
 *
 *   truth      = 节点图颜色（材质换成纯 Emission、合成器关闭、Standard 视图变换）  docs/analysis/truth_*.png
 *   reference  = 完整管线（原理化 BSDF + 合成器眩光 + 视图变换）                    docs/analysis/reference_*.png
 *
 * 每个 .blend 两个机位：正面正交（1080×1920，ortho_scale 4.4 → 436.36 px/单位）与 .blend 默认透视相机（1920×1080）。
 * 前置: node test/with-browser.mjs test/capture_truth.mjs      环境变量 GRID=1 打印 8×8 分区均值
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

const FRONT_SCALE = 1920 / 4.4; // Blender ortho_scale 4.4（纵向 1920 px）
const CARD_BOX = [105, 175, 975, 1745]; // 正面机位下 2.0×3.6 卡面在 1080×1920 里的范围
const BAND = 24;
const CASES = [
  { key: "twin", blend: "双面闪卡", effect: "twin" },
  { key: "dense", blend: "密集镭射", effect: "dense" },
  { key: "glass", blend: "玻璃碎片镭射", effect: "glass", pageMode: "single" },
];
// 判定口径（/255）
const RULES = {
  truth: { mean: 3, over32: 0.01 },
  reference: { mean: 6 },
  // 密集镭射·正面正交：分形沃罗诺伊第 3、4 倍频程的坐标达 1e6~4e7（float32 间距 0.06~4 格），
  // Generated 坐标在两侧都带 ~1e-7 的插值/舍入误差，被第 3、4 倍频程放大 1e6~1e7 倍后，细纹理的逐像素实现不可复现
  // （节点级对照见 capture_probes.mjs：前三倍频程 max|Δ|=0.003、遮罩 0、D 差 ≤0.062；逐倍频程对照见 probe_密集镭射_octaves.json）。
  // ⇒ 逐像素 / 行带 / 列带均值都只做上限守卫，整卡平均色差必须 ≤3（环带位置与整体颜色一致）。
  // 逐像素与行/列带均值都只做「没有大错」的上限守卫（整卡平均色差 ≤3、逐像素 ≤6、行/列带均值 ≤6）。
  "dense/front/truth": { mean: 6, profileMean: 6, cardMax: 3 },
};

// 页面内：把 Blender 图与 WebGL 画布逐像素比较（WebGL readPixels 自下而上，需翻转）
const COMPARE = `(async (truthUrl, box, B) => {
  const img = new Image(); img.src = truthUrl; await img.decode();
  const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.drawImage(img, 0, 0);
  const ref = ctx.getImageData(0, 0, c.width, c.height).data;
  const gl = HoloApp.readPixels();
  const W = c.width, H = c.height;
  if (gl.length !== W * H * 4) throw new Error("size mismatch " + gl.length + " vs " + (W * H * 4));
  let sum = 0, max = 0, n = 0, over8 = 0, over32 = 0;
  const G = 8, grid = new Array(G * G).fill(0), cnt = new Array(G * G).fill(0);
  for (let y = 0; y < H; y++) {
    const src = (H - 1 - y) * W * 4, dst = y * W * 4;
    for (let x = 0; x < W; x++) {
      const gi = Math.min(G - 1, Math.floor(y * G / H)) * G + Math.min(G - 1, Math.floor(x * G / W));
      for (let k = 0; k < 3; k++) {
        const d = Math.abs(gl[src + x * 4 + k] - ref[dst + x * 4 + k]);
        sum += d; if (d > max) max = d; if (d > 8) over8++; if (d > 32) over32++; n++;
        grid[gi] += d; cnt[gi]++;
      }
    }
  }
  // 整卡平均色差 + 行带 / 列带均值曲线（卡片范围内，每带 B 像素宽）
  const [bx0, by0, bx1, by1] = box || [0, 0, 0, 0];
  let pmax = 0, psum = 0, pn = 0, cardMax = 0;
  if (box) for (let k = 0; k < 3; k++) {
    let a = 0, b = 0;
    for (let yy = by0; yy < by1; yy++) for (let x = bx0; x < bx1; x++) { a += ref[(yy * W + x) * 4 + k]; b += gl[((H - 1 - yy) * W + x) * 4 + k]; }
    cardMax = Math.max(cardMax, Math.abs(a - b) / ((by1 - by0) * (bx1 - bx0)));
  }
  for (let k = 0; k < 3 && box; k++) {
    for (let y = by0; y + B <= by1; y += B) {
      let a = 0, b = 0;
      for (let yy = y; yy < y + B; yy++) for (let x = bx0; x < bx1; x++) { a += ref[(yy * W + x) * 4 + k]; b += gl[((H - 1 - yy) * W + x) * 4 + k]; }
      const d = Math.abs(a - b) / (B * (bx1 - bx0)); pmax = Math.max(pmax, d); psum += d; pn++;
    }
    for (let x = bx0; x + B <= bx1; x += B) {
      let a = 0, b = 0;
      for (let yy = by0; yy < by1; yy++) for (let xx = x; xx < x + B; xx++) { a += ref[(yy * W + xx) * 4 + k]; b += gl[((H - 1 - yy) * W + xx) * 4 + k]; }
      const d = Math.abs(a - b) / (B * (by1 - by0)); pmax = Math.max(pmax, d); psum += d; pn++;
    }
  }
  return { w: W, h: H, mean: sum / n, max, over8: over8 / n, over32: over32 / n, profileMax: pmax, profileMean: pn ? psum / pn : 0, cardMax, grid: grid.map((v, i) => +(v / cnt[i]).toFixed(1)) };
})`;

let fail = 0;
const check = (name, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

const tab = await newTab("about:blank", CDP);
const c = connect(tab.webSocketDebuggerUrl);
await c.open;
await c.send("Page.enable");
await c.send("Runtime.enable");
await c.send("Log.enable");
await c.send("Network.enable");
await c.send("Network.setCacheDisabled", { cacheDisabled: true }); // 静态服务器不发校验头，测试一律绕过缓存

async function saveCanvas(name) {
  const url = await c.eval(`HoloApp.renderer.canvas.toDataURL("image/png")`);
  fs.writeFileSync(path.join(OUT, name), Buffer.from(url.split(",")[1], "base64"));
}
async function load(query) {
  await c.send("Page.navigate", { url: SITE + "?" + query });
  await c.waitEvent("Page.loadEventFired");
  await c.until(`!!(window.HoloApp && HoloApp.state.a && (HoloApp.state.mode === "single" || HoloApp.state.b) && HoloApp.renderer && HoloApp.renderer.hasImages())`, 60000);
  await sleep(200);
}

for (const cs of CASES) {
  for (const mode of ["truth", "reference"]) {
    for (const cam of ["front", "persp"]) {
      const w = cam === "front" ? 1080 : 1920, h = cam === "front" ? 1920 : 1080;
      const q = `preset=Claude&b=DeepSeek&effect=${cs.effect}` + (cs.pageMode ? `&mode=${cs.pageMode}` : "") + `&fix=1&w=${w}&h=${h}` +
        (cam === "front" ? `&scale=${FRONT_SCALE}&dist=10&ortho=1` : "") + (mode === "truth" ? "&truth=1" : (cs.pageMode ? "&base=0" : "&mask=1")); // 完整管线对照用 .blend 原样参数：反射遮罩（mask=1）/ 纯金属底色（base=0） // 完整管线对照用 Blender 原版反射遮罩（网页默认是环带驱动换图，见 capture_bandflip.mjs）
      await load(q);
      if (cam === "front") await c.eval(`HoloApp.generate()`);
      else await c.eval(`HoloApp.renderBlendCamera(${mode === "truth"})`);
      const file = `${mode === "truth" ? "truth" : "reference"}_${cs.blend}${cam === "front" ? "_front" : ""}.png`;
      const r = await c.eval(`${COMPARE}(${JSON.stringify("/docs/analysis/" + encodeURIComponent(file))}, ${cam === "front" ? JSON.stringify(CARD_BOX) : "null"}, ${BAND})`);
      const tag = `${cs.blend} ${cam} ${mode}`;
      console.log(`${tag}: mean|Δ|=${r.mean.toFixed(3)}/255 max=${r.max} >8:${(r.over8 * 100).toFixed(2)}% >32:${(r.over32 * 100).toFixed(2)}% | 行/列带均值 mean=${r.profileMean.toFixed(3)} max=${r.profileMax.toFixed(3)} | 整卡平均色差=${r.cardMax.toFixed(3)}`);
      if (process.env.GRID) console.log("  grid:", r.grid.join(" "));
      await saveCanvas(`${cs.key}_${cam}_${mode}.png`);
      const rule = RULES[`${cs.key}/${cam}/${mode}`] || RULES[mode];
      if (rule.cardMax != null) check(`${tag} 整卡平均色差<=${rule.cardMax} & 逐像素mean<=${rule.mean} & 行/列带均值mean<=${rule.profileMean}（细纹理不可复现，见注释）`, r.cardMax <= rule.cardMax && r.mean <= rule.mean && r.profileMean <= rule.profileMean, `cardMax=${r.cardMax.toFixed(3)} mean=${r.mean.toFixed(3)} profileMean=${r.profileMean.toFixed(3)}`);
      else if (mode === "truth") check(`${tag} mean<=${rule.mean} & >32<=${rule.over32 * 100}%`, r.mean <= rule.mean && r.over32 <= rule.over32, `mean=${r.mean.toFixed(3)} >32=${(r.over32 * 100).toFixed(2)}%`);
      else check(`${tag} mean<=${rule.mean}`, r.mean <= rule.mean, `mean=${r.mean.toFixed(3)}`);
    }
  }
}

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
