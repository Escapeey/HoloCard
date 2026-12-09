/* pngcrop.mjs — 零依赖 PNG 裁剪 / 最近邻放大（分析对照用）。
 * 用法: node tools/pngcrop.mjs <in.png> <out.png> <x> <y> <w> <h> [scale=1]
 * 仅支持 8 位 RGB / RGBA、非隔行。
 */
import fs from "node:fs";
import zlib from "node:zlib";

export function decodePNG(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
  let off = 8, width = 0, height = 0, depth = 0, type = 0, interlace = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const name = buf.toString("latin1", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (name === "IHDR") { width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (name === "IDAT") idat.push(data);
    else if (name === "IEND") break;
    off += 12 + len;
  }
  if (depth !== 8 || (type !== 2 && type !== 6) || interlace) throw new Error(`unsupported PNG (depth ${depth}, type ${type}, interlace ${interlace})`);
  const bpp = type === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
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
      px[dst + x] = v & 255;
    }
  }
  return { width, height, bpp, data: px };
}

export function encodePNG({ width, height, bpp, data }) {
  const stride = width * bpp;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (stride + 1)] = 0; data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride); }
  const chunk = (name, body) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
    const td = Buffer.concat([Buffer.from(name, "latin1"), body]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = bpp === 4 ? 6 : 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

export function crop(img, x0, y0, w, h, scale = 1) {
  x0 = Math.max(0, Math.min(img.width - 1, x0)); y0 = Math.max(0, Math.min(img.height - 1, y0));
  w = Math.min(w, img.width - x0); h = Math.min(h, img.height - y0);
  const out = Buffer.alloc(w * scale * h * scale * img.bpp);
  for (let y = 0; y < h * scale; y++) {
    for (let x = 0; x < w * scale; x++) {
      const s = ((y0 + Math.floor(y / scale)) * img.width + x0 + Math.floor(x / scale)) * img.bpp;
      const d = (y * w * scale + x) * img.bpp;
      for (let k = 0; k < img.bpp; k++) out[d + k] = img.data[s + k];
    }
  }
  return { width: w * scale, height: h * scale, bpp: img.bpp, data: out };
}

if (process.argv[1] && process.argv[1].endsWith("pngcrop.mjs")) {
  const [inp, outp, x, y, w, h, s] = process.argv.slice(2);
  const img = decodePNG(fs.readFileSync(inp));
  const c = crop(img, +x, +y, +w, +h, +(s || 1));
  fs.writeFileSync(outp, encodePNG(c));
  console.log(`${inp} ${img.width}x${img.height} -> ${outp} ${c.width}x${c.height}`);
}
