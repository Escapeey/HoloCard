/* model_render.mjs — 全息卡片的最小渲染验证（无头 Chrome，真实 GPU）：
 *   预装模型载入；转动视角时主体相对背景平移、文字不动；主体不出界、不露边；
 *   特效叠加（强度为 0 时与无特效一致；描金边跟着扫光走；滑杆改视差）；坏输入报错而不是产出坏卡。
 * 前置: node test/with-browser.mjs test/model_render.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { newTab, connect, sleep } from "./cdp.mjs";
import * as C from "../pipeline/core.mjs";
import { encodePNG, decodePNG } from "../pipeline/png.mjs";
import { sampleLayers } from "../pipeline/sample.mjs";

const require = createRequire(import.meta.url);
const FX = require(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js", "modelfx.js")).HoloModelFx;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +process.env.PORT || 8767;
const CDP = +process.env.CDP_PORT || 9222;
const OUT = path.join(ROOT, "docs", "analysis", "shots");
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "holocard-model-"));

let fail = 0;
const check = (name, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

const W = 640, H = 960, SCALE = 100, DIST = 14; // 2D 取景：正交、卡宽 6.3 → 630px（图层 1:1 或放大，采样落在 mip 第 0 层，逐像素对照才有意义）
const VIEWS = [[0, 0], [-0.5, 0], [0.5, 0], [0, 0.25], [0.35, -0.2], [-0.25, 0.3]];
const G = C.DEFAULTS.geometry;
const viewVec = (yaw, pitch) => { const cp = Math.cos(pitch); return [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp]; };
const shift = (view, d) => { const k = 1 / Math.max(Math.abs(view[2]), 0.35); return [view[0] * k * d * 0.14, view[1] * k * d * 0.14]; };
const CLASSIC = FX.get("classic-holo");
const LG = CLASSIC.glints.find((g) => g.type === "lineGlow"), SW = CLASSIC.glints.find((g) => g.type === "sweep");
const LG_PARAMS = { r0: LG.range[0], r1: LG.range[1], dir: SW.dir, vs: SW.viewShift, sharp: SW.sharpness };

const tab = await newTab("about:blank", CDP);
const c = connect(tab.webSocketDebuggerUrl);
await c.open;
await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Log.enable"); await c.send("DOM.enable");
await c.send("Network.enable"); await c.send("Network.setCacheDisabled", { cacheDisabled: true });
await c.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

async function open(query) {
  await c.send("Page.navigate", { url: `http://localhost:${PORT}/?${query}` });
  await c.waitEvent("Page.loadEventFired");
  await c.until(`!!window.HoloApp`, 30000);
}
const shot = async (name) => {
  const s = await c.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(s.data, "base64"));
};
const setSlider = (id, v) => c.eval(`(() => { const e = document.getElementById('${id}'); e.value = ${v}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const ui = async () => JSON.parse(await c.eval(`JSON.stringify({
  mode: HoloApp.state.mode,
  source: !document.getElementById('sourcePanel').hidden, param: !document.getElementById('paramPanel').hidden,
  modelPanel: !document.getElementById('modelPanel').hidden, modelParam: !document.getElementById('modelParamPanel').hidden,
  ph: document.getElementById('placeholder').hidden ? '' : document.getElementById('placeholder').textContent,
  stats: [document.getElementById('statEffect').textContent, document.getElementById('statSize').textContent, document.getElementById('statImages').textContent].join(' | '),
  note: document.getElementById('modelNote').textContent,
  dlModel: !document.getElementById('downloadModelBtn').disabled, dlPng: !document.getElementById('downloadBtn').disabled,
  built: !!HoloApp.state.model.built, glModel: !!(HoloApp.renderer && HoloApp.renderer.model), sourceKind: HoloApp.state.model.source,
  presets: [...document.querySelectorAll('#modelPresets .preset')].map(b => b.dataset.model + (b.classList.contains('active') ? '*' : '')),
  effects: [...document.getElementById('modelEffect').options].map(o => o.value),
  sliders: ['modelFoil','modelLine','modelSweep','modelSpark','modelBloom','modelSubjectDepth','modelBackgroundDepth','modelSubjectScale','modelSafeX','modelSafeY'].map(id => +document.getElementById(id).value),
  size: HoloApp.state.model.built ? HoloApp.state.model.built.modelJson.size : null,
  params: HoloApp.state.model.params,
  glError: (() => { const g = HoloApp.renderer.gl; return g.getError(); })(),
})`));
const mean = () => c.eval(`(() => { const p = HoloApp.readPixels(); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i+1] + p[i+2]; return s / (p.length / 4 * 3); })()`);
const setView = (yaw, pitch, debug = 0) => c.eval(`(() => { const f = HoloApp.state.fixed; f.yaw = ${yaw}; f.pitch = ${pitch}; f.modelDebug = ${debug}; HoloApp.draw2d(); })()`);

// 页面内的探针：按给定视角渲染一帧调试输出，并与「按契约在 JS 里重算的期望值」逐像素比较。
// 只比较正面可见的像素（避开外圈压边与金线两道环），并按几何把像素分成 卡外 / 环 / 正面。
const PROBE = `window.__probe = (yaw, pitch, debug, lg) => {
  const A = HoloApp, f = A.state.fixed, M = A.state.model.built;
  f.yaw = yaw; f.pitch = pitch; f.modelDebug = debug;
  A.draw2d();
  const px = A.readPixels();
  const W = A.renderer.canvas.width, H = A.renderer.canvas.height;
  const v = A.view2d(), s = v.scale, G = M.modelJson.geometry, P = M.modelJson.parallax, S = M.modelJson.safeArea, L = M.layers;
  const len = Math.hypot(v.eye[0], v.eye[1], v.eye[2]), view = [v.eye[0] / len, v.eye[1] / len, v.eye[2] / len];
  const k = 1 / Math.max(Math.abs(view[2]), 0.35);
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const bil = (img, u, w) => { // 与 GL 一致：sRGB 纹素先转线性再双线性；alpha 通道保持线性
    const x = Math.max(0, Math.min(img.width - 1, u * img.width - 0.5)), y = Math.max(0, Math.min(img.height - 1, w * img.height - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(img.width - 1, x0 + 1), y1 = Math.min(img.height - 1, y0 + 1), fx = x - x0, fy = y - y0;
    const o = [0, 0, 0, 0];
    for (let ch = 0; ch < 4; ch++) {
      const g = (xx, yy) => { const v = img.data[(yy * img.width + xx) * 4 + ch]; return ch < 3 ? lin(v) : v / 255; };
      o[ch] = (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y1) * (1 - fx) + g(x1, y1) * fx) * fy;
    }
    return o;
  };
  const sd = (x, y, w, h, r) => { const qx = Math.abs(x) - (w / 2 - r), qy = Math.abs(y) - (h / 2 - r); return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; };
  const cardX = (x) => (x + 0.5 - W / 2) / s, cardY = (py) => (H / 2 - py - 0.5) / s;
  const cls = (x, py) => { // 0 卡外 / 1 环（外圈压边或金线）/ 2 正面
    const cx = cardX(x), cy = cardY(py), d = sd(cx, cy, G.width, G.height, G.radius);
    if (d > 0) return 0;
    if (d > -0.06) return 1;
    if (sd(cx, cy, G.width - 0.17, G.height - 0.17, G.radius) > -0.018) return 1;
    return 2;
  };
  const out = { centroid: [0, 0], sum: 0, n: 0, sumAbs: 0, maxAbs: 0, borderMax: 0, clipped: 0, max: 0, lit: 0, leak: 0 };
  for (let py = 0; py < H; py++) {
    for (let x = 0; x < W; x++) {
      if (cls(x, py) !== 2) continue;
      const cx = cardX(x), cy = cardY(py), u = cx / G.width + 0.5, w = 0.5 - cy / G.height; // 画布 uv：v 向下
      const px_ = u, py_ = 1 - w;                                                          // 卡面 uv：y 向上（视差与特效都在这套坐标里）
      const i = ((H - 1 - py) * W + x) * 4;
      const su = [(px_ - 0.5) * P.subjectScale + 0.5 + view[0] * k * P.subjectDepth * 0.14, (py_ - 0.5) * P.subjectScale + 0.5 + view[1] * k * P.subjectDepth * 0.14];
      su[0] = su[0] * S.scale + S.offset[0]; su[1] = su[1] * S.scale + S.offset[1];
      const bu = [px_ + view[0] * k * P.backgroundDepth * 0.14, py_ + view[1] * k * P.backgroundDepth * 0.14];
      const inS = su[0] >= 0 && su[1] >= 0 && su[0] <= 1 && su[1] <= 1 ? 1 : 0;
      const sub = bil(L.subject, su[0], 1 - su[1]);
      let exp, got, weight = 0;
      if (debug === 1) { exp = sub[3] * inS; got = lin(px[i]); weight = got; }
      else if (debug === 2) { exp = bil(L.text, u, w)[3]; got = lin(px[i]); weight = got; }
      else if (debug === 3) {
        const bg = bil(L.background, bu[0], 1 - bu[1]);
        exp = bg[0]; got = lin(px[i]);
        weight = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2];
        for (let ch = 1; ch < 3; ch++) { const d = Math.abs(bg[ch] - lin(px[i + ch])); if (d > out.maxAbs) out.maxAbs = d; }
      }
      else if (debug === 4) { const line = bil(L.lineart, su[0], 1 - su[1]); exp = (1 - line[0]) * inS * sub[3]; got = lin(px[i]); weight = got; }
      else if (debug === 6 && lg) { // 描金边：线描墨线 × 主体 alpha × 扫光
        const line = bil(L.lineart, su[0], 1 - su[1]);
        const sweep = Math.pow(Math.max(0, Math.sin((px_ * lg.dir[0] + py_ * lg.dir[1] + view[0] * lg.vs[0] + view[1] * lg.vs[1]) * 6.2831853)), lg.sharp);
        exp = (1 - sstep(lg.r0, lg.r1, Math.pow(Math.max(line[0], 0), 1 / 2.2))) * inS * sub[3] * sweep; got = lin(px[i]); weight = got;
        if (got > 0.5) out.lit++;
        if (got > 0.02 && sub[3] * inS < 0.02) out.leak++; // 主体之外不允许有描金边
      }
      else if (debug === 7 && lg) { // 扫光
        exp = Math.pow(Math.max(0, Math.sin((px_ * lg.dir[0] + py_ * lg.dir[1] + view[0] * lg.vs[0] + view[1] * lg.vs[1]) * 6.2831853)), lg.sharp); got = lin(px[i]); weight = got;
      }
      else { exp = got = 0; }
      const d = Math.abs(exp - got);
      out.sumAbs += d; if (d > out.maxAbs) out.maxAbs = d; out.n++;
      if (got > out.max) out.max = got;
      if (debug === 1 && exp > 0.02 && got < exp * 0.5) out.clipped++;
      // 卡面边缘：外圈压边内侧 0.02 宽的一圈正面像素（两侧都不邻接环，避免采样到环的边缘）
      if (debug === 1 && sd(cx, cy, G.width, G.height, G.radius) > -0.08 && cls(x - 2, py) === 2 && cls(x + 2, py) === 2 && cls(x, py - 2) === 2 && cls(x, py + 2) === 2 && got > out.borderMax) out.borderMax = got;
      out.sum += weight; out.centroid[0] += weight * u; out.centroid[1] += weight * w;
    }
  }
  out.centroid = out.sum > 0 ? [out.centroid[0] / out.sum, out.centroid[1] / out.sum] : [0, 0];
  out.meanAbs = out.sumAbs / out.n;
  delete out.sumAbs; delete out.n;
  return out;
};
// 背景特征位移：取卡面中心 192×192 的块，在转动后的渲染里找最佳匹配位移（±16px，抛物线插值到亚像素）
window.__bgShift = (yaw, pitch) => {
  const A = HoloApp, f = A.state.fixed;
  const grab = (y, p) => { f.yaw = y; f.pitch = p; f.modelDebug = 3; A.draw2d(); return A.readPixels(); };
  const a = grab(0, 0), b = grab(yaw, pitch);
  const W = A.renderer.canvas.width, H = A.renderer.canvas.height, R = 96, cx = W >> 1, cy = H >> 1, RANGE = 16;
  const val = (buf, x, y) => buf[((H - 1 - y) * W + x) * 4];
  const grid = {};
  let best = [0, 0], bestS = Infinity;
  for (let dy = -RANGE; dy <= RANGE; dy++) for (let dx = -RANGE; dx <= RANGE; dx++) {
    let s = 0;
    for (let y = cy - R; y < cy + R; y += 2) for (let x = cx - R; x < cx + R; x += 2) { const d = val(b, x + dx, y + dy) - val(a, x, y); s += d * d; }
    grid[dx + ',' + dy] = s;
    if (s < bestS) { bestS = s; best = [dx, dy]; }
  }
  // 亚像素：过最小点与左右邻点做抛物线，δ = ½·(S(−1) − S(+1)) / (S(−1) − 2·S(0) + S(+1))
  const sub = (ox, oy) => { const s1 = grid[best[0] + ',' + best[1]], sm = grid[(best[0] - ox) + ',' + (best[1] - oy)], sp = grid[(best[0] + ox) + ',' + (best[1] + oy)]; const den = sm - 2 * s1 + sp; return den > 0 ? 0.5 * (sm - sp) / den : 0; };
  return { dx: best[0] + sub(1, 0), dy: best[1] + sub(0, 1), scale: A.view2d().scale };
};`;

// ---------- 1) 预装模型（示例水晶）载入 ----------
await open(`mode=model&model=model-sample&fx=none&fix=1&w=${W}&h=${H}&scale=${SCALE}&ortho=1&dist=${DIST}&yaw=0&pitch=0`);
await c.until(`!!(HoloApp.state.model.built && HoloApp.renderer.model)`, 60000);
await c.eval(PROBE);
let s = await ui();
check("全息卡片：只显示模型 / 参数面板", s.mode === "model" && !s.source && !s.param && s.modelPanel && s.modelParam);
check("预装模型：两个入口（示例水晶 / 超级蒂安希），当前选中示例水晶", s.presets.join() === "model-sample*,mega-diancie" && s.sourceKind === "prebuilt", s.presets.join());
check("预装模型载入 → 直接读 model.json + card.glb + layers", s.built && s.glModel && s.ph === "" && s.dlModel && s.dlPng && s.size.join() === "624,936" && /预装模型：示例水晶/.test(s.note), s.stats);
check("特效下拉：7 个预置；无特效时统计显示「全息卡片 · 无特效」", s.effects.join() === "none,classic-holo,pink-diamond,emerald-aurora,antique-gold,ice-crystal,nebula" && s.stats.startsWith("全息卡片 · 无特效"), s.effects.join());
check("滑杆初值：描金边 1.8 / 扫光 1.2 / 闪点 1 / 辉光 1；视差 1.25 / 0.5 / −0.1，安全区 1.12 / −0.06 / −0.085", s.sliders.join() === "0,1.8,1.2,1,1,0.5,-0.1,1.25,-0.06,-0.085", s.sliders.join());
check("无 GL 错误", s.glError === 0, "glError=" + s.glError);
const home = await c.eval(`JSON.stringify({ href: document.querySelector('.home-link').getAttribute('href'), label: document.querySelector('.home-link').getAttribute('aria-label') })`);
check("顶栏左上角有返回主页按钮（相对路径 ../，子路径安全）", home === '{"href":"../","label":"返回主页"}', home);

// 镭射大类选的效果不应影响全息卡片：彩虹镭射走 Standard 视图变换、玻璃碎片走 AgX，模型画面必须逐像素一致
const grab = (who, id) => c.eval(`(() => { const r = HoloApp.${who}; r.setEffect('${id}'); ${who === "renderer" ? "HoloApp.draw2d()" : "HoloApp.viewer._renderOnce()"}; const p = r.readPixels(); let s = ""; for (let i = 0; i < p.length; i += 0x8000) s += String.fromCharCode.apply(null, p.subarray(i, i + 0x8000)); return btoa(s); })()`);
const maxDiff = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
{
  const a = Buffer.from(await grab("renderer", "twin"), "base64"), b = Buffer.from(await grab("renderer", "glass"), "base64");
  check("镭射大类选的效果不影响全息卡片（2D：彩虹镭射 vs 玻璃碎片逐像素一致）", maxDiff(a, b) <= 1, `max ${maxDiff(a, b)}`);
  await c.eval(`HoloApp.renderer.setEffect(HoloApp.state.effect)`);
}

// 「下载模型」的 ZIP：浏览器端压缩 → Node 端读回，与磁盘上的预装模型逐字节比较图层
{
  const zip = Buffer.from(await c.eval(`HoloApp.modelZip()`), "base64");
  const zv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const names = [];
  let o = 0, ok = true;
  const dir = path.join(ROOT, "assets", "models", "model-sample");
  while (zv.getUint32(o, true) === 0x04034b50) {
    const n = zv.getUint16(o + 26, true), size = zv.getUint32(o + 18, true);
    const name = zip.subarray(o + 30, o + 30 + n).toString("utf8"), body = zip.subarray(o + 30 + n, o + 30 + n + size);
    names.push(name);
    if (C.crc32(body) !== zv.getUint32(o + 14, true)) ok = false;
    const disk = path.join(dir, name);
    if (fs.existsSync(disk)) {
      const ref = fs.readFileSync(disk);
      if (name.startsWith("layers/")) { const a = decodePNG(body), b = decodePNG(ref); if (a.width !== b.width || a.height !== b.height || !a.data.every((v, i) => v === b.data[i])) ok = false; }
      else if (!body.equals(ref)) ok = false;
    } else ok = false;
    o += 30 + n + size;
  }
  check("下载模型：ZIP 含 card.glb + 4 张图层 + model.json，CRC 正确、与预装模型一致", ok && names.join() === "card.glb,layers/subject.png,layers/background.png,layers/text.png,layers/lineart.png,model.json", `${zip.length} 字节`);
}

// ---------- 2) 逐视角：图层按契约采样（无特效） ----------
const P = C.DEFAULTS.parallax;
// 逐像素对照：把「主体缩放」调到 1.0 —— 主体图 1:1 显示，采样落在 mip 第 0 层。
// （默认缩放 1.25 × 安全区 1.12 时主体图被缩小 1.4 倍，mip 会把边缘抹平；那是采样细节，不是映射错误。位移对照用默认参数。）
await c.eval(`HoloApp.setModelParams({ subjectScale: 1, safeScale: 1 })`);
const px1 = {};
for (const [yaw, pitch] of VIEWS) {
  px1[yaw + "," + pitch] = {
    sub: await c.eval(`__probe(${yaw}, ${pitch}, 1)`),
    txt: await c.eval(`__probe(${yaw}, ${pitch}, 2)`),
    bg: await c.eval(`__probe(${yaw}, ${pitch}, 3)`),
    line: await c.eval(`__probe(${yaw}, ${pitch}, 4)`),
  };
}
await c.eval(`document.getElementById('resetModelBtn').click()`);
const res = {};
for (const [yaw, pitch] of VIEWS) {
  res[yaw + "," + pitch] = {
    sub: await c.eval(`__probe(${yaw}, ${pitch}, 1)`),
    txt: await c.eval(`__probe(${yaw}, ${pitch}, 2)`),
    bgShift: yaw === 0 && pitch === 0 ? { dx: 0, dy: 0, scale: SCALE } : await c.eval(`__bgShift(${yaw}, ${pitch})`),
    view: viewVec(yaw, pitch),
  };
}
const front = res["0,0"];
let worst = { sub: 0, txt: 0, bg: 0, line: 0 }, clipped = 0, border = 0, textMove = 0, subErr = 0, bgErr = 0;
for (const r of Object.values(px1)) {
  worst.sub = Math.max(worst.sub, r.sub.maxAbs); worst.txt = Math.max(worst.txt, r.txt.maxAbs);
  worst.bg = Math.max(worst.bg, r.bg.maxAbs); worst.line = Math.max(worst.line, r.line.maxAbs);
  clipped += r.sub.clipped; border = Math.max(border, r.sub.borderMax);
}
for (const [key, r] of Object.entries(res)) {
  textMove = Math.max(textMove, Math.hypot(r.txt.centroid[0] - front.txt.centroid[0], r.txt.centroid[1] - front.txt.centroid[1]));
  // 主体重心相对正视的位移（画布 uv，v 向下）：su 对 uv 的斜率是 subjectScale·safeScale ⇒ 位移 = −shift / subjectScale（y 向上），v 向下所以 y 分量取反
  const ss = shift(r.view, P.subjectDepth).map((x) => x / P.subjectScale);
  subErr = Math.max(subErr, Math.hypot(r.sub.centroid[0] - front.sub.centroid[0] + ss[0], r.sub.centroid[1] - front.sub.centroid[1] - ss[1]));
  // 背景特征位移（y 向上）= −shift；画布 v 向下，所以 dv = +shift_y
  const sb = shift(r.view, P.backgroundDepth);
  bgErr = Math.max(bgErr, Math.hypot(r.bgShift.dx / (r.bgShift.scale * G.width) + sb[0], r.bgShift.dy / (r.bgShift.scale * G.height) - sb[1]));
  console.log(`  yaw ${key.split(",")[0].padStart(5)} pitch ${key.split(",")[1].padStart(5)}：主体位移 ${(r.sub.centroid[0] - front.sub.centroid[0]).toFixed(4)}, ${(r.sub.centroid[1] - front.sub.centroid[1]).toFixed(4)} uv（公式 ${(-ss[0]).toFixed(4)}, ${ss[1].toFixed(4)}）；背景位移 ${(r.bgShift.dx / (r.bgShift.scale * G.width)).toFixed(4)}, ${(r.bgShift.dy / (r.bgShift.scale * G.height)).toFixed(4)} uv（公式 ${(-sb[0]).toFixed(4)}, ${sb[1].toFixed(4)}）`);
}
check("主体遮罩：逐像素等于「主体图在 su 处采样 × inside(su)」（不露边）", worst.sub < 0.03, `max|Δ| ${worst.sub.toFixed(4)}（${VIEWS.length} 个视角，主体缩放 1.0）`);
check("文字遮罩：逐像素等于「文字图在原始 uv 处采样」", worst.txt < 0.03, `max|Δ| ${worst.txt.toFixed(4)}`);
check("背景：逐像素等于「背景图在 bu 处采样」", worst.bg < 0.03, `max|Δ| ${worst.bg.toFixed(4)}`);
check("线描图：用 su 采样并被主体 alpha 遮住", worst.line < 0.03, `max|Δ| ${worst.line.toFixed(4)}`);
check("转动视角：主体重心位移 = 视差公式（主体前移）", subErr < 0.002, `最大偏差 ${subErr.toFixed(5)} uv；yaw=0.5 时 ${(res["0.5,0"].sub.centroid[0] - front.sub.centroid[0]).toFixed(4)}（公式 ${(-shift(viewVec(0.5, 0), P.subjectDepth)[0] / P.subjectScale).toFixed(4)}）`);
check("转动视角：背景特征位移 = 视差公式（背景反向、读作更深）", bgErr < 0.0012, `最大偏差 ${bgErr.toFixed(5)} uv；yaw=0.5 时 ${(res["0.5,0"].bgShift.dx / (SCALE * G.width)).toFixed(4)}（公式 ${(-shift(viewVec(0.5, 0), P.backgroundDepth)[0]).toFixed(4)}）`);
check("主体相对背景平移（两者位移方向相反）", Math.sign(res["0.5,0"].sub.centroid[0] - front.sub.centroid[0]) === -Math.sign(res["0.5,0"].bgShift.dx) && Math.abs(res["0.5,0"].sub.centroid[0] - front.sub.centroid[0]) > 0.02);
check("文字不动：各视角文字重心不变", textMove < 1e-6, `最大位移 ${textMove.toExponential(2)} uv`);
check("主体不出界：卡面边缘一圈没有主体像素、没有像素被裁掉", border < 0.004 && clipped === 0, `边缘最大 alpha ${border.toFixed(4)}，被裁像素 ${clipped}`);

// 合成画面：文字覆盖处两个视角颜色一致（且等于文字图的颜色）；整体随视角变化
const comp = await c.eval(`(() => {
  const A = HoloApp, f = A.state.fixed, M = A.state.model.built, L = M.layers, G = M.modelJson.geometry, T = L.text;
  const W = A.renderer.canvas.width, H = A.renderer.canvas.height, s = A.view2d().scale;
  const grab = (yaw, pitch) => { f.yaw = yaw; f.pitch = pitch; f.modelDebug = 0; A.draw2d(); return A.readPixels(); };
  const a = grab(0, 0), b = grab(0.5, 0.1);
  const opaque = (u, w) => { // 双线性采样的四个纹素都不透明
    const x = u * T.width - 0.5, y = w * T.height - 0.5, x0 = Math.floor(x), y0 = Math.floor(y);
    for (const xx of [x0, x0 + 1]) for (const yy of [y0, y0 + 1]) { if (xx < 0 || yy < 0 || xx >= T.width || yy >= T.height || T.data[(yy * T.width + xx) * 4 + 3] !== 255) return null; }
    return (Math.min(T.height - 1, y0) * T.width + Math.min(T.width - 1, x0)) * 4;
  };
  let diff = 0, n = 0, tdiff = 0, tmatch = 0, tn = 0;
  for (let py = 0; py < H; py++) for (let x = 0; x < W; x++) {
    const u = (x + 0.5 - W / 2) / (s * G.width) + 0.5, w = 0.5 - (H / 2 - py - 0.5) / (s * G.height);
    if (u < 0 || u > 1 || w < 0 || w > 1) continue;
    const i = ((H - 1 - py) * W + x) * 4;
    const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
    diff += d; n++;
    const t = opaque(u, w);
    if (t !== null) { tdiff = Math.max(tdiff, d); tn++; for (let ch = 0; ch < 3; ch++) tmatch = Math.max(tmatch, Math.abs(a[i + ch] - T.data[t + ch])); }
  }
  f.yaw = 0; f.pitch = 0; f.modelDebug = 0; A.draw2d();
  return { mean: diff / n / 3, tdiff, tmatch, tn };
})()`);
check("合成：转动视角画面变化，文字覆盖处颜色不变且等于文字图", comp.mean > 1 && comp.tn > 1000 && comp.tdiff <= 3 && comp.tmatch <= 2, `整卡平均变化 ${comp.mean.toFixed(2)}/255；文字像素 ${comp.tn}，两视角最大差 ${comp.tdiff}，与文字图最大差 ${comp.tmatch}`);
await shot("model_2d_front.png");
await setView(0.45, 0.15);
await shot("model_2d_yaw.png");

// ---------- 3) 特效叠加 ----------
const grabAll = async () => Buffer.from(await c.eval(`(() => { HoloApp.draw2d(); const p = HoloApp.readPixels(); let s = ""; for (let i = 0; i < p.length; i += 0x8000) s += String.fromCharCode.apply(null, p.subarray(i, i + 0x8000)); return btoa(s); })()`), "base64");
const diffPx = (a, b) => { let s = 0, mx = 0; for (let i = 0; i < a.length; i += 4) for (let ch = 0; ch < 3; ch++) { const d = Math.abs(a[i + ch] - b[i + ch]); s += d; if (d > mx) mx = d; } return { mean: s / (a.length / 4 * 3), max: mx }; };
await setView(0, 0);
const baseNone = await grabAll();
const fxStats = [];
for (const e of FX.EFFECTS) {
  const r = await c.eval(`(() => { try { HoloApp.setModelParams({ effect: "${e.id}" }); HoloApp.draw2d(); const p = HoloApp.readPixels(); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i+1] + p[i+2]; return { mean: s / (p.length / 4 * 3), err: HoloApp.renderer.gl.getError() }; } catch (x) { return { error: x.message.slice(0, 300) }; } })()`);
  fxStats.push({ id: e.id, ...r });
}
check("七个预置都能编译并渲染，无 GL 错误", fxStats.every((r) => !r.error && r.err === 0 && r.mean > 5), fxStats.map((r) => `${r.id} ${r.error ? "ERR" : r.mean.toFixed(0)}`).join(" · "));
await c.eval(`HoloApp.setModelParams({ effect: "classic-holo", foil: 0 })`);
const foil0 = await grabAll();
const d0 = diffPx(baseNone, foil0);
check("特效强度 0 = 无特效（逐像素一致）", d0.max <= 1, `max ${d0.max}`);
await c.eval(`HoloApp.setModelParams({ effect: "classic-holo" })`);
const foilOn = await grabAll();
const d1 = diffPx(baseNone, foilOn);
check("经典镭射：叠加后画面变化", d1.mean > 1, `整卡平均变化 ${d1.mean.toFixed(2)}/255`);

// 描金边：光带扫到主体时轮廓才亮。经典镭射的扫光带在 dot(uv,dir)+dot(view.xy,vs) = 0.25 + k 处
const onBand = -0.184, offBand = 0.095; // 主体中心落在带峰上 / 落在两条带正中间
await c.eval(`HoloApp.setModelParams({ effect: "classic-holo", subjectScale: 1, safeScale: 1 })`);
const lgOn = await c.eval(`__probe(${onBand}, 0, 6, ${JSON.stringify(LG_PARAMS)})`);
const lgOff = await c.eval(`__probe(${offBand}, 0, 6, ${JSON.stringify(LG_PARAMS)})`);
const swOn = await c.eval(`__probe(${onBand}, 0, 7, ${JSON.stringify(LG_PARAMS)})`);
await c.eval(`document.getElementById('resetModelBtn').click()`);
check("描金边：逐像素等于「线描墨线 × 主体 alpha × 扫光」，主体之外不漏", lgOn.maxAbs < 0.05 && lgOn.leak === 0, `max|Δ| ${lgOn.maxAbs.toFixed(4)}，主体外 ${lgOn.leak} 像素`);
check("描金边：光带扫到主体时轮廓发亮（带外不亮）", lgOn.max > 0.5 && lgOn.lit > 300 && lgOff.max < 0.02 && lgOff.lit === 0, `扫到：max ${lgOn.max.toFixed(2)}、亮像素 ${lgOn.lit}；带外：max ${lgOff.max.toFixed(3)}、亮像素 ${lgOff.lit}`);
check("扫光：逐像素等于 pow(max(0, sin(相位)), 锐度)", swOn.maxAbs < 0.01 && swOn.max > 0.9, `max|Δ| ${swOn.maxAbs.toFixed(4)}`);
await setView(onBand, 0);
await c.eval(`HoloApp.setModelParams({ line: 1.8 })`);
const withLine = await grabAll();
await c.eval(`HoloApp.setModelParams({ line: 0 })`);
const noLine = await grabAll();
await c.eval(`HoloApp.setModelParams({ line: 3 })`);
const strongLine = await grabAll();
await c.eval(`HoloApp.setModelParams({ line: 1.8 })`);
const dl = diffPx(noLine, withLine), ds = diffPx(withLine, strongLine);
check("「描金边」滑杆：0 时轮廓不发光，越大越亮", dl.max > 40 && ds.max > 20 && dl.mean < 3, `0→1.8 最大差 ${dl.max}（整卡 ${dl.mean.toFixed(2)}），1.8→3 最大差 ${ds.max}（亮部已接近饱和）`);
await shot("model_fx_classic.png");
await c.eval(`HoloApp.setModelParams({ effect: "ice-crystal" })`);
await shot("model_fx_ice.png");
await c.eval(`HoloApp.setModelParams({ effect: "none" })`);

// 滑杆改视差：主体深度 / 背景深度 / 主体缩放
await setView(0.5, 0);
const subAt = async () => (await c.eval(`__probe(0.5, 0, 1)`));
const bgAt = async () => (await c.eval(`__bgShift(0.5, 0)`));
await setSlider("modelSubjectDepth", 0.8);
let sub = await subAt();
const expectSub = -shift(viewVec(0.5, 0), 0.8)[0] / P.subjectScale;
check("滑杆「主体深度」0.5 → 0.8：主体位移随之变大", Math.abs(sub.centroid[0] - front.sub.centroid[0] - expectSub) < 0.002 && expectSub < -0.045, `实测 ${(sub.centroid[0] - front.sub.centroid[0]).toFixed(4)}（公式 ${expectSub.toFixed(4)}）`);
await setSlider("modelSubjectDepth", 0.5);
await setSlider("modelBackgroundDepth", -0.3);
let bg = await bgAt();
const expectBg = -shift(viewVec(0.5, 0), -0.3)[0];
check("滑杆「背景深度」−0.1 → −0.3：背景位移变成 3 倍", Math.abs(bg.dx / (bg.scale * G.width) - expectBg) < 0.0012, `实测 ${(bg.dx / (bg.scale * G.width)).toFixed(4)}（公式 ${expectBg.toFixed(4)}）`);
await setSlider("modelBackgroundDepth", -0.1);
await setSlider("modelSubjectScale", 1.75);
sub = await subAt();
const areaRatio = sub.sum / front.sub.sum, expectRatio = (P.subjectScale / 1.75) ** 2;
check("滑杆「主体缩放」1.25 → 1.75：主体面积按 1/缩放² 缩小", Math.abs(areaRatio / expectRatio - 1) < 0.03, `面积比 ${areaRatio.toFixed(3)}（公式 ${expectRatio.toFixed(3)}）`);
await c.eval(`document.getElementById('resetModelBtn').click()`);
s = await ui();
check("「重置参数」：滑杆回到默认值", s.sliders.join() === "0,1.8,1.2,1,1,0.5,-0.1,1.25,-0.06,-0.085" && s.params.effect === "none", s.sliders.join());

// ---------- 4) 预装模型：超级蒂安希 ----------
await open(`mode=model&model=mega-diancie&fx=classic-holo&fix=1&w=${W}&h=${H}&scale=${SCALE}&ortho=1&dist=${DIST}&yaw=0&pitch=0`);
await c.until(`!!(HoloApp.state.model.built && HoloApp.renderer.model)`, 60000);
await c.eval(PROBE);
s = await ui();
check("超级蒂安希：1248×1744，参数取自它的 model.json", s.size.join() === "1248,1744" && s.sliders.slice(5).join() === "0.5,-0.1,1.25,-0.06,-0.085" && s.presets.join() === "model-sample,mega-diancie*" && /预装模型：超级蒂安希/.test(s.note), s.stats);
const m0 = await mean();
await setView(0.4, 0);
const m1 = await mean();
check("超级蒂安希 + 经典镭射：渲染非黑、随视角变化、无 GL 错误", m0 > 20 && m1 > 20 && s.glError === 0, `mean ${m0.toFixed(1)} / ${m1.toFixed(1)}`);
{
  const f0 = await c.eval(`__probe(0, 0, 1)`), f1 = await c.eval(`__probe(0.4, 0, 1)`);
  const expect = -shift(viewVec(0.4, 0), 0.5)[0] / 1.25;
  check("超级蒂安希：主体随视角平移（按它自己的视差参数）", f0.sum > 1000 && Math.abs(f1.centroid[0] - f0.centroid[0] - expect) < 0.003, `实测 ${(f1.centroid[0] - f0.centroid[0]).toFixed(4)}（公式 ${expect.toFixed(4)}）`);
}
await setView(-0.2, 0.05);
await shot("model_diancie_classic.png");
await c.eval(`HoloApp.setModelParams({ effect: "none" })`);
await shot("model_diancie_none.png");
await c.eval(`HoloApp.setModelParams({ effect: "classic-holo" })`);
await c.eval(`HoloApp.setFixed(null); HoloApp.setViewMode('3d')`);
await sleep(800);
const m3 = await c.eval(`(() => { const p = HoloApp.viewer.canvas; const g = HoloApp.viewer.renderer.gl; return JSON.stringify({ w: p.width, h: p.height, err: g.getError(), model: !!HoloApp.viewer.renderer.model, fx: HoloApp.viewer.renderer.fx.effect }); })()`);
const mean3d = await c.eval(`(() => { const p = HoloApp.viewer.renderer.readPixels(); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i + 1] + p[i + 2]; return s / (p.length / 4 * 3); })()`);
check("3D 视图：模型 + 特效渲染非黑、无 GL 错误", JSON.parse(m3).model && JSON.parse(m3).err === 0 && mean3d > 5, `mean=${mean3d.toFixed(1)} ${m3}`);
// 从 2D 切到 3D 时特效要带过去：3D 渲染器里的特效 = 当前特效，且画面与「无特效」不同
const fxDiff = await c.eval(`(() => {
  const v = HoloApp.viewer, r = v.renderer;
  const grab = () => { v._renderOnce(); return r.readPixels(); };
  const a = grab();
  HoloApp.setModelParams({ effect: "none" });
  const b = grab();
  HoloApp.setModelParams({ effect: "classic-holo" });
  let s = 0;
  for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  return s / (a.length / 4 * 3);
})()`);
check("2D → 3D：特效参数带进 3D 渲染器（3D 画面与无特效不同）", JSON.parse(m3).fx === "classic-holo" && fxDiff > 1, `3D 特效 ${JSON.parse(m3).fx}，与无特效的平均差 ${fxDiff.toFixed(2)}/255`);
{
  // 3D 视图的特效带时间（噪波漂移、闪星闪烁），所以这项在「无特效」下比：只留视图变换这一个变量
  await c.eval(`HoloApp.setModelParams({ effect: "none" })`);
  const a = Buffer.from(await grab("viewer.renderer", "twin"), "base64"), b = Buffer.from(await grab("viewer.renderer", "glass"), "base64");
  check("镭射大类选的效果不影响全息卡片（3D：彩虹镭射 vs 玻璃碎片逐像素一致）", maxDiff(a, b) <= 1, `max ${maxDiff(a, b)}`);
  await c.eval(`HoloApp.viewer.setEffect(HoloApp.state.effect); HoloApp.setModelParams({ effect: "classic-holo" })`);
}
await shot("model_3d.png");

// ---------- 5) 用户上传四张图；坏输入报错 ----------
const sample = (f) => path.join(ROOT, "assets", "model-sample", "source", f);
const ink = C.makeImage(624, 936, [255, 255, 255, 255]);
for (let y = 380; y < 560; y++) for (let x = 280; x < 344; x++) { const i = (y * 624 + x) * 4; ink.data[i] = ink.data[i + 1] = ink.data[i + 2] = 30; }
const inkFile = path.join(tmp, "线描图.png");
fs.writeFileSync(inkFile, await encodePNG(ink));
const small = C.makeImage(600, 900, [0, 0, 0, 255]);
const smallFile = path.join(tmp, "小图.png");
fs.writeFileSync(smallFile, await encodePNG(small));
const fake = C.cloneImage(sampleLayers().subject);
for (let y = 0; y < fake.height; y++) for (let x = 0; x < fake.width; x++) { const i = (y * fake.width + x) * 4; const v = ((x >> 4) + (y >> 4)) % 2 ? 235 : 205; fake.data[i] = fake.data[i + 1] = fake.data[i + 2] = v; fake.data[i + 3] = 255; }
const fakeFile = path.join(tmp, "棋盘格.png");
fs.writeFileSync(fakeFile, await encodePNG(fake));

async function setFile(selector, file) {
  const { root } = await c.send("DOM.getDocument", { depth: -1 });
  const { nodeId } = await c.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  if (!nodeId) throw new Error("selector not found " + selector);
  await c.send("DOM.setFileInputFiles", { files: [file], nodeId });
  await c.until(`document.getElementById('${selector.slice(1, -4)}Name').textContent.includes('上传')`, 30000);
  await sleep(400);
}

await open(`mode=model`);
s = await ui();
check("未载入：提示选预装模型或上传", s.mode === "model" && !s.built && /请选择预装模型/.test(s.ph), s.ph);
await setFile("#backgroundFile", sample("背景.png"));
s = await ui();
check("上传一张：预装模型卸掉、提示还缺主体与文字", !s.built && !s.glModel && s.sourceKind !== "prebuilt" && /请上传主体、文字/.test(s.ph), s.ph);
await setFile("#subjectFile", sample("主体.png"));
await setFile("#textFile", sample("文字.png"));
await c.until(`!!HoloApp.state.model.built`, 30000);
s = await ui();
check("上传三张 → 自动构建（文字自动识别为黑底亮字）", s.built && s.glModel && s.sourceKind === "inputs" && /黑底亮字/.test(s.note) && /从主体/.test(s.note), s.note);
await setFile("#lineartFile", inkFile);
await c.until(`HoloApp.state.model.built && /来自输入图像/.test(document.getElementById('modelNote').textContent)`, 30000);
s = await ui();
check("上传线描图 → 改用输入图像", s.built && /线描图：来自输入图像/.test(s.note), s.note);
await setFile("#textFile", smallFile);
await c.until(`HoloApp.state.model.error`, 30000);
s = await ui();
check("尺寸不一致 → 报错、不产出模型", !s.built && !s.glModel && !s.dlModel && /构建失败.*尺寸必须一致/.test(s.ph), s.ph);
await shot("model_error.png");
await setFile("#textFile", sample("文字.png"));
await c.until(`!!HoloApp.state.model.built`, 30000);
await setFile("#subjectFile", fakeFile);
await c.until(`HoloApp.state.model.error`, 30000);
s = await ui();
check("主体是假抠图 → 报错、不产出模型", !s.built && !s.glModel && /构建失败.*棋盘格/.test(s.ph), s.ph);
await setFile("#subjectFile", sample("主体.png"));
await c.until(`!!HoloApp.state.model.built`, 30000);

// ---------- 6) 与镭射大类并列：来回切换 ----------
await c.eval(`document.querySelector('#modeToggle [data-mode=dual]').click()`);
await c.eval(`document.querySelector('.preset[data-id="Claude"]').click()`);
await c.until(`!!(HoloApp.state.a && HoloApp.state.b)`, 30000);
await sleep(500);
s = await ui();
const meanLaser = await mean();
check("切回双卡切换：模型卸载、镭射卡正常渲染", s.mode === "dual" && s.source && s.param && !s.modelPanel && !s.glModel && meanLaser > 5, `mean=${meanLaser.toFixed(1)}`);
await c.eval(`document.querySelector('#modeToggle [data-mode=model]').click()`);
await sleep(500);
s = await ui();
check("再切到全息卡片：已构建的模型重新装上", s.mode === "model" && s.built && s.glModel && s.ph === "", s.stats);
await sleep(600);
await shot("site_model.png");

// ---------- 7) 3D 视图：从没载入过模型时切到全息卡片，不能留着上一张卡的残影；自动旋转按时间走 ----------
await open(`mode=dual&preset=Claude&view=3d`);
await c.until(`!!(HoloApp.state.a && HoloApp.state.b && HoloApp.viewer)`, 60000);
await sleep(600);
const stage = () => c.eval(`JSON.stringify({ view3d: !document.getElementById('view3d').hidden, preview: !document.getElementById('preview').hidden, ph: document.getElementById('placeholder').hidden ? '' : document.getElementById('placeholder').textContent, active: !!(HoloApp.viewer && HoloApp.viewer.active) })`);
const st0 = JSON.parse(await stage());
await c.eval(`document.querySelector('#modeToggle [data-mode=model]').click()`);
await sleep(500);
const st1 = JSON.parse(await stage());
check("3D 下的双卡 → 直接点全息卡片（未载入模型）：3D 画布收起、只剩提示", st0.view3d && !st0.ph && !st1.view3d && !st1.preview && /请上传背景、主体、文字/.test(st1.ph) && !st1.active, JSON.stringify({ before: st0, after: st1 }));
await c.eval(`document.querySelector('#modelPresets .preset[data-model="model-sample"]').click()`);
await c.until(`!!HoloApp.state.model.built`, 60000);
await sleep(600);
const st2 = JSON.parse(await stage());
check("随后载入预装模型：3D 画布重新出现", st2.view3d && st2.ph === "" && st2.active, JSON.stringify(st2));
await c.eval(`document.querySelector('#modeToggle [data-mode=dual]').click()`);
await sleep(300);
await c.eval(`document.querySelector('#modeToggle [data-mode=model]').click()`);
await sleep(300);
const fx2 = await c.eval(`HoloApp.viewer.renderer.fx.effect`);
check("3D 下从双卡切回全息卡片：特效参数跟着带过去", fx2 === "classic-holo", fx2);
{
  // 3D「自动摆动」：相机按左右摆动的轨迹走（与导出 GIF 的 sway 同一个动作），页面上没有自动旋转
  const sw = JSON.parse(await c.eval(`(async () => {
    const v = HoloApp.viewer, wait = (ms) => new Promise(r => setTimeout(r, ms));
    const box = document.getElementById('autoSway');
    box.click(); await wait(700);
    const a = v._swayPose ? v._swayPose.yaw : null;
    await wait(1200);
    const b = v._swayPose ? v._swayPose.yaw : null;
    const on = v.sway, autoRotate = v.controls.autoRotate;
    box.click(); await wait(200);
    return JSON.stringify({ a, b, on, autoRotate, off: !v.sway });
  })()`));
  check("3D「自动摆动」：相机按左右摆动轨迹走，页面上没有自动旋转", sw.on && sw.off && Math.abs(sw.a) <= 0.45 && Math.abs(sw.b) <= 0.45 && sw.a !== sw.b && sw.autoRotate !== true, `yaw ${sw.a === null ? "?" : sw.a.toFixed(2)} → ${sw.b === null ? "?" : sw.b.toFixed(2)}`);
}

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
