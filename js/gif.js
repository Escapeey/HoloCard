/*
 * gif.js — 零依赖 GIF 编码（GIF89a）：中位切分调色板 + LZW。浏览器与 Node 共用。
 *
 *   const w = new GifWriter({ width, height, delay: 1000 / fps, transparent: false });
 *   w.addFrame(rgba);   // Uint8Array / Uint8ClampedArray，RGBA，自上而下；可以反复调用
 *   const bytes = w.finish();
 *
 * 每帧一张局部调色板（最多 256 色，透明模式留 1 个透明色位）；alpha < 128 的像素写成透明色（GIF 只有 1 位透明）。
 * 有序抖动（Bayer 4×4）用来减轻色带；不需要时传 dither: false。
 */

const CELLS = 1 << 18; // 调色板直方图：每通道 6 位
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const DICT = 1 << 20; // LZW 字典：key = (前缀码 << 8) | 字节

/**
 * 导出动作在循环进度 t（0..1）处的机位（弧度），首尾相接：
 *   sway  左右摆动 —— 环带扫过整张卡，双卡会换图；spin  自动旋转一整圈。
 */
export function gifPose(action, t) {
  const a = t * Math.PI * 2;
  return action === "spin" ? { yaw: a, pitch: 0.08 } : { yaw: 0.45 * Math.sin(a), pitch: 0.05 + 0.08 * Math.sin(a + 1.0) };
}

class ByteSink {
  constructor() { this.buf = new Uint8Array(1 << 16); this.len = 0; }
  _room(n) {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < this.len + n) cap *= 2;
    const t = new Uint8Array(cap);
    t.set(this.buf.subarray(0, this.len));
    this.buf = t;
  }
  u8(v) { this._room(1); this.buf[this.len++] = v & 255; }
  u16(v) { this._room(2); this.buf[this.len++] = v & 255; this.buf[this.len++] = (v >> 8) & 255; }
  bytes(a) { this._room(a.length); this.buf.set(a, this.len); this.len += a.length; }
  text(s) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)); }
  result() { return this.buf.slice(0, this.len); }
}

/** 中位切分：把直方图里的颜色切成最多 maxColors 盒，每盒取平均色。 */
function medianCut(hist, sr, sg, sb, maxColors) {
  const makeBox = (list) => {
    let count = 0, r = 0, g = 0, b = 0, rmin = 63, rmax = 0, gmin = 63, gmax = 0, bmin = 63, bmax = 0;
    for (const k of list) {
      count += hist[k]; r += sr[k]; g += sg[k]; b += sb[k];
      const R = k >> 12, G = (k >> 6) & 63, B = k & 63;
      if (R < rmin) rmin = R; if (R > rmax) rmax = R;
      if (G < gmin) gmin = G; if (G > gmax) gmax = G;
      if (B < bmin) bmin = B; if (B > bmax) bmax = B;
    }
    const rr = rmax - rmin, gr = gmax - gmin, br = bmax - bmin;
    return { list, count, r, g, b, range: Math.max(rr, gr, br), shift: rr >= gr && rr >= br ? 12 : gr >= br ? 6 : 0 };
  };
  const cells = [];
  for (let k = 0; k < hist.length; k++) if (hist[k]) cells.push(k);
  if (!cells.length) return [[0, 0, 0]];
  const boxes = [makeBox(cells)];
  while (boxes.length < maxColors) {
    let bi = -1, best = 0;
    for (let i = 0; i < boxes.length; i++) if (boxes[i].range > best && boxes[i].list.length > 1) { best = boxes[i].range; bi = i; }
    if (bi < 0) break; // 已经没有可再分的盒
    const bx = boxes[bi];
    const list = bx.list.slice().sort((a, b) => ((a >> bx.shift) & 63) - ((b >> bx.shift) & 63));
    let acc = 0, cut = list.length - 1;
    for (let i = 0; i < list.length - 1; i++) { acc += hist[list[i]]; if (acc * 2 >= bx.count) { cut = i + 1; break; } }
    boxes.splice(bi, 1, makeBox(list.slice(0, cut)), makeBox(list.slice(cut)));
  }
  return boxes.map((bx) => [Math.round(bx.r / bx.count), Math.round(bx.g / bx.count), Math.round(bx.b / bx.count)]);
}

export class GifWriter {
  /** delay: 每帧毫秒；transparent: 背景透明；loop: 循环次数（0 = 无限）；dither: 有序抖动 */
  constructor({ width, height, delay = 80, transparent = false, loop = 0, dither = true }) {
    this.width = width; this.height = height;
    this.delayCs = Math.max(2, Math.round(delay / 10)); // GIF 的延时单位是 1/100 秒，低于 2 会被很多查看器当成 10
    this.transparent = transparent; this.dither = dither;
    this.frames = 0;
    this.lastIndex = null; // 最近一帧的调色板索引（测试用）
    this._hist = new Uint32Array(CELLS);
    this._sr = new Uint32Array(CELLS); this._sg = new Uint32Array(CELLS); this._sb = new Uint32Array(CELLS);
    this._lut = new Uint8Array(CELLS);
    this._dict = new Int32Array(DICT);
    const o = (this._out = new ByteSink());
    o.text("GIF89a");
    o.u16(width); o.u16(height); o.u8(0x70); o.u8(0); o.u8(0); // 无全局调色板；每帧自带局部调色板
    o.u8(0x21); o.u8(0xff); o.u8(11); o.text("NETSCAPE2.0"); o.u8(3); o.u8(1); o.u16(loop); o.u8(0); // 循环
  }

  addFrame(rgba) {
    const { width, height, transparent, dither } = this;
    const n = width * height;
    if (rgba.length < n * 4) throw new Error("帧数据不够");
    const hist = this._hist, sr = this._sr, sg = this._sg, sb = this._sb, lut = this._lut;
    hist.fill(0); sr.fill(0); sg.fill(0); sb.fill(0); lut.fill(255);
    // 1) 直方图（6 位 / 通道），按原始颜色累加，供后面取平均色
    for (let y = 0, i = 0; y < height; y++) {
      const row = (y & 3) << 2;
      for (let x = 0; x < width; x++, i += 4) {
        if (transparent && rgba[i + 3] < 128) continue;
        let r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
        if (dither) { const d = BAYER4[row | (x & 3)] - 7.5; r += d; g += d; b += d; }
        const key = ((r < 0 ? 0 : r > 255 ? 255 : r) >> 2) << 12 | ((g < 0 ? 0 : g > 255 ? 255 : g) >> 2) << 6 | ((b < 0 ? 0 : b > 255 ? 255 : b) >> 2);
        hist[key]++; sr[key] += rgba[i]; sg[key] += rgba[i + 1]; sb[key] += rgba[i + 2];
      }
    }
    // 2) 调色板（透明模式留出索引 0）：中位切分 + 一步 k-means 精修
    const pal = medianCut(hist, sr, sg, sb, transparent ? 255 : 256);
    const offset = transparent ? 1 : 0;
    const acc = new Float64Array(pal.length * 4);
    for (let pass = 0; pass < 2; pass++) { // 每个颜色格归到最近的调色板项，再取加权平均（两遍）
      acc.fill(0);
      for (let k = 0; k < CELLS; k++) {
        const c = hist[k];
        if (!c) continue;
        const R = sr[k] / c, G = sg[k] / c, B = sb[k] / c;
        let best = 0, bd = Infinity;
        for (let j = 0; j < pal.length; j++) {
          const dr = pal[j][0] - R, dg = pal[j][1] - G, db = pal[j][2] - B, d = dr * dr + dg * dg + db * db;
          if (d < bd) { bd = d; best = j; }
        }
        acc[best * 4] += sr[k]; acc[best * 4 + 1] += sg[k]; acc[best * 4 + 2] += sb[k]; acc[best * 4 + 3] += c;
      }
      for (let j = 0; j < pal.length; j++) if (acc[j * 4 + 3] > 0) pal[j] = [Math.round(acc[j * 4] / acc[j * 4 + 3]), Math.round(acc[j * 4 + 1] / acc[j * 4 + 3]), Math.round(acc[j * 4 + 2] / acc[j * 4 + 3])];
    }
    let bits = 1;
    while ((1 << bits) < pal.length + offset) bits++;
    const tableSize = 1 << bits;
    // 3) 像素 → 索引（每个 6 位颜色格查一次最近色，结果缓存）
    const index = new Uint8Array(n);
    for (let y = 0, i = 0, p = 0; y < height; y++) {
      const row = (y & 3) << 2;
      for (let x = 0; x < width; x++, i += 4, p++) {
        if (transparent && rgba[i + 3] < 128) { index[p] = 0; continue; }
        let r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
        if (dither) { const d = BAYER4[row | (x & 3)] - 7.5; r += d; g += d; b += d; }
        const key = ((r < 0 ? 0 : r > 255 ? 255 : r) >> 2) << 12 | ((g < 0 ? 0 : g > 255 ? 255 : g) >> 2) << 6 | ((b < 0 ? 0 : b > 255 ? 255 : b) >> 2);
        let c = lut[key];
        if (c === 255) {
          const n = hist[key]; // 这个颜色格的平均色（与精修时同一把尺子）
          const R = sr[key] / n, G = sg[key] / n, B = sb[key] / n;
          let best = 0, bd = Infinity;
          for (let k = 0; k < pal.length; k++) {
            const dr = pal[k][0] - R, dg = pal[k][1] - G, db = pal[k][2] - B, d = dr * dr + dg * dg + db * db;
            if (d < bd) { bd = d; best = k; }
          }
          c = lut[key] = best + offset;
        }
        index[p] = c;
      }
    }
    this.lastIndex = index;
    // 4) 图形控制扩展 + 图像描述符 + 局部调色板 + LZW 数据
    const o = this._out;
    o.u8(0x21); o.u8(0xf9); o.u8(4);
    o.u8((transparent ? 2 << 2 | 1 : 0)); // 透明时：处置方式 2（恢复背景）+ 透明色标志
    o.u16(this.delayCs); o.u8(0); o.u8(0);
    o.u8(0x2c); o.u16(0); o.u16(0); o.u16(width); o.u16(height); o.u8(0x80 | (bits - 1));
    for (let k = 0; k < tableSize; k++) { const c = k >= offset && k - offset < pal.length ? pal[k - offset] : [0, 0, 0]; o.u8(c[0]); o.u8(c[1]); o.u8(c[2]); }
    this._lzw(index, Math.max(2, bits));
    this.frames++;
  }

  /** GIF 的 LZW：字典键 = (前缀码 << 8) | 字节，码宽随字典增长，满了发清除码。 */
  _lzw(index, minCodeSize) {
    const o = this._out, dict = this._dict;
    const clear = 1 << minCodeSize, eoi = clear + 1;
    let codeSize = minCodeSize + 1, next = eoi + 1;
    let bitBuf = 0, bitCount = 0;
    const data = [];
    const emit = (code) => {
      bitBuf |= code << bitCount; bitCount += codeSize;
      while (bitCount >= 8) { data.push(bitBuf & 255); bitBuf >>>= 8; bitCount -= 8; }
    };
    dict.fill(0);
    emit(clear);
    let prefix = index[0];
    for (let i = 1; i < index.length; i++) {
      const k = index[i], key = (prefix << 8) | k;
      const hit = dict[key];
      if (hit) { prefix = hit - 1; continue; }
      emit(prefix);
      if (next === 4096) { // 字典满了：发清除码，从头再来
        emit(clear);
        dict.fill(0);
        next = eoi + 1; codeSize = minCodeSize + 1;
      } else {
        if (next >= (1 << codeSize)) codeSize++;
        dict[key] = ++next;
      }
      prefix = k;
    }
    emit(prefix); emit(eoi);
    if (bitCount > 0) data.push(bitBuf & 255);
    o.u8(minCodeSize);
    for (let i = 0; i < data.length; i += 255) { const chunk = data.slice(i, i + 255); o.u8(chunk.length); o.bytes(chunk); }
    o.u8(0);
  }

  finish() {
    this._out.u8(0x3b);
    return this._out.result();
  }
}
