/*
 * render.js — WebGL2 镭射卡渲染器：材质（core.materialFrag）→ 眩光合成器 → 视图变换。
 *
 * 管线（与 Blender 一致）：
 *   场景（节点图 + 原理化 BSDF 近似，线性 HDR）
 *     → [每个眩光节点] 高光提取（半分辨率）→ Streaks / Simple Star / Bloom → 混合 input + glare·tint
 *     → 视图变换（Standard / AgX）→ sRGB → 画布
 * 2D 预览与 3D 视图共用本渲染器，区别只在传入的视点与投影矩阵。
 */
(function (root) {
  "use strict";
  const core = root.HoloCore;

  // 背景：dark = Blender 世界灰（线性 0.0509，经同一视图变换）；light ≈ #f2efe8；transparent = 透明
  const BACKGROUNDS = {
    dark: [core.WORLD, core.WORLD, core.WORLD, 1],
    light: [0.8879, 0.8632, 0.8069, 1],
    transparent: [0, 0, 0, 0],
  };
  const MAX_SIDE = 4096;

  // 全息卡片（pipeline/core.mjs 的产物）：按「表面角色」与「图层名」绑定，景深来自 2.5D 视差（按视角对每层做 UV 偏移）；
  // 特效（箔面 / 扫光 / 描金边 / 闪星）由 js/modelfx.js 编译成着色器，同样只按角色和图层名绑定
  const FX = root.HoloModelFx;
  const MODEL_LAYERS = ["background", "subject", "text", "lineart"];
  const MODEL_ROLES = ["front", "edge", "back", "gold"];

  // 带透明通道的图层（主体 / 文字）建 mipmap 前，把全透明像素的 RGB 填成可见像素的平均色：
  // 否则 mip 层会把边缘和「透明的黑色」平均在一起，缩小显示时轮廓出现黑边
  function bleedAlpha(img) {
    const d = img.data, out = new Uint8Array(d.length);
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    if (!n) return d;
    r /= n; g /= n; b /= n;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a === 0) { out[i] = r; out[i + 1] = g; out[i + 2] = b; } else { out[i] = d[i]; out[i + 1] = d[i + 1]; out[i + 2] = d[i + 2]; }
      out[i + 3] = a;
    }
    return out;
  }

  function numbered(src) {
    return src.split("\n").map((l, i) => String(i + 1).padStart(4) + ": " + l).join("\n");
  }

  class HoloRenderer {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      const gl = canvas.getContext("webgl2", {
        antialias: false, alpha: true, premultipliedAlpha: true,
        preserveDrawingBuffer: opts.preserve !== false, powerPreference: "high-performance",
      });
      if (!gl) throw new Error("当前浏览器不支持 WebGL2");
      this.gl = gl;
      if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) {
        throw new Error("当前显卡/浏览器不支持浮点渲染目标（EXT_color_buffer_float）");
      }
      this.aniso = gl.getExtension("EXT_texture_filter_anisotropic");
      this.effect = null;
      this.params = { emissionScale: 1, glareScale: 1, exposure: 0, background: "dark", fit: "stretch", maskMode: 0, baseScale: 1 };
      this.programs = { material: {}, star: {}, modelFx: {} };
      this.fx = { effect: "none", foil: 0, line: 1, sweep: 1, spark: 1, bloom: 1 }; // 全息卡片的特效参数（与模型分开：模型里没有「怎么闪」的信息）
      this.images = { a: null, b: null };
      this.textures = { a: null, b: null };
      this.uvFit = { a: [1, 1, 0, 0], b: [1, 1, 0, 0] };
      this.targets = null;
      this._unit = 0;

      // 全屏三角形（后处理）
      this.triVao = gl.createVertexArray();
      gl.bindVertexArray(this.triVao);
      const tri = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, tri);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      // 卡片四边形
      this.quadVao = gl.createVertexArray();
      this.quadBuf = gl.createBuffer();
      gl.bindVertexArray(this.quadVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      // AgX 查找表（Blender 5.2 AgX_Base_sRGB.cube，uint16 → RGBA16F 3D 纹理）
      this.agxTex = null;
      const A = root.HoloAgx;
      if (A) {
        const n = A.size, bin = atob(A.data), u16 = new Uint16Array(bin.length >> 1);
        for (let i = 0; i < u16.length; i++) u16[i] = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8);
        const data = new Float32Array(n * n * n * 4);
        for (let i = 0, j = 0; i < u16.length; i += 3, j += 4) { data[j] = u16[i] / 65535; data[j + 1] = u16[i + 1] / 65535; data[j + 2] = u16[i + 2] / 65535; data[j + 3] = 1; }
        this.agxTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_3D, this.agxTex);
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, n, n, n, 0, gl.RGBA, gl.FLOAT, data);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
      }
      this.blackTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.blackTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 1, 1, 0, gl.RGBA, gl.HALF_FLOAT, new Uint16Array(4));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }

    // ---------- 着色器程序 ----------
    _program(vsSrc, fsSrc) {
      const gl = this.gl;
      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          throw new Error("着色器编译失败：" + gl.getShaderInfoLog(s) + "\n" + numbered(src));
        }
        return s;
      };
      const handle = gl.createProgram();
      gl.attachShader(handle, compile(gl.VERTEX_SHADER, vsSrc));
      gl.attachShader(handle, compile(gl.FRAGMENT_SHADER, fsSrc));
      gl.bindAttribLocation(handle, 0, "aPos");
      gl.linkProgram(handle);
      if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new Error("着色器链接失败：" + gl.getProgramInfoLog(handle));
      const cache = new Map();
      const loc = (n) => {
        if (!cache.has(n)) cache.set(n, gl.getUniformLocation(handle, n));
        return cache.get(n);
      };
      return {
        handle, loc,
        f1: (n, x) => gl.uniform1f(loc(n), x),
        i1: (n, x) => gl.uniform1i(loc(n), x),
        v2: (n, x, y) => gl.uniform2f(loc(n), x, y),
        v3: (n, x, y, z) => gl.uniform3f(loc(n), x, y, z),
        v4: (n, x, y, z, w) => gl.uniform4f(loc(n), x, y, z, w),
        i2: (n, x, y) => gl.uniform2i(loc(n), x, y),
        m4: (n, m) => gl.uniformMatrix4fv(loc(n), false, m),
        fv: (n, a) => gl.uniform1fv(loc(n), a),
        tex3: (n, t) => { const u = loc(n); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_3D, t); gl.uniform1i(u, 7); },
        tex: (n, t) => {
          const u = loc(n);
          gl.activeTexture(gl.TEXTURE0 + this._unit);
          gl.bindTexture(gl.TEXTURE_2D, t);
          gl.uniform1i(u, this._unit++);
        },
      };
    }

    _post(name, frag) {
      return this.programs[name] || (this.programs[name] = this._program(core.POST_VERT, frag));
    }

    // ---------- 渲染目标 ----------
    // 每次调用都新建一张（同名同尺寸的也必须是不同纹理：后处理里「读一张、写另一张」，共用会形成反馈环，绘制被 GL 静默丢弃）
    _target(w, h, depth) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      let rb = null;
      if (depth) { // 模型有真实几何（卡体 + 两道环），需要深度缓冲
        rb = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
      }
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("浮点渲染目标创建失败");
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const t = { tex, fbo, rb, w, h };
      this.targetList.push(t);
      return t;
    }

    /** Bloom 链按尺寸复用（每帧整条链都会被下采样完整覆写）；同一帧内各级尺寸严格递减，不会撞键。 */
    _bloomTarget(w, h) {
      const key = w + "x" + h;
      if (!this.bloom.has(key)) this.bloom.set(key, this._target(w, h));
      return this.bloom.get(key);
    }

    _ensureTargets() {
      const W = this.canvas.width, H = this.canvas.height;
      if (this.targets && this.targets.w === W && this.targets.h === H) return;
      if (this.targets) this._disposeTargets();
      this.targets = { w: W, h: H };
      this.targetList = [];
      this.bloom = new Map();
      const hw = Math.ceil(W / 2), hh = Math.ceil(H / 2);
      this.scene = this._target(W, H, true);
      this.mix = this._target(W, H);
      this.half = [this._target(hw, hh), this._target(hw, hh)];
      this.star = this._target(hw, hh);
      this.streak = [this._target(hw, hh), this._target(hw, hh)];
      this.acc = this._target(hw, hh);
    }

    _disposeTargets() {
      const gl = this.gl;
      for (const t of this.targetList) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); if (t.rb) gl.deleteRenderbuffer(t.rb); }
      this.targets = null;
      this.targetList = null;
      this.bloom = null;
    }

    // ---------- 输入 ----------
    setEffect(key) {
      if (!core.EFFECTS[key]) throw new Error("未知效果：" + key);
      this.effect = key;
      if (!this.programs.material[key]) this.programs.material[key] = this._program(core.MATERIAL_VERT, core.materialFrag(key));
      const gl = this.gl;
      const q = core.EFFECTS[key].quadHalf;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-q[0], -q[1], q[0], -q[1], -q[0], q[1], q[0], q[1]]), gl.STATIC_DRAW);
      this._updateUvFit();
    }

    /** slot: "a" | "b"；source: HTMLImageElement / HTMLCanvasElement / ImageBitmap */
    setImage(slot, source) {
      const gl = this.gl;
      const tex = this.textures[slot] || (this.textures[slot] = gl.createTexture());
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (this.aniso) {
        const max = gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
        gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
      }
      this.images[slot] = { width: source.naturalWidth || source.width, height: source.naturalHeight || source.height };
      this._updateUvFit();
    }

    clearImage(slot) { this.images[slot] = null; this._updateUvFit(); }

    /** 图片适配卡面：uv' = uv * xy + zw（stretch 时恒等） */
    _updateUvFit() {
      if (!this.effect) return;
      const E = core.EFFECTS[this.effect];
      const cardAspect = E.faceHalf[0] / E.faceHalf[1];
      for (const s of ["a", "b"]) {
        const im = this.images[s] || this.images.a;
        // stretch = .blend 原样：整张图铺到卡面 UV（不保持比例）；cover = 居中裁切保持比例
        if (!im || this.params.fit !== "cover") { this.uvFit[s] = [1, 1, 0, 0]; continue; }
        const ia = im.width / im.height;
        if (ia > cardAspect) { const k = cardAspect / ia; this.uvFit[s] = [k, 1, (1 - k) / 2, 0]; }
        else { const k = ia / cardAspect; this.uvFit[s] = [1, k, 0, (1 - k) / 2]; }
      }
    }

    setParams(p) { const fit = this.params.fit; Object.assign(this.params, p); if (this.params.fit !== fit) this._updateUvFit(); }
    hasImages() { return !!this.images.a; }
    hasContent() { return !!this.model || (!!this.effect && !!this.textures.a); }
    /** 取景范围（半宽、半高，卡片单位）：模型取卡的几何尺寸，镭射卡取效果的卡面。 */
    get extent() {
      if (this.model) { const g = this.model.modelJson.geometry; return [g.width / 2, g.height / 2]; }
      return this.effect ? core.EFFECTS[this.effect].quadHalf : [1, 1.5];
    }

    // ---------- 全息卡片 ----------
    /**
     * model: { primitives: parseGlb(...).primitives, layers: { background, subject, text, lineart }（{ width, height, data }）, modelJson }
     * 几何来自 card.glb，材质按角色（front / edge / back / gold）绑定，图层按名字绑定；模型里没有「怎么闪」的信息。
     */
    setModel(model) {
      const gl = this.gl;
      this.clearModel();
      if (!model) return;
      const prims = model.primitives.map((p) => {
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        const pos = new Float32Array(p.position.length);
        for (let i = 0; i < pos.length; i += 3) { pos[i] = p.position[i] + p.translation[0]; pos[i + 1] = p.position[i + 1] + p.translation[1]; pos[i + 2] = p.position[i + 2] + p.translation[2]; }
        const attr = (loc, data, size) => {
          const b = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, b);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
          return b;
        };
        const bufs = [attr(0, pos, 3), attr(1, p.normal, 3), attr(2, p.uv, 2)];
        const ib = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, p.indices, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        return { vao, bufs, ib, count: p.indices.length, type: p.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, role: MODEL_ROLES.indexOf(p.role), name: p.node + "/" + p.role };
      });
      const textures = {};
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); // 图层第 0 行 = 图的顶边 = v 0
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      for (const name of MODEL_LAYERS) {
        const img = model.layers[name];
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        const data = name === "subject" || name === "text" ? bleedAlpha(img) : img.data;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, img.width, img.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
        gl.generateMipmap(gl.TEXTURE_2D); // 3D 旋转时图层被缩小，没有 mipmap 会闪烁
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (this.aniso) {
          const max = gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
          gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
        }
        textures[name] = tex;
      }
      this.model = { modelJson: model.modelJson, prims, textures, debug: 0 };
    }

    clearModel() {
      const m = this.model;
      if (!m) return;
      const gl = this.gl;
      for (const p of m.prims) { gl.deleteVertexArray(p.vao); for (const b of p.bufs) gl.deleteBuffer(b); gl.deleteBuffer(p.ib); }
      for (const t of Object.values(m.textures)) gl.deleteTexture(t);
      this.model = null;
    }

    /** 特效参数：{ effect: 预置 id, foil: 特效强度, line: 描金边, sweep: 扫光, spark: 闪点, bloom: 辉光 }。切特效 = 换一套着色器。 */
    setModelParams(p) { Object.assign(this.fx, p); }

    _modelPrograms(id) {
      const e = FX.get(id);
      return this.programs.modelFx[e.id] || (this.programs.modelFx[e.id] = {
        effect: e,
        front: this._program(FX.VERT, FX.frontFrag(e)),
        role: this._program(FX.VERT, FX.roleFrag(e)),
      });
    }

    resize(w, h) {
      w = Math.max(2, Math.min(MAX_SIDE, Math.round(w)));
      h = Math.max(2, Math.min(MAX_SIDE, Math.round(h)));
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    }

    // ---------- 绘制 ----------
    _draw(program, target, set) {
      const gl = this.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
      gl.viewport(0, 0, target ? target.w : this.canvas.width, target ? target.h : this.canvas.height);
      gl.useProgram(program.handle);
      this._unit = 0;
      set(program);
      gl.bindVertexArray(this.triVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    _scene(view) {
      const gl = this.gl;
      const E = core.EFFECTS[this.effect];
      const prog = this.programs.material[this.effect];
      // 真值模式：世界改黑（与 render_truth.py 一致），只留节点图颜色
      const bg = view.truth || view.probe ? [0, 0, 0, 1] : BACKGROUNDS[this.params.background] || BACKGROUNDS.dark;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
      gl.viewport(0, 0, this.scene.w, this.scene.h);
      gl.clearColor(bg[0], bg[1], bg[2], bg[3]);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(prog.handle);
      this._unit = 0;
      prog.m4("uViewProj", view.viewProj);
      prog.v3("uEye", view.eye[0], view.eye[1], view.eye[2]);
      prog.i1("uOrtho", view.ortho ? 1 : 0);
      const vd = view.viewDir || [0, 0, 1];
      prog.v3("uViewDir", vd[0], vd[1], vd[2]);
      prog.f1("uEmission", E.emission * this.params.emissionScale);
      prog.f1("uBase", E.base != null ? E.base * this.params.baseScale : 0);
      prog.v3("uWorld", core.WORLD, core.WORLD, core.WORLD);
      prog.f1("uPixel", view.pixel || 0.002);
      prog.i1("uTruth", view.truth ? 1 : view.probe || 0);
      // 真值/探针一律用 Blender 原版反射遮罩；正常渲染按大类：双卡 = 环带驱动（0），单卡 = 恒为图片 A（2）
      // 遮罩模式：显式指定（自动化）优先；真值/探针在双卡下用 Blender 原版反射遮罩（1）、单卡下恒为 A（2）；正常渲染按大类（双卡 0 / 单卡 2）
      prog.i1("uMaskMode", view.maskMode != null ? view.maskMode : (view.truth || view.probe ? (this.params.maskMode === 2 ? 2 : 1) : this.params.maskMode || 0));
      prog.tex("uTexA", this.textures.a);
      prog.tex("uTexB", this.textures.b || this.textures.a);
      prog.v4("uUvA", this.uvFit.a[0], this.uvFit.a[1], this.uvFit.a[2], this.uvFit.a[3]);
      prog.v4("uUvB", this.uvFit.b[0], this.uvFit.b[1], this.uvFit.b[2], this.uvFit.b[3]);
      gl.bindVertexArray(this.quadVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disable(gl.BLEND);
    }

    _sceneModel(view) {
      const gl = this.gl;
      const m = this.model;
      const fx = this.fx;
      const progs = this._modelPrograms(fx.effect);
      const bg = BACKGROUNDS[this.params.background] || BACKGROUNDS.dark;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
      gl.viewport(0, 0, this.scene.w, this.scene.h);
      gl.clearColor(bg[0], bg[1], bg[2], bg[3]);
      gl.clearDepth(1);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.disable(gl.BLEND);
      const P = m.modelJson.parallax, S = m.modelJson.safeArea;
      const vd = view.viewDir || [0, 0, 1];
      const debug = view.modelDebug || m.debug || 0;
      let current = null;
      const use = (prog) => {
        if (prog === current) return;
        current = prog;
        gl.useProgram(prog.handle);
        this._unit = 0;
        prog.m4("uViewProj", view.viewProj);
        prog.v3("uEye", view.eye[0], view.eye[1], view.eye[2]);
        prog.i1("uOrtho", view.ortho ? 1 : 0);
        prog.v3("uViewDir", vd[0], vd[1], vd[2]);
        prog.v3("uParallax", P.subjectScale, P.subjectDepth, P.backgroundDepth);
        prog.v3("uSafe", S.scale, S.offset[0], S.offset[1]);
        prog.f1("uTime", view.time || 0);
        prog.f1("uFoil", fx.foil);
        prog.f1("uLineGain", fx.line);
        prog.f1("uSweepGain", fx.sweep);
        prog.f1("uSparkGain", fx.spark);
        prog.i1("uDebug", debug);
        if (prog === progs.front) { // 图层按名字绑定
          prog.tex("tBackground", m.textures.background);
          prog.tex("tSubject", m.textures.subject);
          prog.tex("tText", m.textures.text);
          prog.tex("tLine", m.textures.lineart);
        }
      };
      for (const p of m.prims) { // 材质按角色绑定：正面一套着色器，侧边 / 背面 / 金线另一套
        const prog = p.role === 0 ? progs.front : progs.role;
        use(prog);
        prog.i1("uRole", p.role);
        gl.bindVertexArray(p.vao);
        gl.drawElements(gl.TRIANGLES, p.count, p.type, 0);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
    }

    _highlights(input, g, target) {
      this._draw(this._post("highlights", core.HIGHLIGHTS_FRAG), target, (p) => {
        p.tex("uInput", input.tex);
        p.v2("uOutSize", target.w, target.h);
        p.f1("uThreshold", g.threshold);
        p.f1("uSmoothness", g.smoothness);
      });
      return target;
    }

    _streaks(h, g) {
      const gl = this.gl;
      const prog = this._post("streak", core.STREAK_FRAG);
      const acc = this._post("accum", core.ACCUM_FRAG);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.acc.fbo);
      gl.viewport(0, 0, this.acc.w, this.acc.h);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const atten = 1 / (5 + 1 - g.iterations); // compute_streak_attenuation_factor（MAX_GLARE_ITERATIONS = 5）
      for (let s = 0; s < g.streaks; s++) {
        const ang = g.angle + (s / g.streaks) * Math.PI * 2;
        const dx = Math.cos(ang), dy = Math.sin(ang);
        let src = h;
        for (let it = 0; it < g.iterations; it++) {
          const itp = core.streakIteration(g, it);
          const dst = this.streak[it % 2];
          this._draw(prog, dst, (p) => {
            p.tex("uInput", src.tex);
            p.v2("uSize", dst.w, dst.h);
            p.v2("uVector", dx * itp.magnitude, dy * itp.magnitude);
            p.v3("uFade", itp.fade[0], itp.fade[1], itp.fade[2]);
            p.f1("uColorMod", itp.colorMod);
          });
          src = dst;
        }
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        this._draw(acc, this.acc, (p) => { p.tex("uInput", src.tex); p.f1("uAtten", atten); });
        gl.disable(gl.BLEND);
      }
      return { tex: this.acc.tex, chainLength: 1 };
    }

    _star(h, g) {
      const key = g.fade + "_" + g.iterations;
      const st = this._starCache[key] || (this._starCache[key] = core.simpleStarTaps(g.fade, g.iterations));
      const pk = st.k + (g.diagonal ? "d" : "a");
      const prog = this.programs.star[pk] || (this.programs.star[pk] = this._program(core.POST_VERT, core.starFrag(st.k, !!g.diagonal)));
      this._draw(prog, this.star, (p) => {
        p.tex("uInput", h.tex);
        p.i2("uSize", h.w, h.h);
        p.fv("uTaps", st.taps);
      });
      return { tex: this.star.tex, chainLength: 1 };
    }

    _bloom(h, g) {
      const gl = this.gl;
      let chainLength = Math.max(1, Math.floor(Math.log2(Math.max(1, Math.min(h.w, h.h) * g.size))));
      const chain = [h];
      let src = h;
      for (let i = 1; i < chainLength; i++) {
        const w = Math.max(1, src.w >> 1), hh = Math.max(1, src.h >> 1);
        if (w === src.w && hh === src.h) { chainLength = i; break; } // 已到 1×1：再分一级会与上一级同尺寸，链上不能出现同一张纹理两次
        const dst = this._bloomTarget(w, hh);
        const prog = this._post(i === 1 ? "bloomDownKaris" : "bloomDown", core.bloomDownFrag(i === 1));
        this._draw(prog, dst, (p) => {
          p.tex("uInput", src.tex);
          p.v2("uOutSize", dst.w, dst.h);
          p.v2("uInSize", src.w, src.h);
        });
        chain.push(dst);
        src = dst;
      }
      const up = this._post("bloomUp", core.BLOOM_UP_FRAG);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = chainLength - 2; i >= 0; i--) {
        this._draw(up, chain[i], (p) => { p.tex("uInput", chain[i + 1].tex); p.v2("uOutSize", chain[i].w, chain[i].h); });
      }
      gl.disable(gl.BLEND);
      return { tex: h.tex, chainLength };
    }

    _combine(input, glareTex, tint, target, final, view) {
      const E = this.effect ? core.EFFECTS[this.effect] : null; // 模型没有效果：固定走 Standard 视图变换
      const truth = !!view.truth;
      this._draw(this._post("mix", core.mixFrag(root.HoloAgx)), target, (p) => {
        p.tex("uInput", input.tex);
        p.tex("uGlare", glareTex);
        p.tex3("uAgxLut", this.agxTex);
        p.v3("uTint", tint[0], tint[1], tint[2]);
        p.v2("uInSize", input.w, input.h);
        p.i1("uFinal", final ? 1 : 0);
        // 视图变换跟着「当前画的是谁」走：镭射卡按效果的设置（Standard / AgX）；全息卡片固定 Standard，
        // 不受双卡 / 单卡里选的是哪个镭射效果影响
        p.i1("uView", !this.model && !truth && !view.probe && E && E.viewTransform === "agx" ? 1 : 0);
        p.f1("uExposure", truth ? 0 : this.params.exposure);
      });
    }

    /**
     * view: { eye: [x,y,z]（卡片空间）, viewProj: Float32Array(16)（列主序）, pixel: 每像素卡片单位, truth?: bool }
     */
    render(view) {
      if (!this.hasContent()) return false;
      const gl = this.gl;
      this._ensureTargets();
      if (this.model) { // 全息卡片：特效的辉光走合成器 Bloom；无特效或调试输出时场景直接进视图变换
        this._sceneModel(view);
        const b = this._modelPrograms(this.fx.effect).effect.bloom;
        if (b && b.strength > 0 && this.fx.bloom > 0 && this.fx.foil > 0 && !(view.modelDebug || this.model.debug)) {
          const g = { type: "BLOOM", threshold: b.threshold, smoothness: 0.1, strength: b.strength, size: b.radius };
          const glare = this._bloom(this._highlights(this.scene, g, this.half[0]), g);
          const t = core.glareTint(g, this.fx.bloom, glare.chainLength);
          this._combine(this.scene, glare.tex, [t, t, t], null, true, view);
        } else {
          this._combine(this.scene, this.blackTex, [0, 0, 0], null, true, view);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return true;
      }
      const E = core.EFFECTS[this.effect];
      this._scene(view);
      let input = this.scene;
      const useGlare = !view.truth && !view.probe && this.params.glareScale > 0; // 真值/探针模式只要节点图原值，不叠加合成器
      for (let i = 0; i < E.glare.length && useGlare; i++) {
        const g = E.glare[i];
        const h = this._highlights(input, g, this.half[i % 2]);
        const glare = g.type === "STREAKS" ? this._streaks(h, g) : g.type === "SIMPLE_STAR" ? this._star(h, g) : this._bloom(h, g);
        const t = core.glareTint(g, this.params.glareScale, glare.chainLength);
        const tint = [t, t, t];
        if (i === E.glare.length - 1) this._combine(input, glare.tex, tint, null, true, view);
        else { this._combine(input, glare.tex, tint, this.mix, false, view); input = this.mix; }
      }
      if (!useGlare) this._combine(input, this.blackTex, [0, 0, 0], null, true, view);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return true;
    }

    /** 读取当前画布像素（RGBA8，自下而上）。 */
    readPixels() {
      const gl = this.gl;
      const buf = new Uint8Array(this.canvas.width * this.canvas.height * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, this.canvas.width, this.canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return buf;
    }

    dispose() {
      const gl = this.gl;
      this.clearModel();
      if (this.targets) this._disposeTargets();
      const kill = (p) => { if (!p) return; if (p.handle) gl.deleteProgram(p.handle); else for (const q of Object.values(p)) kill(q); };
      for (const p of Object.values(this.programs)) kill(p);
      for (const t of Object.values(this.textures)) if (t) gl.deleteTexture(t);
      gl.deleteTexture(this.blackTex);
      if (this.agxTex) gl.deleteTexture(this.agxTex);
      gl.deleteVertexArray(this.triVao);
      gl.deleteVertexArray(this.quadVao);
    }
  }

  HoloRenderer.prototype._starCache = {};

  /** 2D 预览的正交取景：卡片居中、四周留白（margin）；scale>0 时固定「像素/卡片单位」。 */
  function orthoView(w, h, quadHalf, margin = 1.18, scale = 0) {
    const s = scale > 0 ? scale : Math.min(w / (2 * quadHalf[0] * margin), h / (2 * quadHalf[1] * margin));
    return {
      // z 取反：卡空间 +z 朝观众，NDC 里越近 z 越小 —— 否则两道环（z=0.025/0.026）会被判成比正面（z=0）更远而通不过深度测试
      viewProj: new Float32Array([(2 * s) / w, 0, 0, 0, 0, (2 * s) / h, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]),
      pixel: 1 / s,
      scale: s,
    };
  }

  /** 视点：绕卡片中心的球坐标（yaw 绕 Y、pitch 绕 X，弧度），dist 为到卡片中心的距离。 */
  function eyeFromAngles(yaw, pitch, dist) {
    const cp = Math.cos(pitch);
    return [dist * Math.sin(yaw) * cp, dist * Math.sin(pitch), dist * Math.cos(yaw) * cp];
  }

  root.HoloRender = { HoloRenderer, BACKGROUNDS, MAX_SIDE, orthoView, eyeFromAngles };
})(typeof self !== "undefined" ? self : this);
