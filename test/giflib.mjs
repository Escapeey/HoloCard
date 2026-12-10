/* giflib.mjs — 测试用的 GIF 解析：文件结构（头、逻辑屏幕、循环标记、每帧的 GCE / 图像描述符 / 局部调色板 / LZW 数据）与 LZW 解码。
 * 只看字节，不依赖浏览器；产品代码在 js/gif.js。
 */

export function parseGif(bytes) {
  const sig = String.fromCharCode(...bytes.subarray(0, 6));
  const width = bytes[6] | (bytes[7] << 8), height = bytes[8] | (bytes[9] << 8);
  let p = 13, loop = null, gce = null;
  const frames = [];
  const skipSub = () => { while (bytes[p]) p += bytes[p] + 1; p++; };
  while (p < bytes.length) {
    const b = bytes[p];
    if (b === 0x3b) { p++; break; }
    if (b === 0x21) {
      const label = bytes[p + 1];
      p += 2;
      if (label === 0xf9) { gce = { packed: bytes[p + 1], delay: bytes[p + 2] | (bytes[p + 3] << 8), transparentIndex: bytes[p + 4] }; p += 6; }
      else if (label === 0xff) {
        const id = String.fromCharCode(...bytes.subarray(p + 1, p + 12)); // p 指向块长度（11），后面是 11 字节标识
        p += 12;
        if (id === "NETSCAPE2.0") loop = bytes[p + 2] | (bytes[p + 3] << 8);
        skipSub();
      } else skipSub();
      continue;
    }
    if (b === 0x2c) {
      const x = bytes[p + 1] | (bytes[p + 2] << 8), y = bytes[p + 3] | (bytes[p + 4] << 8), w = bytes[p + 5] | (bytes[p + 6] << 8), h = bytes[p + 7] | (bytes[p + 8] << 8), packed = bytes[p + 9];
      p += 10;
      const lctSize = packed & 0x80 ? 1 << ((packed & 7) + 1) : 0;
      const lct = bytes.subarray(p, p + lctSize * 3);
      p += lctSize * 3;
      const minCode = bytes[p++];
      const chunks = [];
      let size = 0;
      while (bytes[p]) { const len = bytes[p++]; chunks.push(bytes.subarray(p, p + len)); size += len; p += len; }
      p++;
      const data = new Uint8Array(size);
      let o = 0;
      for (const c of chunks) { data.set(c, o); o += c.length; }
      frames.push({ x, y, w, h, lct, minCode, data, gce });
      continue;
    }
    throw new Error(`意外的块 0x${b.toString(16)} @ ${p}`);
  }
  return { sig, width, height, frames, loop, end: p === bytes.length };
}

/** GIF 的 LZW 解码：插入新词条后，若 next 恰好等于 2^码宽 则码宽加一（与 js/gif.js 的编码器配对）。 */
export function lzwDecode(minCodeSize, bytes) {
  const clear = 1 << minCodeSize, eoi = clear + 1;
  let dict = [], next = 0, codeSize = 0;
  const reset = () => { dict = []; for (let i = 0; i < clear; i++) dict[i] = [i]; dict[clear] = []; dict[eoi] = []; next = eoi + 1; codeSize = minCodeSize + 1; };
  reset();
  let bit = 0;
  const read = () => { let v = 0; for (let i = 0; i < codeSize; i++) { v |= ((bytes[bit >> 3] >> (bit & 7)) & 1) << i; bit++; } return v; };
  const out = [];
  let prev = null;
  for (;;) {
    const code = read();
    if (code === clear) { reset(); prev = null; continue; }
    if (code === eoi) break;
    const entry = code < next ? dict[code] : code === next && prev ? prev.concat(prev[0]) : null;
    if (!entry) throw new Error(`坏码 ${code}（next=${next}）`);
    for (const v of entry) out.push(v);
    if (prev && next < 4096) {
      dict[next++] = prev.concat(entry[0]);
      if (next >= (1 << codeSize) && codeSize < 12) codeSize++;
    }
    prev = entry;
  }
  return out;
}
