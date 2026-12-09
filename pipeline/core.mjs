/*
 * pipeline/core.mjs — 全息卡模型流水线（纯函数，Node 与浏览器共用，零依赖）
 *
 * 借鉴 holo-card-studio（HoloForge）的「全息卡模型」构建方案，只取「模型」这一段：
 *   四张图（背景 / 文字 / 主体 / 线描图）+ 一份最小清单  →  card.glb（几何）+ layers/*.png（登记后的图层）+ model.json
 * 模型里不含任何「怎么闪」的信息；渲染端按「表面角色」（web_front / web_edge / web_back / web_gold）和「图层名」绑定。
 *
 * 景深不是几何做出来的：卡是一块平板，深度来自渲染时按视角对每层做 UV 偏移（2.5D 视差），见 parallax()。
 * 没有：特效、演示页面、Blender 阶段、文字自动排版、平面卡路线、双卡面、背面印刷。
 */
export const SCHEMA = 1;
export const LAYERS = ["subject", "background", "text", "lineart"];
export const ROLES = ["front", "edge", "back", "gold"];
export const MIN_SIZE = 256; // 短边最小像素
export const CONVERSIONS = ["auto", "alpha", "luminanceAlpha", "inverseLuminance"];
export const DEFAULTS = {
  // 超级蒂安希的取值；subjectDepth 按用户要求由 0.4 改为 0.5（v0.3.0）
  parallax: { subjectScale: 1.25, subjectDepth: 0.5, backgroundDepth: -0.1 },
  safeArea: { scale: 1.12, offset: [-0.06, -0.085] },
  geometry: { width: 6.3, height: 9.45, thickness: 0.045, radius: 0.2 },
};

// 几何常量（卡空间：x 向右、y 向上、z 朝观众；原点在正面中心，正面 z=0，背面 z=-thickness）
export const SEGMENTS = 12; // 每个圆角的分段
export const FRAME_BAND = 0.06, FRAME_Z = 0.025; // 外圈压边：带宽、抬高
export const GOLD_MARGIN = 0.17, GOLD_BAND = 0.018, GOLD_Z = 0.026; // 内圈金线：内缩、带宽带、抬高
// 没有特效的查看器里每个角色显示的中性色（线性 RGBA + 金属度 / 粗糙度）
const PREVIEW = {
  front: [0.8, 0.8, 0.8, 0.0, 0.5],
  edge: [0.55, 0.34, 0.1, 0.8, 0.35],
  back: [0.025, 0.042, 0.064, 0.0, 0.6],
  gold: [0.52, 0.36, 0.15, 1.0, 0.3],
};

export class ModelError extends Error {}
export class ManifestError extends ModelError {}
export class LayerError extends ModelError {}
export class ValidationError extends ModelError {}

// ------------------------------------------------------------------
// 图像：{ width, height, data: Uint8ClampedArray(RGBA, 第 0 行 = 图的顶边) }
// ------------------------------------------------------------------
export function makeImage(width, height, fill = [0, 0, 0, 0]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = fill[0]; data[i + 1] = fill[1]; data[i + 2] = fill[2]; data[i + 3] = fill[3]; }
  return { width, height, data };
}
export function cloneImage(img) { return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) }; }
const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
/** 是否存在真正透明的像素（alpha < 255）。画出来的棋盘格 alpha 全是 255，不算。 */
export function hasTransparency(img) {
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
  return false;
}
/** 最外一圈像素的平均亮度（先缩到 32×48 再取边框）：区分黑底 / 白底。 */
export function borderMean(img) {
  const W = 32, H = 48;
  let sum = 0, n = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (x !== 0 && x !== W - 1 && y !== 0 && y !== H - 1) continue;
      const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) / W) * img.width));
      const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) / H) * img.height));
      const i = (sy * img.width + sx) * 4;
      sum += lum(img.data[i], img.data[i + 1], img.data[i + 2]); n++;
    }
  }
  return sum / n;
}

// ------------------------------------------------------------------
// 清单 card.json
// ------------------------------------------------------------------
function num(v, where) {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new ManifestError(`${where} 必须是数字`);
  return v;
}
function section(value, name, def) {
  if (value == null) return JSON.parse(JSON.stringify(def));
  if (typeof value !== "object" || Array.isArray(value)) throw new ManifestError(`${name} 必须是对象`);
  const out = JSON.parse(JSON.stringify(def));
  for (const [k, v] of Object.entries(value)) {
    if (!(k in def)) throw new ManifestError(`${name}.${k} 不是有效字段（可选：${Object.keys(def).join(", ")}）`);
    out[k] = Array.isArray(v) ? v.map((x, i) => num(x, `${name}.${k}[${i}]`)) : num(v, `${name}.${k}`);
  }
  return out;
}

/**
 * 最小清单：
 *   { "id": "my-card", "source": { "background": "背景.png", "subject": "主体.png", "text": "文字.png", "lineart": "线描图.png" } }
 * 可选：title；source.text.convert（auto / alpha / luminanceAlpha / inverseLuminance）与 color；source.lineart 写成
 * { "from": "subject", "mode": "edges" } 或省略 = 从主体轮廓推导；parallax / safeArea / geometry 覆盖默认值。
 */
export function loadManifest(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new ManifestError("清单必须是 JSON 对象");
  const id = String(data.id || "");
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new ManifestError(`id "${id}" 只能是小写字母、数字和连字符（它会作为目录名）`);
  const src = data.source || {};
  if (typeof src !== "object" || Array.isArray(src)) throw new ManifestError("source 必须是对象");
  for (const k of Object.keys(src)) if (!LAYERS.includes(k)) throw new ManifestError(`source.${k} 不是图层名（可选：${LAYERS.join(", ")}）`);
  const source = {};
  for (const name of LAYERS) {
    const spec = src[name];
    if (spec == null) { source[name] = null; continue; }
    if (typeof spec === "string") { source[name] = { file: spec }; continue; }
    if (typeof spec !== "object" || Array.isArray(spec)) throw new ManifestError(`source.${name} 必须是文件名或对象`);
    for (const k of Object.keys(spec)) if (!["file", "convert", "color", "from", "mode"].includes(k)) throw new ManifestError(`source.${name}.${k} 不是有效字段`);
    if ("from" in spec) {
      if (name !== "lineart" || spec.from !== "subject" || (spec.mode || "edges") !== "edges") throw new ManifestError(`source.${name} 只支持 { "from": "subject", "mode": "edges" }`);
      source[name] = { derive: "edges" };
      continue;
    }
    if (typeof spec.file !== "string") throw new ManifestError(`source.${name} 需要 file`);
    const s = { file: spec.file };
    if (spec.convert != null) {
      if (!CONVERSIONS.includes(spec.convert)) throw new ManifestError(`source.${name}.convert 必须是 ${CONVERSIONS.join(" / ")} 之一`);
      s.convert = spec.convert;
    }
    if (spec.color != null) {
      if (!/^#[0-9a-fA-F]{6}$/.test(String(spec.color))) throw new ManifestError(`source.${name}.color 必须形如 #f4d087`);
      s.color = String(spec.color);
    }
    source[name] = s;
  }
  for (const name of ["background", "subject", "text"]) if (!source[name]) throw new ManifestError(`source.${name} 是必填的（四张图：背景 / 主体 / 文字 / 线描图）`);
  const geometry = section(data.geometry, "geometry", DEFAULTS.geometry);
  if (Math.min(geometry.width, geometry.height, geometry.thickness) <= 0 || geometry.radius < 0.01 || geometry.radius > Math.min(geometry.width, geometry.height) / 2) {
    throw new ManifestError("geometry 需要 width / height / thickness > 0 且 0.01 <= radius <= 短边的一半");
  }
  return {
    id,
    title: String(data.title || id),
    source,
    parallax: section(data.parallax, "parallax", DEFAULTS.parallax),
    safeArea: section(data.safeArea, "safeArea", DEFAULTS.safeArea),
    geometry,
  };
}

// ------------------------------------------------------------------
// 图层登记（prepare）
// ------------------------------------------------------------------
function sameSize(img, size, name) {
  if (img.width !== size[0] || img.height !== size[1]) {
    throw new LayerError(`${name} 是 ${img.width}×${img.height}，背景是 ${size[0]}×${size[1]} —— 四张图尺寸必须一致（背景决定成品尺寸）`);
  }
}

function cutout(img, name) {
  if (!hasTransparency(img)) {
    throw new LayerError(`${name} 没有真正的透明像素：必须是带 alpha 的抠图，画出来的棋盘格不算透明`);
  }
  return cloneImage(img);
}

function guessText(img) {
  if (hasTransparency(img)) return "alpha";
  const border = borderMean(img);
  if (border < 60) return "luminanceAlpha";
  if (border > 200) return "inverseLuminance";
  throw new LayerError("文字读不出来：既没有 alpha，也不是黑底亮字或白底深字 —— 请在清单里指定 convert");
}

function convertText(img, convert, color) {
  const how = convert === "auto" || !convert ? guessText(img) : convert;
  const out = makeImage(img.width, img.height);
  const d = img.data, o = out.data;
  let cr = 0, cg = 0, cb = 0;
  if (color) { cr = parseInt(color.slice(1, 3), 16); cg = parseInt(color.slice(3, 5), 16); cb = parseInt(color.slice(5, 7), 16); }
  for (let i = 0; i < d.length; i += 4) {
    if (how === "alpha") { o[i] = d[i]; o[i + 1] = d[i + 1]; o[i + 2] = d[i + 2]; o[i + 3] = d[i + 3]; continue; }
    const l = lum(d[i], d[i + 1], d[i + 2]);
    if (how === "luminanceAlpha") { // 黑底亮字：亮度转不透明度，保留原色
      o[i] = d[i]; o[i + 1] = d[i + 1]; o[i + 2] = d[i + 2];
      o[i + 3] = l <= 12 ? 0 : l >= 140 ? 255 : (l - 12) * 2;
    } else { // 白底深字：反相亮度转不透明度
      if (color) { o[i] = cr; o[i + 1] = cg; o[i + 2] = cb; } else { o[i] = d[i]; o[i + 1] = d[i + 1]; o[i + 2] = d[i + 2]; }
      o[i + 3] = 255 - l;
    }
  }
  return { image: out, how };
}

/** 线描图：白底墨线。带 alpha 的先合成到白底；暗底亮线取反。 */
function lineartFromFile(img) {
  const out = makeImage(img.width, img.height, [255, 255, 255, 255]);
  const d = img.data, o = out.data;
  if (hasTransparency(img)) {
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255;
      o[i] = d[i] * a + 255 * (1 - a); o[i + 1] = d[i + 1] * a + 255 * (1 - a); o[i + 2] = d[i + 2] * a + 255 * (1 - a);
    }
    return out;
  }
  const invert = borderMean(img) < 100;
  for (let i = 0; i < d.length; i += 4) {
    const v = invert ? 255 - lum(d[i], d[i + 1], d[i + 2]) : lum(d[i], d[i + 1], d[i + 2]);
    o[i] = o[i + 1] = o[i + 2] = v;
  }
  return out;
}

/**
 * 从抠图推导线描图：轮廓（alpha 的膨胀 − 腐蚀）加上主体内部的边缘，白底墨线。
 * （对应 holo-card-studio 的 prepare.edges_from_subject：MaxFilter(9) − MinFilter(9) + FIND_EDGES + 高斯模糊 1.1 + ×3）
 */
export function edgesFromSubject(subject) {
  const { width: W, height: H, data: d } = subject;
  const n = W * H;
  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) alpha[i] = d[i * 4 + 3];
  // 轮廓环：9×9 最大值 − 最小值（可分离）
  const R = 4;
  const morph = (src, f) => {
    const tmp = new Float32Array(n), out = new Float32Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = f === "max" ? -1 : 256;
      for (let k = -R; k <= R; k++) { const xx = Math.min(W - 1, Math.max(0, x + k)); const s = src[y * W + xx]; v = f === "max" ? Math.max(v, s) : Math.min(v, s); }
      tmp[y * W + x] = v;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let v = f === "max" ? -1 : 256;
      for (let k = -R; k <= R; k++) { const yy = Math.min(H - 1, Math.max(0, y + k)); const s = tmp[yy * W + x]; v = f === "max" ? Math.max(v, s) : Math.min(v, s); }
      out[y * W + x] = v;
    }
    return out;
  };
  const ring = morph(alpha, "max");
  const lo = morph(alpha, "min");
  for (let i = 0; i < n; i++) ring[i] -= lo[i];
  // 内部边缘：抠图合成到白底后取灰度，做 3×3 边缘卷积
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = alpha[i] / 255;
    gray[i] = lum(d[i * 4] * a + 255 * (1 - a), d[i * 4 + 1] * a + 255 * (1 - a), d[i * 4 + 2] * a + 255 * (1 - a));
  }
  let edges = new Float32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) {
      const xx = Math.min(W - 1, Math.max(0, x + j)), yy = Math.min(H - 1, Math.max(0, y + k));
      s += gray[yy * W + xx] * ((j === 0 && k === 0) ? 8 : -1);
    }
    edges[y * W + x] = alpha[y * W + x] > 0 ? Math.min(255, Math.max(0, s)) : 0;
  }
  // 高斯模糊 σ=1.1（可分离，核半径 4）
  const sigma = 1.1, kr = 4;
  const ker = new Float32Array(2 * kr + 1);
  let ks = 0;
  for (let k = -kr; k <= kr; k++) { ker[k + kr] = Math.exp(-(k * k) / (2 * sigma * sigma)); ks += ker[k + kr]; }
  for (let k = 0; k < ker.length; k++) ker[k] /= ks;
  const tmp = new Float32Array(n), blur = new Float32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let k = -kr; k <= kr; k++) s += edges[y * W + Math.min(W - 1, Math.max(0, x + k))] * ker[k + kr]; tmp[y * W + x] = s; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let k = -kr; k <= kr; k++) s += tmp[Math.min(H - 1, Math.max(0, y + k)) * W + x] * ker[k + kr]; blur[y * W + x] = Math.min(255, s * 3); }
  const out = makeImage(W, H, [255, 255, 255, 255]);
  for (let i = 0; i < n; i++) {
    const v = 255 - Math.max(ring[i], blur[i]);
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v;
  }
  return out;
}

/**
 * 把四张图登记成图层。inputs: { background, subject, text, lineart? }（图像对象）。
 * 返回 { layers: { subject, background, text, lineart }, notes: [字符串] }。
 */
export function prepareLayers(inputs, manifest, log = () => {}) {
  const notes = [];
  const bg = inputs.background;
  if (!bg) throw new LayerError("缺少背景图");
  const size = [bg.width, bg.height];
  if (Math.min(size[0], size[1]) < MIN_SIZE) throw new LayerError(`图太小：背景 ${size[0]}×${size[1]}，短边至少 ${MIN_SIZE}px`);
  for (const name of LAYERS) if (inputs[name]) sameSize(inputs[name], size, name);
  const background = makeImage(size[0], size[1], [0, 0, 0, 255]);
  background.data.set(bg.data);
  for (let i = 3; i < background.data.length; i += 4) background.data[i] = 255; // 背景永远不透明
  if (!inputs.subject) throw new LayerError("缺少主体图");
  const subject = cutout(inputs.subject, "主体");
  if (!inputs.text) throw new LayerError("缺少文字图");
  const text = convertText(inputs.text, manifest.source.text.convert, manifest.source.text.color);
  notes.push(`文字读法：${{ alpha: "alpha", luminanceAlpha: "黑底亮字（亮度转不透明度）", inverseLuminance: "白底深字（反相亮度转不透明度）" }[text.how]}`);
  let lineart;
  if (inputs.lineart) { lineart = lineartFromFile(inputs.lineart); notes.push("线描图：来自输入图像"); }
  else { lineart = edgesFromSubject(subject); notes.push("线描图：从主体轮廓与内部边缘推导"); }
  log(notes.join("；"));
  return { layers: { subject, background, text: text.image, lineart }, notes, textHow: text.how };
}

// ------------------------------------------------------------------
// 图层校验（validate）：按着色器读图层的方式检查，不合格就报错
// ------------------------------------------------------------------
export function validateLayers(layers) {
  const report = {};
  let size = null;
  for (const name of LAYERS) {
    const img = layers[name];
    if (!img) throw new ValidationError(`缺少图层 ${name}`);
    if (!size) size = [img.width, img.height];
    if (img.width !== size[0] || img.height !== size[1]) throw new ValidationError(`图层尺寸不一致：${name} 是 ${img.width}×${img.height}，应为 ${size[0]}×${size[1]}`);
    if (Math.min(img.width, img.height) < MIN_SIZE) throw new ValidationError(`图太小：${name} 是 ${img.width}×${img.height}，短边至少 ${MIN_SIZE}px`);
    const item = { size: [img.width, img.height] };
    if (name === "subject" || name === "text") {
      const d = img.data;
      let transparent = 0, solid = 0;
      const total = d.length / 4;
      for (let i = 3; i < d.length; i += 4) { if (d[i] < 16) transparent++; else if (d[i] >= 128) solid++; }
      const tf = transparent / total, sf = solid / total;
      if (tf < 0.01 || sf < 0.001) {
        throw new ValidationError(`${name === "subject" ? "主体" : "文字"}需要同时有可见像素和真正透明的像素（透明 ${(tf * 100).toFixed(2)}%，可见 ${(sf * 100).toFixed(2)}%）—— 画出来的棋盘格不算透明`);
      }
      item.transparent_fraction = +tf.toFixed(4);
      item.visible_fraction = +sf.toFixed(4);
    }
    if (name === "lineart") {
      let lo = 255, hi = 0;
      for (let i = 0; i < img.data.length; i += 4) { const l = lum(img.data[i], img.data[i + 1], img.data[i + 2]); if (l < lo) lo = l; if (l > hi) hi = l; }
      if (lo > 80 || hi < 230) throw new ValidationError(`线描图必须是白底墨线（最暗 ${lo.toFixed(0)}，最亮 ${hi.toFixed(0)}；要求最暗 ≤80、最亮 ≥230）`);
      item.darkest = Math.round(lo);
      item.lightest = Math.round(hi);
    }
    report[name] = item;
  }
  return report;
}

// ------------------------------------------------------------------
// 几何（卡空间）
// ------------------------------------------------------------------
export function perimeter(width, height, radius, segments = SEGMENTS) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const pts = [];
  const corners = [
    [width / 2 - r, height / 2 - r, 0],
    [-(width / 2 - r), height / 2 - r, 90],
    [-(width / 2 - r), -(height / 2 - r), 180],
    [width / 2 - r, -(height / 2 - r), 270],
  ];
  for (const [cx, cy, start] of corners) {
    for (let s = 0; s <= segments; s++) {
      const a = ((start + (s * 90) / segments) * Math.PI) / 180;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  }
  return pts; // 4 × (segments + 1) 个点，逆时针，从右上角开始
}
const uvOf = (x, y, w, h) => [x / w + 0.5, 0.5 - y / h]; // 整卡平面投影，v=0 在图的顶边（glTF 约定）

function ring(key, width, height, band, radius, z, role, cardW, cardH) {
  const outer = perimeter(width, height, radius);
  const inner = perimeter(width - 2 * band, height - 2 * band, Math.max(radius - band, 0.01));
  const n = outer.length;
  const verts = [...outer, ...inner].map(([x, y]) => [x, y, 0]);
  const faces = [], roles = [];
  for (let i = 0; i < n; i++) { faces.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]); roles.push(role); }
  // UV 一律按整卡平面投影（cardW × cardH），不按环自己的外框
  return { key, verts, faces, roles, uvs: [...outer, ...inner].map(([x, y]) => uvOf(x, y, cardW, cardH)), offset: z };
}

export function buildShapes(g = DEFAULTS.geometry) {
  const { width, height, thickness, radius } = g;
  const outline = perimeter(width, height, radius);
  const n = outline.length;
  const verts = [...outline.map(([x, y]) => [x, y, 0]), ...outline.map(([x, y]) => [x, y, -thickness])];
  const faces = [Array.from({ length: n }, (_, i) => i)], roles = ["front"];
  for (let i = 0; i < n; i++) { faces.push([i, n + i, n + ((i + 1) % n), (i + 1) % n]); roles.push("edge"); }
  faces.push(Array.from({ length: n }, (_, i) => 2 * n - 1 - i)); roles.push("back");
  const card = { key: "card", verts, faces, roles, uvs: [...outline, ...outline].map(([x, y]) => uvOf(x, y, width, height)), offset: 0 };
  const frame = ring("frame", width, height, FRAME_BAND, radius, FRAME_Z, "edge", width, height);
  const gold = ring("gold", width - GOLD_MARGIN, height - GOLD_MARGIN, GOLD_BAND, radius, GOLD_Z, "gold", width, height);
  return [card, frame, gold];
}

// ------------------------------------------------------------------
// GLB：几十行直接写二进制（一个节点一个形状，一个角色一个 primitive，平面法线，材质名 web_<角色>）
// ------------------------------------------------------------------
const FLOAT = 5126, USHORT = 5123, UINT = 5125;
const ARRAY_BUFFER = 34962, ELEMENT_ARRAY_BUFFER = 34963;

function faceNormal(verts, face) {
  const [a, b, c] = [verts[face[0]], verts[face[1]], verts[face[2]]];
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  return [n[0] / len, n[1] / len, n[2] / len];
}

export function encodeGlb(shapes, extras = {}) {
  const roles = ROLES.filter((r) => shapes.some((s) => s.roles.includes(r)));
  const nodes = [], meshes = [], accessors = [], views = [];
  const chunks = [];
  let offset = 0;
  const add = (typed, componentType, type, count, target) => {
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); offset += pad; }
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.byteLength, target });
    chunks.push(bytes); offset += bytes.byteLength;
    accessors.push({ bufferView: views.length - 1, componentType, count, type });
    return accessors.length - 1;
  };
  for (const shape of shapes) {
    const primitives = [];
    const ownRoles = roles.filter((r) => shape.roles.includes(r));
    for (const role of ownRoles) {
      const pos = [], nor = [], uv = [], idx = [];
      for (let f = 0; f < shape.faces.length; f++) {
        if (shape.roles[f] !== role) continue;
        const face = shape.faces[f];
        const n = faceNormal(shape.verts, face); // 每个面独占顶点，法线就是面法线
        const first = pos.length / 3;
        for (const i of face) { pos.push(...shape.verts[i]); nor.push(...n); uv.push(...shape.uvs[i]); }
        for (let k = 1; k < face.length - 1; k++) idx.push(first, first + k, first + k + 1);
      }
      const vcount = pos.length / 3;
      const wide = vcount > 65535;
      const prim = { attributes: {}, material: roles.indexOf(role), extras: { role } };
      prim.attributes.POSITION = add(new Float32Array(pos), FLOAT, "VEC3", vcount, ARRAY_BUFFER);
      prim.attributes.NORMAL = add(new Float32Array(nor), FLOAT, "VEC3", vcount, ARRAY_BUFFER);
      prim.attributes.TEXCOORD_0 = add(new Float32Array(uv), FLOAT, "VEC2", vcount, ARRAY_BUFFER);
      prim.indices = add(wide ? new Uint32Array(idx) : new Uint16Array(idx), wide ? UINT : USHORT, "SCALAR", idx.length, ELEMENT_ARRAY_BUFFER);
      const acc = accessors[prim.attributes.POSITION];
      acc.min = [0, 1, 2].map((i) => Math.min(...pos.filter((_, j) => j % 3 === i)));
      acc.max = [0, 1, 2].map((i) => Math.max(...pos.filter((_, j) => j % 3 === i)));
      primitives.push(prim);
    }
    meshes.push({ name: shape.key, primitives, extras: { roles: ownRoles } });
    const node = { name: shape.key, mesh: meshes.length - 1, extras: { roles: ownRoles } };
    if (shape.offset) node.translation = [0, 0, shape.offset];
    nodes.push(node);
  }
  nodes.push({ name: "card-root", children: nodes.map((_, i) => i) });
  const pad = (4 - (offset % 4)) % 4;
  if (pad) { chunks.push(new Uint8Array(pad)); offset += pad; }
  const doc = {
    asset: { version: "2.0", generator: "holocard" },
    extras: { axes: "x right, y up, z towards the viewer; origin at the centre of the front face", ...extras },
    scene: 0,
    scenes: [{ name: "Card", nodes: [nodes.length - 1] }],
    nodes,
    materials: roles.map((role) => ({
      name: `web_${role}`,
      doubleSided: false,
      pbrMetallicRoughness: { baseColorFactor: [...PREVIEW[role].slice(0, 3), 1], metallicFactor: PREVIEW[role][3], roughnessFactor: PREVIEW[role][4] },
      extras: { role },
    })),
    meshes, accessors, bufferViews: views,
    buffers: [{ byteLength: offset }],
  };
  let json = new TextEncoder().encode(JSON.stringify(doc));
  const jpad = (4 - (json.length % 4)) % 4;
  if (jpad) { const t = new Uint8Array(json.length + jpad).fill(0x20); t.set(json); json = t; }
  const total = 12 + 8 + json.length + 8 + offset;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, json.length, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(json, 20);
  const b = 20 + json.length;
  dv.setUint32(b, offset, true); dv.setUint32(b + 4, 0x004e4942, true);
  let p = b + 8;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

/** 读回 GLB：每个 primitive 带角色、顶点数组与节点平移。 */
export function parseGlb(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new ModelError("不是 GLB 文件");
  if (dv.getUint32(4, true) !== 2) throw new ModelError("只支持 glTF 2.0");
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4e4f534a) throw new ModelError("GLB 缺少 JSON 块");
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(dv.buffer, dv.byteOffset + 20, jsonLen)));
  const binStart = 20 + jsonLen + 8;
  const accessor = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
    const Ctor = { [FLOAT]: Float32Array, [USHORT]: Uint16Array, [UINT]: Uint32Array }[a.componentType];
    return new Ctor(dv.buffer.slice(dv.byteOffset + binStart + v.byteOffset, dv.byteOffset + binStart + v.byteOffset + v.byteLength), 0, a.count * n);
  };
  const primitives = [];
  for (const node of json.nodes) {
    if (node.mesh == null) continue;
    const t = node.translation || [0, 0, 0];
    for (const p of json.meshes[node.mesh].primitives) {
      const mat = json.materials[p.material];
      const role = (p.extras && p.extras.role) || (mat.extras && mat.extras.role) || String(mat.name).replace(/^web_/, "");
      primitives.push({ node: node.name, role, material: mat.name, position: accessor(p.attributes.POSITION), normal: accessor(p.attributes.NORMAL), uv: accessor(p.attributes.TEXCOORD_0), indices: accessor(p.indices), translation: t });
    }
  }
  return { json, primitives };
}

// ------------------------------------------------------------------
// 视差（2.5D）：渲染端按视角对每层做 UV 偏移；这里的 JS 版供测试与校验用
// ------------------------------------------------------------------
// 坐标约定：卡面 uv 与视线都用「y 向上」（与卡空间一致）；GLB 的 TEXCOORD_0 是 glTF 约定（v=0 在图的顶边），
// 渲染时先翻成 y 向上再算视差，采样纹理时再翻回去。toUp / toDown 就是这一步。
export const toUp = (uv) => [uv[0], 1 - uv[1]];
export const toDown = (p) => [p[0], 1 - p[1]];
/** view = 由表面指向观察者的单位向量（卡空间，y 向上）。p 为卡面 uv（y 向上）。 */
export function parallax(p, s, d, view) {
  const k = 1 / Math.max(Math.abs(view[2]), 0.35);
  return [(p[0] - 0.5) * s + 0.5 + view[0] * k * d * 0.14, (p[1] - 0.5) * s + 0.5 + view[1] * k * d * 0.14];
}
export const inside = (p) => (p[0] >= 0 && p[1] >= 0 && p[0] <= 1 && p[1] <= 1 ? 1 : 0);
/** 主体 / 线描图的采样坐标；背景的采样坐标（都是 y 向上的卡面 uv）。 */
export function subjectUV(uv, parallaxP, safeArea, view) {
  const q = parallax(uv, parallaxP.subjectScale, parallaxP.subjectDepth, view);
  return [q[0] * safeArea.scale + safeArea.offset[0], q[1] * safeArea.scale + safeArea.offset[1]];
}
export function backgroundUV(uv, parallaxP, view) { return parallax(uv, 1, parallaxP.backgroundDepth, view); }

// ------------------------------------------------------------------
// 一条命令的核心：四张图 + 清单 → 模型三件套
// ------------------------------------------------------------------
export function buildModel(inputs, manifestData, log = () => {}) {
  const manifest = manifestData.id && manifestData.source && manifestData.parallax ? manifestData : loadManifest(manifestData);
  const { layers, notes, textHow } = prepareLayers(inputs, manifest, log);
  const report = validateLayers(layers);
  const shapes = buildShapes(manifest.geometry);
  const glb = encodeGlb(shapes, { card: manifest.id });
  const modelJson = {
    schema: SCHEMA,
    id: manifest.id,
    title: manifest.title,
    geometry: { file: "card.glb", ...manifest.geometry },
    roles: ROLES.map((r) => `web_${r}`),
    layers: Object.fromEntries(LAYERS.map((n) => [n, `layers/${n}.png`])),
    size: [layers.background.width, layers.background.height],
    parallax: manifest.parallax,
    safeArea: manifest.safeArea,
  };
  return { manifest, layers, notes, textHow, report, shapes, glb, modelJson };
}

// ------------------------------------------------------------------
// 打包：PNG 编码（deflate 由调用方提供）与 ZIP（仅存储，不压缩）
// ------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// PNG 逐行滤波：每行在 5 种滤波里挑「绝对值之和最小」的一种（标准启发式），体积比一律不滤波小两三成
function filterScanlines(data, width, height, bpp) {
  const stride = width * bpp;
  const out = new Uint8Array((stride + 1) * height);
  const cand = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride));
  for (let y = 0; y < height; y++) {
    const row = y * stride, up = row - stride;
    let best = 0, bestScore = Infinity;
    for (let t = 0; t < 5; t++) {
      const c = cand[t];
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const raw = data[row + x];
        const a = x >= bpp ? data[row + x - bpp] : 0;
        const b = y > 0 ? data[up + x] : 0;
        const cc = x >= bpp && y > 0 ? data[up + x - bpp] : 0;
        let v;
        if (t === 0) v = raw;
        else if (t === 1) v = raw - a;
        else if (t === 2) v = raw - b;
        else if (t === 3) v = raw - ((a + b) >> 1);
        else { const p = a + b - cc, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - cc); v = raw - (pa <= pb && pa <= pc ? a : pb <= pc ? b : cc); }
        v &= 255;
        c[x] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) { bestScore = score; best = t; }
    }
    out[y * (stride + 1)] = best;
    out.set(cand[best], y * (stride + 1) + 1);
  }
  return out;
}

/** RGBA 图像 → PNG（不透明时写 RGB）。deflate: (Uint8Array) => Uint8Array | Promise<Uint8Array>（zlib 格式）。 */
export async function encodePng(img, deflate) {
  const { width, height, data } = img;
  let opaque = true;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { opaque = false; break; }
  const bpp = opaque ? 3 : 4;
  const packed = new Uint8Array(width * height * bpp);
  for (let i = 0, s = 0, d = 0; i < data.length; i += 4, s += bpp, d += 4) {
    packed[s] = data[d]; packed[s + 1] = data[d + 1]; packed[s + 2] = data[d + 2];
    if (!opaque) packed[s + 3] = data[d + 3];
  }
  const raw = filterScanlines(packed, width, height, bpp);
  const chunk = (name, body) => {
    const head = new Uint8Array(8);
    new DataView(head.buffer).setUint32(0, body.length);
    head.set([name.charCodeAt(0), name.charCodeAt(1), name.charCodeAt(2), name.charCodeAt(3)], 4);
    const out = new Uint8Array(12 + body.length);
    out.set(head); out.set(body, 8);
    // CRC 覆盖「类型 + 数据」，不含长度字段
    new DataView(out.buffer).setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width); iv.setUint32(4, height); ihdr[8] = 8; ihdr[9] = opaque ? 2 : 6;
  const body = new Uint8Array(await deflate(raw));
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", body), chunk("IEND", new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** files: [{ name: "layers/subject.png", bytes: Uint8Array }] → ZIP（存储方式）。 */
export function zipStore(files, date = new Date()) {
  const enc = new TextEncoder();
  const dosTime = ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;
  const locals = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.bytes), size = f.bytes.length;
    const lh = new Uint8Array(30 + name.length), lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true); lv.setUint16(12, dosDate, true); lv.setUint32(14, crc, true); lv.setUint32(18, size, true); lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true); lh.set(name, 30);
    const ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true); cv.setUint32(16, crc, true); cv.setUint32(20, size, true); cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true); ch.set(name, 46);
    locals.push(lh, f.bytes); central.push(ch);
    offset += lh.length + size;
  }
  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let o = 0;
  for (const p of [...locals, ...central, end]) { out.set(p, o); o += p.length; }
  return out;
}

/** 模型目录 → ZIP 字节：card.glb + layers/*.png + model.json。layerFiles 里有原始 PNG 字节时直接用（预装模型下载后与仓库里的文件逐字节一致）。 */
export async function modelArchive(model, deflate) {
  const files = [{ name: "card.glb", bytes: model.glb }];
  for (const name of LAYERS) files.push({ name: `layers/${name}.png`, bytes: (model.layerFiles && model.layerFiles[name]) || await encodePng(model.layers[name], deflate) });
  files.push({ name: "model.json", bytes: new TextEncoder().encode(JSON.stringify(model.modelJson, null, 2) + "\n") });
  return zipStore(files);
}
