/* gif.test.mjs — GIF 编码器（js/gif.js）纯 Node 校验：文件结构、LZW 往返、透明度、循环标记。
 * 运行: node test/gif.test.mjs
 */
import { GifWriter } from "../js/gif.js";
import { parseGif, lzwDecode } from "./giflib.mjs";

let fail = 0, total = 0;
const check = (name, cond, extra) => { total++; console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
function frame(w, h, fn) {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) { const [r, g, b, a] = fn(x, y); d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a; }
  return d;
}

// ---------- 1) 结构 ----------
{
  const w = new GifWriter({ width: 64, height: 48, delay: 1000 / 15 });
  const indices = [];
  for (let k = 0; k < 3; k++) { w.addFrame(frame(64, 48, (x, y) => [x * 4 + k * 20, y * 5, 128, 255])); indices.push(w.lastIndex); }
  const g = parseGif(w.finish());
  check("文件头 GIF89a、逻辑屏幕尺寸、结尾标记", g.sig === "GIF89a" && g.width === 64 && g.height === 48 && g.end);
  check("三帧、每帧全幅、循环标记（NETSCAPE2.0，0 = 无限）", g.frames.length === 3 && g.frames.every((f) => f.x === 0 && f.y === 0 && f.w === 64 && f.h === 48) && g.loop === 0);
  check("延时 67 ms → 7 百分秒；不透明帧没有透明标志", g.frames.every((f) => f.gce.delay === 7 && (f.gce.packed & 1) === 0), g.frames.map((f) => f.gce.delay).join());
  check("LZW 解码结果 = 编码时的调色板索引（逐像素）", g.frames.every((f, i) => same(lzwDecode(f.minCode, f.data), indices[i])));
}

// ---------- 2) 透明背景 ----------
{
  const w = new GifWriter({ width: 40, height: 30, delay: 80, transparent: true });
  w.addFrame(frame(40, 30, (x, y) => (x < 20 ? [255, 0, 0, 0] : [0, 0, 255, 255])));
  const idx = w.lastIndex;
  const g = parseGif(w.finish());
  const f = g.frames[0];
  let t = 0;
  for (let y = 0; y < 30; y++) for (let x = 0; x < 20; x++) if (idx[y * 40 + x] === 0) t++;
  check("透明：alpha < 128 的像素全部落在透明色位（索引 0），GCE 标了透明 + 处置方式 2", t === 600 && (f.gce.packed & 1) === 1 && ((f.gce.packed >> 2) & 7) === 2 && f.gce.transparentIndex === 0);
  check("透明：局部调色板里索引 0 是透明色位，不透明像素用索引 ≥ 1", f.lct.length >= 6 && idx[25 * 40 + 30] >= 1);
}

// ---------- 3) 压力：随机颜色（字典会被填满、码宽会涨到 12、反复清除） ----------
{
  let seed = 12345;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const W = 300, H = 200;
  const src = frame(W, H, () => [(rnd() * 256) | 0, (rnd() * 256) | 0, (rnd() * 256) | 0, 255]);
  const w = new GifWriter({ width: W, height: H, delay: 50, dither: false });
  w.addFrame(src);
  const idx = w.lastIndex;
  const g = parseGif(w.finish());
  const dec = lzwDecode(g.frames[0].minCode, g.frames[0].data);
  const pal = g.frames[0].lct;
  let err = 0;
  for (let i = 0; i < dec.length; i++) { const k = dec[i] * 3; err += Math.abs(pal[k] - src[i * 4]) + Math.abs(pal[k + 1] - src[i * 4 + 1]) + Math.abs(pal[k + 2] - src[i * 4 + 2]); }
  check("随机颜色帧（6 万像素）：LZW 往返逐像素一致（含码宽增长与清除码）", same(dec, idx), `解码 ${dec.length} 像素，调色板 ${pal.length / 3} 色，最小码宽 ${g.frames[0].minCode}，平均颜色误差 ${(err / (dec.length * 3)).toFixed(1)}`);
}

// ---------- 4) 颜色还原：渐变 + 噪点，256 色调色板的平均误差 ----------
{
  let seed = 777;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const W = 160, H = 120;
  const src = frame(W, H, (x, y) => [Math.round((x / W) * 255), Math.round((y / H) * 255), Math.round(rnd() * 60 + 90), 255]);
  const w = new GifWriter({ width: W, height: H, delay: 50 });
  w.addFrame(src);
  const g = parseGif(w.finish());
  const dec = lzwDecode(g.frames[0].minCode, g.frames[0].data), pal = g.frames[0].lct;
  let sum = 0;
  for (let i = 0; i < dec.length; i++) { const k = dec[i] * 3; sum += Math.abs(pal[k] - src[i * 4]) + Math.abs(pal[k + 1] - src[i * 4 + 1]) + Math.abs(pal[k + 2] - src[i * 4 + 2]); }
  const mean = sum / (dec.length * 3);
  check("渐变 + 噪点：256 色调色板的平均颜色误差 < 7/255", dec.length === W * H && pal.length / 3 <= 256 && mean < 7, `平均误差 ${mean.toFixed(2)}，调色板 ${pal.length / 3} 色`);
}

console.log(fail === 0 ? `ALL PASS（${total} 项）` : `${fail} FAIL / ${total}`);
process.exit(fail === 0 ? 0 : 1);
