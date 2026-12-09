/* png.mjs — 零依赖 PNG 读写（流水线用，Node）：解码为 { width, height, data: Uint8ClampedArray(RGBA) }。
 * 解码支持颜色类型 0 / 2 / 3 / 4 / 6、位深 1/2/4/8/16、tRNS；不支持隔行（Adam7）。
 * 编码在 core.mjs（encodePng），这里只补上 Node 的 deflate。
 */
import zlib from "node:zlib";
import { encodePng } from "./core.mjs";

export const nodeDeflate = (bytes) => new Uint8Array(zlib.deflateSync(bytes, { level: 9 }));
export const encodePNG = (img) => encodePng(img, nodeDeflate);

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export function decodePNG(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error("不是 PNG 文件");
  let off = 8, ihdr = null, plte = null, trns = null;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const name = buf.toString("latin1", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (name === "IHDR") ihdr = data;
    else if (name === "PLTE") plte = data;
    else if (name === "tRNS") trns = data;
    else if (name === "IDAT") idat.push(data);
    else if (name === "IEND") break;
    off += 12 + len;
  }
  if (!ihdr) throw new Error("PNG 缺少 IHDR");
  const width = ihdr.readUInt32BE(0), height = ihdr.readUInt32BE(4), depth = ihdr[8], type = ihdr[9], interlace = ihdr[12];
  const channels = CHANNELS[type];
  if (!channels) throw new Error(`不支持的 PNG 颜色类型 ${type}`);
  if (![1, 2, 4, 8, 16].includes(depth) || (type !== 0 && type !== 3 && depth < 8)) throw new Error(`不支持的 PNG 位深 ${depth}`);
  if (interlace) throw new Error("不支持隔行 PNG");
  if (type === 3 && !plte) throw new Error("调色板 PNG 缺少 PLTE");
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = Math.max(1, (depth * channels) >> 3);
  const stride = Math.ceil((width * depth * channels) / 8);
  if (raw.length < (stride + 1) * height) throw new Error("PNG 数据不完整");
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[dst + x - bpp] : 0;
      const b = y > 0 ? px[dst + x - stride] : 0;
      const c = x >= bpp && y > 0 ? px[dst + x - stride - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      else if (f !== 0) throw new Error(`PNG 滤波类型 ${f} 无效`);
      px[dst + x] = v & 255;
    }
  }
  const max = (1 << depth) - 1;
  const sample = (row, i) => {
    if (depth === 8) return px[row + i];
    if (depth === 16) return px[row + i * 2];
    return (((px[row + ((i * depth) >> 3)] >> (8 - depth - ((i * depth) & 7))) & max) * 255) / max;
  };
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (type === 0) {
        const g = sample(row, x);
        out[o] = out[o + 1] = out[o + 2] = g;
        out[o + 3] = trns && trns.readUInt16BE(0) === g ? 0 : 255;
      } else if (type === 2) {
        const r = sample(row, x * 3), g = sample(row, x * 3 + 1), b = sample(row, x * 3 + 2);
        out[o] = r; out[o + 1] = g; out[o + 2] = b;
        out[o + 3] = trns && trns.readUInt16BE(0) === r && trns.readUInt16BE(2) === g && trns.readUInt16BE(4) === b ? 0 : 255;
      } else if (type === 3) {
        const i = depth === 8 ? px[row + x] : (px[row + ((x * depth) >> 3)] >> (8 - depth - ((x * depth) & 7))) & max;
        out[o] = plte[i * 3]; out[o + 1] = plte[i * 3 + 1]; out[o + 2] = plte[i * 3 + 2];
        out[o + 3] = trns && i < trns.length ? trns[i] : 255;
      } else if (type === 4) {
        const g = sample(row, x * 2);
        out[o] = out[o + 1] = out[o + 2] = g;
        out[o + 3] = sample(row, x * 2 + 1);
      } else {
        out[o] = sample(row, x * 4); out[o + 1] = sample(row, x * 4 + 1); out[o + 2] = sample(row, x * 4 + 2); out[o + 3] = sample(row, x * 4 + 3);
      }
    }
  }
  return { width, height, data: out };
}
