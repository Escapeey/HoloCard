/* model_render.mjs — 全息模型的最小渲染验证（无头 Chrome，真实 GPU）：
 *   转动视角时主体相对背景平移、文字不动；主体不出界、不露边；坏输入报错而不是产出坏卡。
 * 前置: node test/with-browser.mjs test/model_render.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newTab, connect, sleep } from "./cdp.mjs";
import * as C from "../pipeline/core.mjs";
import { encodePNG, decodePNG } from "../pipeline/png.mjs";
import { sampleLayers } from "../pipeline/sample.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +process.env.PORT || 8767;
const CDP = +process.env.CDP_PORT || 9222;
const OUT = path.join(ROOT, "docs", "analysis", "shots");
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "holocard-model-"));

let fail = 0;
const check = (name, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

const W = 624, H = 936, SCALE = 93.6, DIST = 14; // 2D 取景：正交、卡宽 6.3 → 589.7px
const VIEWS = [[0, 0], [-0.5, 0], [0.5, 0], [0, 0.25], [0.35, -0.2], [-0.25, 0.3]];
const viewVec = (yaw, pitch) => { const cp = Math.cos(pitch); return [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp]; };
const shift = (view, d) => { const k = 1 / Math.max(Math.abs(view[2]), 0.35); return [view[0] * k * d * 0.14, view[1] * k * d * 0.14]; };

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
const ui = async () => JSON.parse(await c.eval(`JSON.stringify({
  mode: HoloApp.state.mode,
  source: !document.getElementById('sourcePanel').hidden, param: !document.getElementById('paramPanel').hidden,
  modelPanel: !document.getElementById('modelPanel').hidden, modelParam: !document.getElementById('modelParamPanel').hidden,
  ph: document.getElementById('placeholder').hidden ? '' : document.getElementById('placeholder').textContent,
  stats: [document.getElementById('statEffect').textContent, document.getElementById('statSize').textContent, document.getElementById('statImages').textContent].join(' | '),
  note: document.getElementById('modelNote').textContent,
  dlModel: !document.getElementById('downloadModelBtn').disabled, dlPng: !document.getElementById('downloadBtn').disabled,
  built: !!HoloApp.state.model.built, glModel: !!(HoloApp.renderer && HoloApp.renderer.model),
  names: ['background', 'subject', 'text', 'lineart'].map(n => document.getElementById(n + 'Name').textContent),
  size: HoloApp.state.model.built ? HoloApp.state.model.built.modelJson.size : null,
  glError: (() => { const g = HoloApp.renderer.gl; return g.getError(); })(),
})`));

// 页面内的探针：按给定视角渲染一帧调试输出，并与「按契约在 JS 里重算的期望值」逐像素比较。
// 只比较正面可见的像素（避开外圈压边与金线两道环），并按几何把像素分成 卡外 / 环 / 正面。
const PROBE = `window.__probe = (yaw, pitch, debug) => {
  const A = HoloApp, f = A.state.fixed, M = A.state.model.built;
  f.yaw = yaw; f.pitch = pitch; f.modelDebug = debug;
  A.draw2d();
  const px = A.readPixels();
  const W = A.renderer.canvas.width, H = A.renderer.canvas.height;
  const v = A.view2d(), s = v.scale, G = M.modelJson.geometry, P = M.modelJson.parallax, S = M.modelJson.safeArea, L = M.layers;
  const len = Math.hypot(v.eye[0], v.eye[1], v.eye[2]), view = [v.eye[0] / len, v.eye[1] / len, v.eye[2] / len];
  const k = 1 / Math.max(Math.abs(view[2]), 0.35);
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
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
  const out = { centroid: [0, 0], sum: 0, n: 0, sumAbs: 0, maxAbs: 0, borderMax: 0, clipped: 0 };
  for (let py = 0; py < H; py++) {
    for (let x = 0; x < W; x++) {
      if (cls(x, py) !== 2) continue;
      const cx = cardX(x), cy = cardY(py), u = cx / G.width + 0.5, w = 0.5 - cy / G.height;
      const i = ((H - 1 - py) * W + x) * 4;
      const su = [(u - 0.5) * P.subjectScale + 0.5 + view[0] * k * P.subjectDepth * 0.14, (w - 0.5) * P.subjectScale + 0.5 + view[1] * k * P.subjectDepth * 0.14];
      su[0] = su[0] * S.scale + S.offset[0]; su[1] = su[1] * S.scale + S.offset[1];
      const bu = [u + view[0] * k * P.backgroundDepth * 0.14, w + view[1] * k * P.backgroundDepth * 0.14];
      const inS = su[0] >= 0 && su[1] >= 0 && su[0] <= 1 && su[1] <= 1 ? 1 : 0;
      let exp, got, weight;
      if (debug === 1) { const sub = bil(L.subject, su[0], su[1]); exp = sub[3] * inS; got = lin(px[i]); weight = got; }
      else if (debug === 2) { exp = bil(L.text, u, w)[3]; got = lin(px[i]); weight = got; }
      else if (debug === 3) {
        const bg = bil(L.background, bu[0], bu[1]);
        exp = bg[0]; got = lin(px[i]);
        weight = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2];
        for (let ch = 1; ch < 3; ch++) { const d = Math.abs(bg[ch] - lin(px[i + ch])); if (d > out.maxAbs) out.maxAbs = d; }
      }
      else if (debug === 4) { const sub = bil(L.subject, su[0], su[1]), line = bil(L.lineart, su[0], su[1]); exp = (1 - line[0]) * inS * sub[3]; got = lin(px[i]); weight = got; }
      else { exp = got = 0; weight = 0; }
      const d = Math.abs(exp - got);
      out.sumAbs += d; if (d > out.maxAbs) out.maxAbs = d; out.n++;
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

// ---------- 1) 载入示例 → 模型 ----------
await open(`mode=model&sample=1&fix=1&w=${W}&h=${H}&scale=${SCALE}&ortho=1&dist=${DIST}&yaw=0&pitch=0`);
await c.until(`!!(HoloApp.state.model.built && HoloApp.renderer.model)`, 60000);
await c.eval(PROBE);
let s = await ui();
check("全息模型：只显示图层 / 模型面板", s.mode === "model" && !s.source && !s.param && s.modelPanel && s.modelParam);
check("载入示例 → 模型构建完成", s.built && s.glModel && s.ph === "" && s.dlModel && s.dlPng && s.size.join() === "624,936", s.stats);
check("登记说明：文字读法 + 线描图来源", /文字读法：黑底亮字/.test(s.note) && /线描图：从主体/.test(s.note), s.note);
check("示例文件占位：线描图未上传", s.names[3].includes("从主体推导"), s.names.join(" / "));
check("无 GL 错误", s.glError === 0, "glError=" + s.glError);

// 「下载模型」的 ZIP：浏览器端压缩 → Node 端读回（此时模型就是示例模型，可与 Node 端重建的逐像素比较）
{
  const zip = Buffer.from(await c.eval(`HoloApp.modelZip()`), "base64");
  const zv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const names = [];
  let o = 0, ok = true;
  const expect = C.buildModel(sampleLayers(), C.loadManifest({ id: "holo-model", source: { background: "背景.png", subject: "主体.png", text: { file: "文字.png", convert: "luminanceAlpha" } } }));
  while (zv.getUint32(o, true) === 0x04034b50) {
    const n = zv.getUint16(o + 26, true), size = zv.getUint32(o + 18, true);
    const name = zip.subarray(o + 30, o + 30 + n).toString("utf8"), body = zip.subarray(o + 30 + n, o + 30 + n + size);
    names.push(name);
    if (C.crc32(body) !== zv.getUint32(o + 14, true)) ok = false;
    if (name.startsWith("layers/")) {
      const a = decodePNG(body), b = expect.layers[name.slice(7, -4)];
      let sum = 0;
      for (let i = 0; i < a.data.length; i += 4) for (let ch = 0; ch < 4; ch++) sum += Math.abs(a.data[i + ch] - b.data[i + ch]);
      if (a.width !== b.width || a.height !== b.height || sum / (a.width * a.height * 4) > 0.5) ok = false; // 页面走 canvas 读图，半透明边缘有取整误差
    } else if (name === "card.glb") { if (C.parseGlb(new Uint8Array(body)).primitives.length !== 5) ok = false; }
    else if (name === "model.json") { const mj = JSON.parse(body.toString("utf8")); if (mj.size.join() !== "624,936" || mj.parallax.subjectScale !== 1.25) ok = false; }
    o += 30 + n + size;
  }
  check("下载模型：ZIP 含 card.glb + 4 张图层 + model.json，CRC 正确、图层可解码", ok && names.join() === "card.glb,layers/subject.png,layers/background.png,layers/text.png,layers/lineart.png,model.json", `${zip.length} 字节`);
}

// ---------- 2) 逐视角：图层按契约采样 ----------
const P = C.DEFAULTS.parallax;
const res = {};
for (const [yaw, pitch] of VIEWS) {
  const view = viewVec(yaw, pitch);
  res[yaw + "," + pitch] = {
    sub: await c.eval(`__probe(${yaw}, ${pitch}, 1)`),
    txt: await c.eval(`__probe(${yaw}, ${pitch}, 2)`),
    bg: await c.eval(`__probe(${yaw}, ${pitch}, 3)`),
    bgShift: yaw === 0 && pitch === 0 ? { dx: 0, dy: 0, scale: SCALE } : await c.eval(`__bgShift(${yaw}, ${pitch})`),
    line: await c.eval(`__probe(${yaw}, ${pitch}, 4)`),
    view,
  };
}
const front = res["0,0"];
let worst = { sub: 0, txt: 0, bg: 0, line: 0 }, clipped = 0, border = 0, textMove = 0, subErr = 0, bgErr = 0;
const G = C.DEFAULTS.geometry;
for (const [key, r] of Object.entries(res)) {
  worst.sub = Math.max(worst.sub, r.sub.maxAbs); worst.txt = Math.max(worst.txt, r.txt.maxAbs);
  worst.bg = Math.max(worst.bg, r.bg.maxAbs); worst.line = Math.max(worst.line, r.line.maxAbs);
  clipped += r.sub.clipped; border = Math.max(border, r.sub.borderMax);
  textMove = Math.max(textMove, Math.hypot(r.txt.centroid[0] - front.txt.centroid[0], r.txt.centroid[1] - front.txt.centroid[1]));
  // 主体重心相对正视的位移（卡面 uv）：su 对 uv 的斜率是 subjectScale·safeScale，所以主体位移 = −shift / subjectScale
  const ss = shift(r.view, P.subjectDepth).map((x) => x / P.subjectScale);
  subErr = Math.max(subErr, Math.hypot(r.sub.centroid[0] - front.sub.centroid[0] + ss[0], r.sub.centroid[1] - front.sub.centroid[1] + ss[1]));
  // 背景特征位移（卡面 uv）= −shift（背景的斜率是 1）；uv 的 v 与屏幕 y 都向下为正
  const sb = shift(r.view, P.backgroundDepth);
  bgErr = Math.max(bgErr, Math.hypot(r.bgShift.dx / (r.bgShift.scale * G.width) + sb[0], r.bgShift.dy / (r.bgShift.scale * G.height) + sb[1]));
  console.log(`  yaw ${key.split(",")[0].padStart(5)} pitch ${key.split(",")[1].padStart(5)}：主体位移 ${(r.sub.centroid[0] - front.sub.centroid[0]).toFixed(4)}, ${(r.sub.centroid[1] - front.sub.centroid[1]).toFixed(4)} uv（公式 ${(-ss[0]).toFixed(4)}, ${(-ss[1]).toFixed(4)}）；背景位移 ${(r.bgShift.dx / (r.bgShift.scale * G.width)).toFixed(4)}, ${(r.bgShift.dy / (r.bgShift.scale * G.height)).toFixed(4)} uv（公式 ${(-sb[0]).toFixed(4)}, ${(-sb[1]).toFixed(4)}）`);
}
check("主体遮罩：逐像素等于「主体图在 su 处采样 × inside(su)」（不露边）", worst.sub < 0.03, `max|Δ| ${worst.sub.toFixed(4)}（${VIEWS.length} 个视角）`);
check("文字遮罩：逐像素等于「文字图在原始 uv 处采样」", worst.txt < 0.03, `max|Δ| ${worst.txt.toFixed(4)}`);
check("背景：逐像素等于「背景图在 bu 处采样」", worst.bg < 0.03, `max|Δ| ${worst.bg.toFixed(4)}`);
check("线描墨线：用 su 采样并被主体 alpha 遮住", worst.line < 0.03, `max|Δ| ${worst.line.toFixed(4)}`);
check("转动视角：主体重心位移 = 视差公式（主体前移）", subErr < 0.002, `最大偏差 ${subErr.toFixed(5)} uv；yaw=0.5 时位移 ${(res["0.5,0"].sub.centroid[0] - front.sub.centroid[0]).toFixed(4)}（公式 ${(-shift(viewVec(0.5, 0), P.subjectDepth)[0] / P.subjectScale).toFixed(4)}）`);
check("转动视角：背景特征位移 = 视差公式（背景反向、读作更深）", bgErr < 0.0012, `最大偏差 ${bgErr.toFixed(5)} uv；yaw=0.5 时位移 ${(res["0.5,0"].bgShift.dx / (SCALE * G.width)).toFixed(4)}（公式 ${(-shift(viewVec(0.5, 0), P.backgroundDepth)[0]).toFixed(4)}）`);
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
await c.eval(`(() => { const f = HoloApp.state.fixed; f.yaw = 0.45; f.pitch = 0.15; HoloApp.draw2d(); })()`);
await shot("model_2d_yaw.png");

// ---------- 3) 3D 视图 ----------
await c.eval(`HoloApp.setFixed(null); HoloApp.setViewMode('3d')`);
await sleep(800);
const m3 = await c.eval(`(() => { const p = HoloApp.viewer.canvas; const g = HoloApp.viewer.renderer.gl; return JSON.stringify({ w: p.width, h: p.height, err: g.getError(), model: !!HoloApp.viewer.renderer.model }); })()`);
const mean3d = await c.eval(`(() => { const p = HoloApp.viewer.renderer.readPixels(); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i + 1] + p[i + 2]; return s / (p.length / 4 * 3); })()`);
check("3D 视图：模型渲染非黑、无 GL 错误", JSON.parse(m3).model && JSON.parse(m3).err === 0 && mean3d > 5, `mean=${mean3d.toFixed(1)} ${m3}`);
await shot("model_3d.png");

// ---------- 4) 用户上传四张图；坏输入报错 ----------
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
check("未上传：提示缺少的图层", s.mode === "model" && !s.built && /请上传背景、主体、文字/.test(s.ph), s.ph);
await setFile("#backgroundFile", sample("背景.png"));
await setFile("#subjectFile", sample("主体.png"));
s = await ui();
check("只传两张：仍提示缺文字", !s.built && /请上传文字/.test(s.ph), s.ph);
await setFile("#textFile", sample("文字.png"));
await c.until(`!!HoloApp.state.model.built`, 30000);
s = await ui();
check("上传三张 → 自动构建（文字自动识别为黑底亮字）", s.built && s.glModel && /黑底亮字/.test(s.note) && /从主体/.test(s.note), s.note);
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

// ---------- 5) 与镭射大类并列：来回切换 ----------
await c.eval(`document.querySelector('#modeToggle [data-mode=dual]').click()`);
await c.eval(`document.querySelector('.preset[data-id="Claude"]').click()`);
await c.until(`!!(HoloApp.state.a && HoloApp.state.b)`, 30000);
await sleep(500);
s = await ui();
const mean = await c.eval(`(() => { const p = HoloApp.readPixels(); let x = 0; for (let i = 0; i < p.length; i += 4) x += p[i] + p[i + 1] + p[i + 2]; return x / (p.length / 4 * 3); })()`);
check("切回双卡切换：模型卸载、镭射卡正常渲染", s.mode === "dual" && s.source && s.param && !s.modelPanel && !s.glModel && mean > 5, `mean=${mean.toFixed(1)}`);
await c.eval(`document.querySelector('#modeToggle [data-mode=model]').click()`);
await sleep(500);
s = await ui();
check("再切到全息模型：已构建的模型重新装上", s.mode === "model" && s.built && s.glModel && s.ph === "", s.stats);
await sleep(600);
await shot("site_model.png");

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
