/* sample.mjs — 示例图层（纯合成的几何图形，不含任何第三方美术）：
 *   背景：渐变 + 斜纹（不透明）；主体：切面晶体（真 alpha，自带留白）；文字：黑底亮字。
 * 线描图不在这里画 —— 清单里写 { "from": "subject", "mode": "edges" }，由流水线从主体推导。
 */
import { makeImage } from "./core.mjs";

export const SAMPLE_SIZE = [624, 936];

const FONT = {
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
};

function fillPoly(img, pts, rgba) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(img.width - 1, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(img.height - 1, Math.ceil(Math.max(...ys)));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) { const o = (y * img.width + x) * 4; img.data[o] = rgba[0]; img.data[o + 1] = rgba[1]; img.data[o + 2] = rgba[2]; img.data[o + 3] = rgba[3]; }
    }
  }
}
function fillCircle(img, cx, cy, r, rgba) {
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(img.height - 1, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(img.width - 1, Math.ceil(cx + r)); x++) {
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) { const o = (y * img.width + x) * 4; img.data[o] = rgba[0]; img.data[o + 1] = rgba[1]; img.data[o + 2] = rgba[2]; img.data[o + 3] = rgba[3]; }
    }
  }
}
function downsample2(img) {
  const out = makeImage(img.width >> 1, img.height >> 1);
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let k = 0; k < 4; k++) {
      const s = ((y * 2 + (k >> 1)) * img.width + x * 2 + (k & 1)) * 4, al = img.data[s + 3];
      r += img.data[s] * al; g += img.data[s + 1] * al; b += img.data[s + 2] * al; a += al;
    }
    const o = (y * out.width + x) * 4;
    if (a > 0) { out.data[o] = r / a; out.data[o + 1] = g / a; out.data[o + 2] = b / a; }
    out.data[o + 3] = a / 4;
  }
  return out;
}
function drawText(img, str, x, y, cell, rgb) {
  for (const ch of str) {
    const g = FONT[ch];
    if (g) for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === "#") fillPoly(img, [[x + c * cell, y + r * cell], [x + (c + 1) * cell, y + r * cell], [x + (c + 1) * cell, y + (r + 1) * cell], [x + c * cell, y + (r + 1) * cell]], [...rgb, 255]);
    x += 6 * cell;
  }
}

/** 返回 { background, subject, text } 三张图（线描图由流水线从主体推导）。 */
export function sampleLayers(size = SAMPLE_SIZE) {
  const [W, H] = size;
  const cx = W * 0.5, cy = H * 0.47;
  // 背景：竖向渐变 + 中心辉光 + 斜纹 + 星点（星点位置固定，由线性同余序列生成）
  const background = makeImage(W, H, [0, 0, 0, 255]);
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - cx, y - cy) / (W * 0.6);
      const glow = Math.max(0, 1 - d) ** 2;
      const stripe = (x + y) % 64 < 12 ? 1 : 0;
      const o = (y * W + x) * 4;
      background.data[o] = 27 + (90 - 27) * t + 70 * glow + 14 * stripe;
      background.data[o + 1] = 31 + (42 - 31) * t + 40 * glow + 10 * stripe;
      background.data[o + 2] = 74 + (110 - 74) * t + 90 * glow + 20 * stripe;
    }
  }
  let seed = 20261209;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const stars = [];
  for (let i = 0; i < 520; i++) stars.push([rnd() * W, rnd() * H, 0.7 + rnd() * rnd() * 2.6, 0.55 + rnd() * 0.45, rnd()]);
  for (const [sx, sy, r, k, tint] of stars) {
    const R = Math.ceil(r + 1);
    for (let y = Math.max(0, Math.floor(sy - R)); y <= Math.min(H - 1, Math.ceil(sy + R)); y++) {
      for (let x = Math.max(0, Math.floor(sx - R)); x <= Math.min(W - 1, Math.ceil(sx + R)); x++) {
        const a = Math.max(0, Math.min(1, (r + 0.5 - Math.hypot(x + 0.5 - sx, y + 0.5 - sy)) / 1.2)) * k; // 软边圆点
        const o = (y * W + x) * 4;
        background.data[o] += (255 - 30 * tint - background.data[o]) * a;
        background.data[o + 1] += (250 - 10 * tint - background.data[o + 1]) * a;
        background.data[o + 2] += (235 + 20 * tint - background.data[o + 2]) * a;
      }
    }
  }
  // 主体：切面晶体（2× 超采样后缩小，边缘抗锯齿；四周留白）
  const S = 2, big = makeImage(W * S, H * S);
  const ring = (scale, palette) => {
    const v = [];
    for (let k = 0; k < 6; k++) { const a = ((90 + k * 60) * Math.PI) / 180; v.push([cx * S + Math.cos(a) * W * S * 0.33 * scale, cy * S + Math.sin(a) * H * S * 0.21 * scale]); }
    for (let k = 0; k < 6; k++) fillPoly(big, [[cx * S, cy * S], v[k], v[(k + 1) % 6]], [...palette[k % palette.length], 255]);
  };
  ring(1, [[255, 143, 177], [255, 179, 143], [255, 216, 143], [159, 224, 200], [143, 199, 255], [199, 155, 255]]);
  ring(0.58, [[255, 214, 228], [255, 228, 205], [255, 243, 205], [214, 245, 232], [210, 232, 255], [230, 214, 255]]);
  fillCircle(big, cx * S, cy * S, W * S * 0.07, [255, 252, 245, 255]);
  fillCircle(big, cx * S - W * S * 0.02, cy * S - W * S * 0.02, W * S * 0.022, [255, 255, 255, 255]);
  const subject = downsample2(big);
  // 文字：黑底亮字
  const text = makeImage(W, H, [0, 0, 0, 255]);
  drawText(text, "HOLO", Math.round((W - 4 * 5 * 14 - 3 * 14) / 2), Math.round(H * 0.085), 14, [255, 233, 168]);
  fillPoly(text, [[W * 0.24, H * 0.205], [W * 0.76, H * 0.205], [W * 0.76, H * 0.205 + 4], [W * 0.24, H * 0.205 + 4]], [255, 233, 168, 255]);
  drawText(text, "CARD", Math.round((W - 4 * 5 * 8 - 3 * 8) / 2), Math.round(H * (1 - 0.085) - 56), 8, [255, 233, 168, 255]);
  return { background, subject, text };
}

export const SAMPLE_MANIFEST = {
  id: "model-sample",
  title: "示例全息卡",
  source: {
    background: "背景.png",
    subject: "主体.png",
    text: { file: "文字.png", convert: "luminanceAlpha" },
    lineart: { from: "subject", mode: "edges" },
  },
};
