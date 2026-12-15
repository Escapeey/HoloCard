/* app.js — 页面交互：双来源图片（内置素材 / 用户上传）、镭射效果、发光/辉光/曝光、2D 预览 / 3D 自由视角、PNG 导出；
 * 全息卡片：预装模型 / 四张图 → 模型（card.glb + layers/*.png + model.json），叠加特效（箔面 / 扫光 / 描金边 / 闪星），可调视差与特效参数。 */
import { CardViewer, blendCamera, viewFromCamera, poseView } from "./view3d.js";
import { buildModel, parseGlb, modelArchive, DEFAULTS } from "../pipeline/core.mjs";
import { GifWriter, gifPose } from "./gif.js";

(function () {
  "use strict";
  const core = window.HoloCore;
  const MODEL_FX = window.HoloModelFx;
  const { HoloRenderer, orthoView, eyeFromAngles } = window.HoloRender;
  const VERSION = "v0.10.2";
  const THEME_KEY = "holocard-theme";

  // 内置素材（assets/presets/）。点击缩略图 = 载入图片 A，图片 B 取下一张（Claude → DeepSeek，与两个 .blend 的默认配对一致）
  const PRESETS = [
    { id: "Claude", name: "Claude", file: "claude.png" },
    { id: "DeepSeek", name: "DeepSeek", file: "DeepSeek.png" },
    { id: "Gemini", name: "Gemini", file: "Gemini.png" },
    { id: "GPT", name: "GPT", file: "GPT.png" },
    { id: "Grok", name: "Grok", file: "Grok.png" },
    { id: "Kimi", name: "Kimi", file: "Kimi.png" },
    { id: "Qwen", name: "千问", file: "千问.png" },
    { id: "Hakimi", name: "哈基米", file: "哈基米.png", thumbPos: "50% 65%" },
  ];
  // 「默认」按钮的纯黑底图（tools/make-blank.mjs 生成）：图片对画面贡献为零，只看特效本身；双卡里两边都用它。
  // 不放进 PRESETS：它不出现在素材缩略图和槽位的「内置素材…」下拉里，只由「图片来源」旁边的按钮触发（URL 参数 ?preset=Blank 仍然有效）。
  const BLANK = { id: "Blank", name: "默认", file: "blank.png" };
  const ASSET = "assets/presets/";
  const MAX_SAMPLE_SIDE = 4096; // 贴图分辨率上限（性能护栏）
  const EYE_DIST = 6; // 2D 预览虚拟视点到卡片中心的距离（卡片半宽 = 1）
  const MODEL_EYE_DIST = 14; // 全息卡片（卡高 9.45）2D 预览的虚拟视点距离
  const MAX_DPR = 2;
  const EXPORT = { w: 1620, h: 2880 }; // 下载 PNG 的画幅
  const LAYER_LABEL = { background: "背景", subject: "主体", text: "文字", lineart: "线描图" };
  const MODEL_DIR = "assets/models/";
  const MODEL_GAINS = { line: 1.8, sweep: 1.2, spark: 1, bloom: 1 }; // 特效各滑杆的默认值（描金边 / 扫光按用户要求调高）
  // 2D 预览的默认视角：正视 —— 镭射环带在卡面中间。自动摆动在正视附近小幅摆动（锁定，不能手动控制）；
  // 「固定视角」下可以按住左键拖动，松手后停在最后的位置。
  const VIEW_HOME = { yaw: 0, pitch: 0 };
  const VIEW_SWAY = { yaw: 0.25, pitch: 0.1 };

  const $ = (id) => document.getElementById(id);
  const state = {
    a: null, b: null, aLabel: "", bLabel: "",
    mode: "dual", // 大类：dual 双卡切换（A/B 两张图随视角换图）| single 单卡镭射（一张图 + 镭射效果）| model 全息卡片（预装模型 / 四张图 → 分层景深卡模型 + 特效）
    model: {
      inputs: { background: null, subject: null, text: null, lineart: null }, built: null, error: null, source: null, sourceId: null,
      // 特效与视差参数（与模型分开：模型里没有「怎么闪」的信息）
      params: {
        effect: "classic-holo", foil: 0.65, ...MODEL_GAINS,
        parallax: { ...DEFAULTS.parallax }, safeArea: { scale: DEFAULTS.safeArea.scale, offset: [...DEFAULTS.safeArea.offset] },
      },
    },
    effect: "twin", background: "dark", sway: "auto", fit: "stretch",
    emission: core.EFFECTS.twin.emission, base: core.EFFECTS.glass.base, glare: 1, exposure: 0,
    activePreset: null,
    viewMode: "2d",
    yaw: VIEW_HOME.yaw, pitch: VIEW_HOME.pitch, tYaw: 0, tPitch: 0, dragging: false, t0: 0,
    fixed: null, // 自动化钩子：{ yaw, pitch, dist, scale, w, h, truth }
  };
  let renderer2d = null;
  let viewer = null;
  let raf = 0;
  let autoView3d = false;
  let glError = null;

  // ---------- 主题（奶油乳胶浅色 / 暖可可深色，对齐 PerlerBeads / HoloSticker） ----------
  function applyTheme(dark) {
    document.documentElement.classList.toggle("dark", !!dark);
    try { localStorage.setItem(THEME_KEY, dark ? "dark" : "light"); } catch (e) { /* 隐私模式忽略 */ }
    const btn = $("themeToggle");
    if (btn) btn.setAttribute("aria-pressed", String(!!dark));
  }
  function initTheme() {
    let stored = null;
    try { stored = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
    const dark = stored
      ? stored === "dark"
      : !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    applyTheme(dark);
    const btn = $("themeToggle");
    if (btn) btn.addEventListener("click", () => applyTheme(!document.documentElement.classList.contains("dark")));
    // "D" 快捷键：忽略修饰键/重复，且焦点在表单控件上时不拦截
    document.addEventListener("keydown", (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const t = e.target;
      if (t && t.closest && t.closest("input, textarea, select, button, [role=menu], [role=listbox], [contenteditable]")) return;
      if (e.key && e.key.toLowerCase() === "d") {
        e.preventDefault();
        applyTheme(!document.documentElement.classList.contains("dark"));
      }
    });
  }

  // 滑杆 primary 填充百分比（写入 --fill，供 CSS 轨道渐变）
  function paintRange(el) {
    if (!el) return;
    const min = +el.min || 0, max = +el.max || 100, val = +el.value;
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty("--fill", pct.toFixed(2) + "%");
  }

  // ---------- 图片加载 ----------
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth, h = img.naturalHeight;
        const k = Math.min(1, MAX_SAMPLE_SIDE / Math.max(w, h));
        if (k >= 1) { resolve(img); return; }
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        resolve(c);
      };
      img.onerror = () => reject(new Error("图片加载失败: " + src));
      img.src = src;
    });
  }

  function setSlot(kind, img, label, url, presetId) {
    state[kind] = img;
    state[kind + "Label"] = label;
    const prev = $(kind + "Preview");
    const nameEl = $(kind + "Name");
    const sel = $(kind + "Preset");
    if (img) {
      prev.src = url; prev.hidden = false;
      nameEl.textContent = label;
      if (renderer2d) renderer2d.setImage(kind, img);
      if (viewer) viewer.setImage(kind, img);
    } else {
      prev.hidden = true; prev.removeAttribute("src");
      nameEl.textContent = kind === "b" ? "（未设置 = 同图片 A）" : "（未设置）";
      if (renderer2d) renderer2d.clearImage(kind);
      if (viewer) viewer.clearImage(kind);
    }
    sel.value = presetId || "";
    updatePresetTags();
  }

  function updatePresetTags() {
    document.querySelectorAll("#presetGrid .preset").forEach((el) => { // 只管镭射大类的内置素材；全息卡片的预装模型在 #modelPresets
      const id = el.dataset.id;
      el.classList.toggle("active", state.a && state.a.presetId === id);
      el.querySelector('[data-slot="a"]').hidden = !(state.a && state.a.presetId === id);
      el.querySelector('[data-slot="b"]').hidden = !(state.mode === "dual" && state.b && state.b.presetId === id);
    });
    $("blankBtn").classList.toggle("active", !!(state.a && state.a.presetId === BLANK.id)); // 图片 A 是默认底图时，「默认」按钮高亮
  }

  // ---------- 渲染 ----------
  function params() {
    const E = core.EFFECTS[state.effect];
    return {
      emissionScale: state.emission / E.emission,
      glareScale: state.glare,
      exposure: state.exposure,
      background: state.background,
      fit: state.fit,
      maskMode: state.mode === "single" ? 2 : 0, // 0 环带驱动换图 / 2 单卡恒为图片 A
      baseScale: E.base != null ? state.base / E.base : 1, // 底图亮度（只有玻璃碎片有）
    };
  }

  function view2d() {
    const f = state.fixed;
    const isModel = state.mode === "model" && !!renderer2d.model;
    const w = renderer2d.canvas.width, h = renderer2d.canvas.height;
    const half = isModel ? renderer2d.extent : core.EFFECTS[state.effect].quadHalf;
    const o = orthoView(w, h, half, 1.18, f ? f.scale || 0 : 0);
    const eye = eyeFromAngles(f ? f.yaw : state.yaw, f ? f.pitch : state.pitch, f && f.dist ? f.dist : isModel ? MODEL_EYE_DIST : EYE_DIST); // 自动化机位直接用 fixed 的 yaw/pitch
    const len = Math.hypot(eye[0], eye[1], eye[2]) || 1;
    return {
      eye,
      // 正交取景（Blender 的 ortho 相机）：反射向量处处相同 = 相机方向；默认按透视视点逐像素求反射
      ortho: !!(f && f.ortho),
      viewDir: [eye[0] / len, eye[1] / len, eye[2] / len],
      viewProj: o.viewProj,
      pixel: o.pixel,
      scale: o.scale,
      truth: !!(f && f.truth),
      probe: f && f.probe ? f.probe : 0,
      maskMode: f && f.maskMode != null ? f.maskMode : undefined, // 自动化：1 = 强制 Blender 原版反射遮罩
      modelDebug: f && f.modelDebug ? f.modelDebug : 0, // 自动化：模型调试输出（1 主体遮罩 / 2 文字遮罩 / 3 背景 / 4 线描墨线 / 5 主体采样坐标 / 6 描金边 / 7 扫光）
      time: f ? 0 : (performance.now() - state.t0) / 1000, // 特效里的流动 / 闪烁；自动化机位固定为 0
    };
  }

  function sizeCanvas() {
    const wrap = $("canvasWrap");
    const canvas = $("preview");
    const cw = wrap.clientWidth, ch = wrap.clientHeight;
    if (cw < 2 || ch < 2) return;
    if (state.fixed && state.fixed.w) { renderer2d.resize(state.fixed.w, state.fixed.h); return; }
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    renderer2d.resize(cw * dpr, ch * dpr);
    canvas.style.width = cw + "px"; canvas.style.height = ch + "px";
  }

  function draw2d() {
    if (!renderer2d || !renderer2d.hasContent()) return;
    sizeCanvas();
    renderer2d.render(view2d());
  }

  function tick(now) {
    if (state.viewMode !== "2d" || state.fixed) { raf = 0; return; }
    raf = requestAnimationFrame(tick);
    const t = (now - state.t0) / 1000;
    // 固定视角：停在最后一次拖到的位置（没拖过就是正视）；自动摆动：锁定，不受手动控制
    let ty, tp;
    if (state.sway === "fixed") { ty = state.tYaw; tp = state.tPitch; }
    else { ty = VIEW_HOME.yaw + VIEW_SWAY.yaw * Math.sin(t * 0.9); tp = VIEW_HOME.pitch + VIEW_SWAY.pitch * Math.sin(t * 0.63 + 1.0); }
    state.yaw += (ty - state.yaw) * 0.18;
    state.pitch += (tp - state.pitch) * 0.18;
    draw2d();
  }

  function startLoop() {
    if (!raf && !state.fixed && state.viewMode === "2d") raf = requestAnimationFrame(tick);
  }

  function generate() {
    if (glError) { showPlaceholder(glError); return; }
    if (state.mode === "model") return state.model.source === "prebuilt" && state.model.built ? presentModel(state.model.built) : buildModelNow();
    if (!state.a) { showPlaceholder("请选择内置素材或上传图片"); return; }
    const t0 = performance.now();
    if (state.viewMode === "2d") draw2d();
    else if (viewer) viewer._renderOnce();
    const ms = (performance.now() - t0).toFixed(0);
    const E = core.EFFECTS[state.effect];
    const c = state.viewMode === "2d" ? $("preview") : viewer.canvas;
    $("statEffect").textContent = `效果 ${E.name}`;
    $("statSize").textContent = `画布 ${c.width}×${c.height}`;
    $("statImages").textContent = state.mode === "single" ? `图片 ${state.aLabel || "—"}` : `A ${state.aLabel || "—"} · B ${state.bLabel || "同 A"}`;
    $("statTime").textContent = `${ms} ms`;
    $("downloadBtn").disabled = false;
    showStage();
    startLoop();
    if (autoView3d) { autoView3d = false; setViewMode("3d"); }
  }

  /** 按当前状态决定显示哪一块：2D 画布 / 3D 视图 / 占位提示。没有内容时两块画布都收起（否则 3D 画布会留着上一张卡的残影）。 */
  function showStage() {
    const has = !glError && (state.mode === "model" ? !!state.model.built : !!state.a);
    const is3d = state.viewMode === "3d";
    $("preview").hidden = is3d || !has;
    $("view3d").hidden = !is3d || !has;
    $("placeholder").hidden = has;
    $("gifBtn").disabled = !has;
    if (viewer) viewer.setActive(is3d && has);
  }

  function showPlaceholder(msg) {
    $("placeholder").textContent = msg;
    $("downloadBtn").disabled = true;
    $("downloadModelBtn").disabled = true;
    $("statEffect").textContent = $("statSize").textContent = $("statImages").textContent = $("statTime").textContent = "—";
    showStage();
  }

  function applyParams() {
    if (renderer2d) renderer2d.setParams(params());
    if (viewer) viewer.setParams(params());
  }

  function applyEffect(resetEmission) {
    const E = core.EFFECTS[state.effect];
    if (resetEmission) state.emission = E.emission;
    if (renderer2d) renderer2d.setEffect(state.effect);
    if (viewer) viewer.setEffect(state.effect);
    const em = $("emission");
    em.max = String(E.emission * 2); // 发光量程 = .blend 原值 ×2（4.5→9 / 2.0→4 / 10→20）
    em.value = state.emission;
    $("emissionVal").textContent = (+state.emission).toFixed(1);
    $("emissionHint").textContent = E.kind === "shards"
      ? "碎片发光的强度，默认取工程原值。"
      : "卡片发光的强度，默认取工程原值。";
    paintRange(em);
    // 底图亮度：只有带 base 参数的效果（玻璃碎片）显示
    const hasBase = E.base != null;
    $("baseField").hidden = !hasBase;
    if (hasBase) { if (resetEmission) state.base = E.base; const bs = $("base"); bs.value = state.base; $("baseVal").textContent = (+state.base).toFixed(2); paintRange(bs); }
    applyParams();
  }

  // ---------- 全息卡片：预装模型 / 四张图 → 模型三件套 + 特效参数 ----------
  const modelView = (built) => ({ primitives: parseGlb(built.glb).primitives, layers: built.layers, modelJson: built.modelJson });
  const copyParams = (mj) => ({ parallax: { ...mj.parallax }, safeArea: { scale: mj.safeArea.scale, offset: [...mj.safeArea.offset] } });
  const modelFxView = () => { const p = state.model.params; return { effect: p.effect, foil: p.foil, line: p.line, sweep: p.sweep, spark: p.spark, bloom: p.bloom }; };
  const statModel = () => `全息卡片 · ${MODEL_FX.get(state.model.params.effect).name}`;
  // 滑杆：[id, 读参数, 写参数, 小数位]
  const MODEL_SLIDERS = [
    ["modelFoil", (p) => p.foil, (p, v) => { p.foil = v; }, 2],
    ["modelLine", (p) => p.line, (p, v) => { p.line = v; }, 2],
    ["modelSweep", (p) => p.sweep, (p, v) => { p.sweep = v; }, 2],
    ["modelSpark", (p) => p.spark, (p, v) => { p.spark = v; }, 2],
    ["modelBloom", (p) => p.bloom, (p, v) => { p.bloom = v; }, 2],
    ["modelSubjectDepth", (p) => p.parallax.subjectDepth, (p, v) => { p.parallax.subjectDepth = v; }, 2],
    ["modelBackgroundDepth", (p) => p.parallax.backgroundDepth, (p, v) => { p.parallax.backgroundDepth = v; }, 2],
    ["modelSubjectScale", (p) => p.parallax.subjectScale, (p, v) => { p.parallax.subjectScale = v; }, 2],
    ["modelSafeX", (p) => p.safeArea.offset[0], (p, v) => { p.safeArea.offset[0] = v; }, 3],
    ["modelSafeY", (p) => p.safeArea.offset[1], (p, v) => { p.safeArea.offset[1] = v; }, 3],
  ];

  function syncModelSliders() {
    const p = state.model.params;
    for (const [id, get, , digits] of MODEL_SLIDERS) {
      const el = $(id);
      el.value = get(p);
      $(id + "Val").textContent = (+el.value).toFixed(digits);
      paintRange(el);
    }
    $("modelEffect").value = p.effect;
  }

  /** 把参数写回模型（下载时随 model.json 一起带走）并刷新画面。 */
  function applyModelParams() {
    const M = state.model, p = M.params;
    if (M.built) { M.built.modelJson.parallax = { ...p.parallax }; M.built.modelJson.safeArea = { scale: p.safeArea.scale, offset: [...p.safeArea.offset] }; }
    if (renderer2d) renderer2d.setModelParams(modelFxView());
    if (viewer) viewer.setModelParams(modelFxView());
    if (state.mode !== "model") return;
    if (M.built) $("statEffect").textContent = statModel();
    if (state.viewMode === "2d") draw2d(); else if (viewer) viewer._renderOnce();
  }

  function resetModelParams() {
    const M = state.model, p = M.params;
    if (M.built) Object.assign(p, copyParams(M.built.defaults));
    p.foil = MODEL_FX.get(p.effect).intensity;
    Object.assign(p, MODEL_GAINS);
    syncModelSliders();
    applyModelParams();
  }

  function loadLayer(src) {
    return loadImage(src).then((img) => {
      const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
    });
  }

  function setLayer(name, img, label, url) {
    state.model.inputs[name] = img;
    const prev = $(name + "Preview"), nameEl = $(name + "Name");
    if (img) { prev.src = url; prev.hidden = false; nameEl.textContent = label; }
    else { prev.hidden = true; prev.removeAttribute("src"); nameEl.textContent = name === "lineart" ? "（从主体推导）" : "（未设置）"; }
  }

  function markPreset() {
    const id = state.model.source === "prebuilt" ? state.model.sourceId : null;
    document.querySelectorAll("#modelPresets .preset").forEach((b) => b.classList.toggle("active", b.dataset.model === id));
  }

  function dropModel() {
    const M = state.model;
    M.built = null; M.source = null; M.sourceId = null;
    if (renderer2d) renderer2d.clearModel();
    if (viewer) viewer.clearModel();
    $("modelNote").textContent = "";
    markPreset();
  }

  /** 把一个模型（预装的或刚构建的）装上渲染器：视差 / 安全区取自它的 model.json，滑杆同步。 */
  function presentModel(built, source, sourceId, ms) {
    const M = state.model;
    if (glError) { showPlaceholder(glError); return; }
    M.built = built; M.error = null;
    if (source) { M.source = source; M.sourceId = sourceId || null; }
    built.defaults = built.defaults || copyParams(built.modelJson);
    Object.assign(M.params, copyParams(built.modelJson));
    const view = modelView(built);
    renderer2d.setModel(view);
    renderer2d.setModelParams(modelFxView());
    if (viewer) { viewer.setModel(view); viewer.setModelParams(modelFxView()); }
    syncModelSliders();
    markPreset();
    $("modelNote").textContent = built.notes.join("；");
    if (state.viewMode === "2d") draw2d();
    else if (viewer) viewer._renderOnce();
    const c = state.viewMode === "2d" ? $("preview") : viewer.canvas;
    $("statEffect").textContent = statModel();
    $("statSize").textContent = `画布 ${c.width}×${c.height}`;
    $("statImages").textContent = `图层 ${built.modelJson.size.join("×")} · 4 张`;
    $("statTime").textContent = `${ms || 0} ms`;
    $("downloadBtn").disabled = false;
    $("downloadModelBtn").disabled = false;
    showStage();
    startLoop();
    if (autoView3d) { autoView3d = false; setViewMode("3d"); }
  }

  async function buildModelNow() {
    const M = state.model;
    if (glError) { showPlaceholder(glError); return; }
    const missing = ["background", "subject", "text"].filter((n) => !M.inputs[n]);
    if (missing.length) { showPlaceholder(`请上传${missing.map((n) => LAYER_LABEL[n]).join("、")}（线描图可不传）`); return; }
    $("placeholder").hidden = false;
    $("placeholder").textContent = "正在构建模型…";
    $("downloadModelBtn").disabled = true;
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); // 先让「正在构建」画出来
    const t0 = performance.now();
    try {
      const manifest = { id: "holo-card", title: "全息卡片", source: { background: "背景.png", subject: "主体.png", text: { file: "文字.png", convert: $("textConvert").value } } };
      const built = buildModel(M.inputs, manifest); // 尺寸不一致 / 主体是假抠图 / 线描图不是白底墨线 → 这里抛错，不产出坏卡
      presentModel(built, "inputs", null, (performance.now() - t0).toFixed(0));
    } catch (e) {
      dropModel();
      M.error = e.message;
      showPlaceholder("构建失败：" + e.message);
    }
  }

  /** 预装模型：直接读 assets/models/<id>/ 的 model.json + card.glb + layers/*.png（不重新构建；原始 PNG 字节留着，下载时原样带走）。 */
  async function loadPrebuilt(id) {
    const M = state.model;
    if (glError) { showPlaceholder(glError); return; }
    const base = MODEL_DIR + id + "/";
    $("placeholder").hidden = false;
    $("placeholder").textContent = "正在载入模型…";
    $("downloadModelBtn").disabled = true;
    const t0 = performance.now();
    try {
      const mj = await (await fetch(base + "model.json")).json();
      const names = Object.keys(mj.layers);
      const get = (file) => fetch(base + file).then((r) => { if (!r.ok) throw new Error(`${file} ${r.status}`); return r.arrayBuffer(); });
      const [glb, ...bufs] = await Promise.all([get(mj.geometry.file), ...names.map((n) => get(mj.layers[n]))]);
      const imgs = await Promise.all(bufs.map((buf) => {
        const url = URL.createObjectURL(new Blob([buf], { type: "image/png" }));
        return loadLayer(url).finally(() => URL.revokeObjectURL(url));
      }));
      const layers = {}, layerFiles = {};
      names.forEach((n, i) => { layers[n] = imgs[i]; layerFiles[n] = new Uint8Array(bufs[i]); });
      for (const n of Object.keys(LAYER_LABEL)) setLayer(n, null);
      presentModel({ glb: new Uint8Array(glb), layers, layerFiles, modelJson: mj, notes: [`预装模型：${mj.title || id}`] }, "prebuilt", id, (performance.now() - t0).toFixed(0));
    } catch (e) {
      dropModel();
      M.error = e.message;
      showPlaceholder("预装模型载入失败：" + e.message);
    }
  }

  async function buildModelPresets() {
    const grid = $("modelPresets");
    try {
      const idx = await (await fetch(MODEL_DIR + "index.json")).json();
      for (const m of idx.models || []) {
        const btn = document.createElement("button");
        btn.className = "preset"; btn.type = "button"; btn.dataset.model = m.id;
        const img = document.createElement("img");
        img.src = MODEL_DIR + m.thumb; img.alt = m.title; img.loading = "lazy";
        const span = document.createElement("span");
        span.textContent = m.title;
        btn.append(img, span);
        btn.addEventListener("click", () => loadPrebuilt(m.id));
        grid.appendChild(btn);
      }
    } catch (e) { /* 没有预装模型清单就不显示 */ }
  }

  function buildModelEffectSelect() {
    const sel = $("modelEffect");
    for (const e of MODEL_FX.EFFECTS) {
      const o = document.createElement("option");
      o.value = e.id; o.textContent = e.name;
      sel.appendChild(o);
    }
    sel.addEventListener("change", () => {
      const p = state.model.params;
      p.effect = sel.value;
      p.foil = MODEL_FX.get(p.effect).intensity;
      syncModelSliders();
      applyModelParams();
    });
  }

  async function browserDeflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function downloadModel() {
    const built = state.model.built;
    if (!built) return;
    const zip = await modelArchive(built, browserDeflate);
    const url = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
    triggerDownload(url, `holo-card-${built.modelJson.size.join("x")}.zip`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------- 大类：双卡切换 / 单卡镭射 / 全息卡片 ----------
  function setMode(mode, silent) {
    state.mode = mode === "single" ? "single" : mode === "model" ? "model" : "dual";
    const single = state.mode === "single", model = state.mode === "model";
    document.querySelectorAll("#modeToggle .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
    $("sourcePanel").hidden = model;
    $("paramPanel").hidden = model;
    $("modelPanel").hidden = !model;
    $("modelParamPanel").hidden = !model;
    $("slotB").hidden = single;
    $("slots").classList.toggle("single", single);
    $("aTitle").textContent = single ? "图片" : "图片 A";
    $("sourceHint").textContent = single
      ? "点击内置素材一键载入图片，或上传本地图片 / 在槽位里选择内置素材。"
      : "点击内置素材一键载入「图片 A + 图片 B」（B 取下一张），或分别为两个槽位上传本地图片 / 选择内置素材。";
    const sel = $("effect");
    for (const opt of sel.options) opt.hidden = !(opt.dataset.modes || "").split(" ").includes(state.mode);
    if (!model && sel.selectedOptions[0] && sel.selectedOptions[0].hidden) { state.effect = "twin"; sel.value = "twin"; } // 该大类没有的效果回落到彩虹镭射
    if (model) {
      // 模型与镭射卡共用一个渲染器：切到全息卡片时把已载入的模型装上去，没有就清空
      if (state.model.built) { const v = modelView(state.model.built); if (renderer2d) renderer2d.setModel(v); if (viewer) { viewer.setModel(v); viewer.setModelParams(modelFxView()); } }
      else { if (renderer2d) renderer2d.clearModel(); if (viewer) viewer.clearModel(); showPlaceholder("请选择预装模型，或上传背景、主体、文字三张图"); }
    } else {
      if (renderer2d) renderer2d.clearModel();
      if (viewer) viewer.clearModel();
      applyEffect(true);
    }
    updatePresetTags();
    if (!silent) generate();
  }

  // ---------- 2D / 3D 视图切换 ----------
  function setViewMode(mode) {
    state.viewMode = mode;
    document.querySelectorAll("#viewToggle .seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === mode));
    const is3d = mode === "3d";
    const isModel = state.mode === "model";
    $("view3dBar").hidden = !is3d;
    if (is3d) {
      cancelAnimationFrame(raf); raf = 0;
      if (glError) { showPlaceholder(glError); return; }
      if (!viewer) {
        try {
          viewer = new CardViewer($("view3d"));
          viewer.onSwayChange = (on) => { $("autoSway").checked = on; }; // 用户一拖拽就自动停掉摆动，勾选框跟着取消
          viewer.setEffect(state.effect);
          viewer.setParams(params());
          if (isModel) { if (state.model.built) viewer.setModel(modelView(state.model.built)); }
          else { if (state.a) viewer.setImage("a", state.a); if (state.b) viewer.setImage("b", state.b); }
        } catch (e) { glError = e.message; showPlaceholder(glError); return; }
      }
      // 3D 渲染器是另起的一份：进 3D 时把当前的特效参数带过去（否则从 2D 切过来时特效是「无」）
      if (isModel) viewer.setModelParams(modelFxView());
      viewer.setAutoSway($("autoSway").checked);
      showStage();
    } else {
      showStage();
      if (renderer2d && renderer2d.hasContent()) { draw2d(); startLoop(); }
    }
  }

  // ---------- 全屏预览 ----------
  // 桌面用 Fullscreen API；手机（iOS Safari 等）不支持元素全屏时退化成 CSS 固定定位，退出按钮浮在右上角
  let nativeFullscreen = false;
  function setFullscreen(on) {
    const out = $("output");
    out.classList.toggle("is-fullscreen", on);
    $("exitFullscreenBtn").hidden = !on;
    if (on) {
      const req = out.requestFullscreen || out.webkitRequestFullscreen;
      if (req) {
        try {
          const p = req.call(out, { navigationUI: "hide" });
          if (p && p.then) p.then(() => { nativeFullscreen = true; }).catch(() => {});
        } catch (e) { /* 不支持就算了，用 CSS 固定定位 */ }
      }
    } else if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    }
    if (state.viewMode === "2d") draw2d();
  }
  function onFullscreenChange() {
    const active = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (!active && nativeFullscreen) { nativeFullscreen = false; if ($("output").classList.contains("is-fullscreen")) setFullscreen(false); }
  }

  // ---------- 导出 GIF ----------
  // 对话框里另起一份 HoloRenderer（与主渲染器同样的效果 / 图片 / 模型）：预览循环播放所选动作，导出时按导出尺寸逐帧渲染。
  const GIF_SIZES = { "360x640": [360, 640], "540x960": [540, 960], "720x1280": [720, 1280] };
  const GIF_PREVIEW_SECONDS = 3;
  let gifSession = null; // { renderer, raf, t0, resultUrl }

  function gifOptions() {
    const [width, height] = GIF_SIZES[$("gifSize").value] || GIF_SIZES["540x960"];
    return { action: $("gifAction").value, background: $("gifBackground").value, width, height, fps: +$("gifFps").value, seconds: +$("gifSeconds").value };
  }

  function sizeGifPreview() {
    const s = gifSession;
    if (!s) return;
    const cv = s.renderer.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(cv.clientWidth * dpr)), h = Math.max(2, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== h) s.renderer.resize(w, h);
  }

  function startGifPreview() {
    const s = gifSession;
    if (!s) return;
    cancelAnimationFrame(s.raf);
    s.t0 = performance.now();
    const tick = (now) => {
      if (gifSession !== s) return;
      s.raf = requestAnimationFrame(tick);
      const r = s.renderer, t = ((now - s.t0) / 1000 / GIF_PREVIEW_SECONDS) % 1;
      const { yaw, pitch } = gifPose($("gifAction").value, t);
      r.setParams({ background: $("gifBackground").value });
      r.render(poseView(yaw, pitch, r.canvas.width, r.canvas.height, r.extent, (now - s.t0) / 1000));
    };
    s.raf = requestAnimationFrame(tick);
  }

  /** 改了任何选项：清掉成品，回到实时预览。 */
  function resetGifResult() {
    const s = gifSession;
    if (!s) return;
    if (s.resultUrl) { URL.revokeObjectURL(s.resultUrl); s.resultUrl = null; }
    $("gifResult").hidden = true; $("gifResult").removeAttribute("src");
    $("gifPreview").hidden = false;
    $("gifExportBtn").hidden = false; $("gifExportBtn").disabled = false;
    $("gifSaveLink").hidden = true; $("gifCancelBtn").textContent = "取消";
    $("gifProgress").textContent = "";
    sizeGifPreview();
    startGifPreview();
  }

  function openGifDialog() {
    const has = !glError && (state.mode === "model" ? !!state.model.built : !!state.a);
    if (!has) return;
    closeGifDialog();
    $("gifDialog").hidden = false;
    $("gifBackground").value = state.background;
    try {
      const r = new HoloRenderer($("gifPreview"));
      if (state.mode === "model") { r.setModel(modelView(state.model.built)); r.setModelParams(modelFxView()); }
      else { r.setEffect(state.effect); r.setParams(params()); if (state.a) r.setImage("a", state.a); if (state.b) r.setImage("b", state.b); }
      gifSession = { renderer: r, raf: 0, t0: 0, resultUrl: null };
      resetGifResult();
    } catch (e) {
      $("gifDialog").hidden = true;
      showPlaceholder("导出 GIF 失败：" + e.message);
    }
  }

  function closeGifDialog() {
    const s = gifSession;
    gifSession = null;
    if (s) { cancelAnimationFrame(s.raf); if (s.resultUrl) URL.revokeObjectURL(s.resultUrl); s.renderer.dispose(); }
    $("gifDialog").hidden = true;
  }

  /** 逐帧按固定机位渲染卡片并编码成 GIF（循环播放）。返回 { bytes, frames, width, height }。 */
  async function exportGif(opts = gifOptions(), onProgress = () => {}) {
    const s = gifSession;
    if (!s) throw new Error("请先打开「导出 GIF」");
    const { action, background, width, height, fps, seconds } = opts;
    const frames = Math.max(2, Math.round(fps * seconds));
    const r = s.renderer;
    cancelAnimationFrame(s.raf); // 导出期间停掉预览循环
    try {
      r.setParams({ background });
      r.resize(width, height);
      const writer = new GifWriter({ width, height, delay: 1000 / fps, transparent: background === "transparent" });
      const half = height >> 1;
      for (let i = 0; i < frames; i++) {
        const t = i / frames, { yaw, pitch } = gifPose(action, t);
        r.render(poseView(yaw, pitch, width, height, r.extent, t * seconds));
        const px = r.readPixels(); // 自下而上
        for (let y = 0; y < half; y++) { // 翻成自上而下
          const top = y * width * 4, bot = (height - 1 - y) * width * 4;
          for (let x = 0; x < width * 4; x++) { const tmp = px[top + x]; px[top + x] = px[bot + x]; px[bot + x] = tmp; }
        }
        writer.addFrame(px);
        onProgress((i + 1) / frames);
        await new Promise((res) => setTimeout(res, 0)); // 让出主线程，进度能画出来
      }
      return { bytes: writer.finish(), frames, width, height };
    } finally {
      sizeGifPreview(); // 预览画布恢复成对话框里的显示尺寸
    }
  }

  async function runGifExport() {
    const s = gifSession;
    if (!s) return;
    const btn = $("gifExportBtn");
    btn.disabled = true;
    try {
      const { bytes, frames } = await exportGif(gifOptions(), (k) => { $("gifProgress").textContent = `正在导出… ${Math.round(k * 100)}%`; });
      if (gifSession !== s) return; // 导出期间对话框被关了
      s.resultUrl = URL.createObjectURL(new Blob([bytes], { type: "image/gif" }));
      const img = $("gifResult");
      img.src = s.resultUrl; img.hidden = false;
      $("gifPreview").hidden = true;
      const a = $("gifSaveLink");
      a.href = s.resultUrl; a.download = `${baseName()}-${$("gifAction").value}.gif`; a.hidden = false;
      btn.hidden = true;
      $("gifCancelBtn").textContent = "关闭";
      $("gifProgress").textContent = `已导出 ${frames} 帧 · ${(bytes.length / 1048576).toFixed(1)} MB`;
    } catch (e) {
      $("gifProgress").textContent = "导出失败：" + e.message;
      btn.disabled = false;
    }
  }

  // ---------- 素材 / 上传 ----------
  function buildPresets() {
    const grid = $("presetGrid");
    for (const p of PRESETS) {
      const btn = document.createElement("button");
      btn.className = "preset"; btn.dataset.id = p.id; btn.type = "button";
      btn.innerHTML = `<img src="${ASSET + p.file}" alt="${p.name}" loading="lazy"${p.thumbPos ? ` style="object-position:${p.thumbPos}"` : ""}><span>${p.name}</span><i class="tag" data-slot="a" hidden>A</i><i class="tag b" data-slot="b" hidden>B</i>`;
      btn.addEventListener("click", () => selectPreset(p));
      grid.appendChild(btn);
    }
    for (const id of ["aPreset", "bPreset"]) {
      const sel = $(id);
      sel.innerHTML = `<option value="">内置素材…</option>` + PRESETS.map((p) => `<option value="${p.id}">${p.name}</option>`).join("");
      sel.addEventListener("change", () => {
        const p = PRESETS.find((x) => x.id === sel.value);
        if (p) loadPreset(p, id === "aPreset" ? "a" : "b").then(generate).catch((e) => showPlaceholder(e.message));
        else if (id === "bPreset") { setSlot("b", null, "", "", ""); generate(); }
      });
    }
    $("blankBtn").addEventListener("click", () => selectPreset(BLANK));
  }

  async function loadPreset(p, kind) {
    const img = await loadImage(ASSET + p.file);
    img.presetId = p.id;
    setSlot(kind, img, p.name + " · 内置", ASSET + p.file, p.id);
    if (kind === "a") state.activePreset = p.id;
  }

  /** 双卡里图片 B 的搭档：内置素材取列表里的下一张；「默认」两边都是默认（完全没有图片的影响）。 */
  function partnerOf(p) {
    if (p === BLANK) return BLANK;
    return PRESETS[(PRESETS.indexOf(p) + 1) % PRESETS.length];
  }

  async function selectPreset(p) {
    try {
      await loadPreset(p, "a");
      if (state.mode === "dual") await loadPreset(partnerOf(p), "b");
      generate();
    } catch (e) { showPlaceholder(e.message); }
  }

  function bindUpload(inputId, kind) {
    $(inputId).addEventListener("change", async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      try {
        const img = await loadImage(url);
        setSlot(kind, img, file.name + " · 上传", url, "");
        if (kind === "a") state.activePreset = null;
        generate();
      } catch (e) { showPlaceholder(e.message); }
    });
  }

  /** 全息卡片的图层槽位：上传后登记，凑齐背景 / 主体 / 文字就构建（开始上传即卸掉预装模型，改为自己搭）。 */
  function bindLayerUpload(name) {
    $(name + "File").addEventListener("change", async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      try {
        if (state.model.source === "prebuilt") dropModel();
        setLayer(name, await loadLayer(url), file.name + " · 上传", url);
        generate();
      } catch (e) { showPlaceholder(e.message); }
    });
  }

  // ---------- 下载 ----------
  function triggerDownload(href, filename) {
    const a = document.createElement("a");
    a.href = href; a.download = filename; a.click();
  }
  function baseName() {
    if (state.mode === "model") return `holo-model-${state.background}`;
    return `holo-${state.activePreset || "custom"}-${state.effect}-${state.background}`;
  }

  function download() {
    if (state.viewMode === "3d") {
      if (!viewer || !viewer.renderer.hasContent()) return;
      triggerDownload(viewer.snapshotPNG(), baseName() + "-3d.png");
      return;
    }
    if (!renderer2d || !renderer2d.hasContent()) return;
    const cw = renderer2d.canvas.width, ch = renderer2d.canvas.height;
    renderer2d.resize(EXPORT.w, EXPORT.h);
    renderer2d.render(view2d());
    const url = renderer2d.canvas.toDataURL("image/png");
    renderer2d.resize(cw, ch);
    draw2d();
    triggerDownload(url, baseName() + ".png");
  }

  // ---------- 初始化 ----------
  function init() {
    $("versionBadge").textContent = VERSION;
    $("footerVersion").textContent = VERSION;
    initTheme();
    buildPresets();
    bindUpload("aFile", "a");
    bindUpload("bFile", "b");
    $("clearB").addEventListener("click", () => { setSlot("b", null, "", "", ""); generate(); });
    $("generateBtn").addEventListener("click", generate);
    $("downloadBtn").addEventListener("click", download);
    for (const name of Object.keys(LAYER_LABEL)) bindLayerUpload(name);
    $("clearLineart").addEventListener("click", () => { setLayer("lineart", null); generate(); });
    buildModelPresets();
    buildModelEffectSelect();
    for (const [id, , set] of MODEL_SLIDERS) {
      $(id).addEventListener("input", (e) => {
        set(state.model.params, +e.target.value);
        $(id + "Val").textContent = (+e.target.value).toFixed(MODEL_SLIDERS.find((s) => s[0] === id)[3]);
        paintRange(e.target);
        applyModelParams();
      });
    }
    syncModelSliders();
    $("buildModelBtn").addEventListener("click", generate);
    $("downloadModelBtn").addEventListener("click", downloadModel);
    $("resetModelBtn").addEventListener("click", resetModelParams);
    $("textConvert").addEventListener("change", generate);
    $("modelBackground").addEventListener("change", (e) => { state.background = e.target.value; $("background").value = state.background; applyParams(); draw2d(); });
    document.querySelectorAll("#viewToggle .seg-btn").forEach((b) => b.addEventListener("click", () => setViewMode(b.dataset.view)));
    document.querySelectorAll("#modeToggle .seg-btn").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
    $("resetViewBtn").addEventListener("click", () => viewer && viewer.resetView());
    $("gifBtn").addEventListener("click", openGifDialog);
    $("gifExportBtn").addEventListener("click", runGifExport);
    $("gifCancelBtn").addEventListener("click", closeGifDialog);
    $("gifCloseBtn").addEventListener("click", closeGifDialog);
    for (const id of ["gifAction", "gifBackground", "gifSize", "gifFps", "gifSeconds"]) $(id).addEventListener("change", resetGifResult);
    $("fullscreenBtn").addEventListener("click", () => setFullscreen(true));
    $("exitFullscreenBtn").addEventListener("click", () => setFullscreen(false));
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("webkitfullscreenchange", onFullscreenChange);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("output").classList.contains("is-fullscreen") && !document.fullscreenElement) setFullscreen(false); });
    $("autoSway").addEventListener("change", (e) => viewer && viewer.setAutoSway(e.target.checked));

    try {
      renderer2d = new HoloRenderer($("preview"));
    } catch (e) { glError = e.message; showPlaceholder(glError); }
    applyEffect(true);

    $("effect").addEventListener("change", (e) => { state.effect = e.target.value; applyEffect(true); generate(); });
    $("background").addEventListener("change", (e) => { state.background = e.target.value; $("modelBackground").value = state.background; applyParams(); draw2d(); });
    // 「视角」：自动摆动（锁定）/ 固定视角（可拖动，停在最后的位置）；镭射卡与全息卡片两个面板共用同一个值
    const setSway = (v) => {
      state.sway = v; state.dragging = false;
      $("sway").value = v; $("modelSway").value = v;
      if (v === "fixed") { state.tYaw = VIEW_HOME.yaw; state.tPitch = VIEW_HOME.pitch; } // 切到固定视角：平滑回到正视，之后拖到哪儿就停在哪儿
    };
    $("sway").addEventListener("change", (e) => setSway(e.target.value));
    $("modelSway").addEventListener("change", (e) => setSway(e.target.value));
    $("fit").addEventListener("change", (e) => { state.fit = e.target.value; applyParams(); draw2d(); });
    const em = $("emission");
    em.addEventListener("input", () => { state.emission = +em.value; $("emissionVal").textContent = state.emission.toFixed(1); paintRange(em); applyParams(); draw2d(); });
    const bs = $("base");
    bs.addEventListener("input", () => { state.base = +bs.value; $("baseVal").textContent = state.base.toFixed(2); paintRange(bs); applyParams(); draw2d(); });
    const gl = $("glare");
    gl.value = state.glare; $("glareVal").textContent = state.glare.toFixed(2); paintRange(gl);
    gl.addEventListener("input", () => { state.glare = +gl.value; $("glareVal").textContent = state.glare.toFixed(2); paintRange(gl); applyParams(); draw2d(); });
    const ex = $("exposure");
    ex.value = state.exposure; $("exposureVal").textContent = state.exposure.toFixed(2); paintRange(ex);
    ex.addEventListener("input", () => { state.exposure = +ex.value; $("exposureVal").textContent = state.exposure.toFixed(2); paintRange(ex); applyParams(); draw2d(); });

    const wrap = $("canvasWrap");
    // 2D 预览 · 固定视角：按住左键（或手指）拖动，卡片跟着指针走；松手后停在最后的位置。「自动摆动」下锁定，不能手动控制
    const aim = (e) => {
      const r = wrap.getBoundingClientRect();
      state.tYaw = ((e.clientX - r.left) / r.width * 2 - 1) * 0.5;
      state.tPitch = (1 - (e.clientY - r.top) / r.height * 2) * 0.35;
    };
    const endDrag = () => { state.dragging = false; };
    wrap.addEventListener("pointerdown", (e) => {
      if (state.viewMode !== "2d" || state.sway !== "fixed" || e.button !== 0) return; // 只在 2D 预览、固定视角、左键（或手指）下才能拖动
      state.dragging = true;
      aim(e);
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件没有可捕获的指针 */ }
    });
    wrap.addEventListener("pointermove", (e) => { if (state.dragging) aim(e); });
    wrap.addEventListener("pointerup", endDrag);
    wrap.addEventListener("pointercancel", endDrag);
    wrap.addEventListener("lostpointercapture", endDrag);
    window.addEventListener("resize", () => { if (state.viewMode === "2d") draw2d(); });

    // URL 参数（分享 / 自动化）: ?mode=dual|single&preset=Claude&b=DeepSeek&effect=twin|dense|glass&background=dark&sway=auto|fixed&emission=4.5&glare=1&exposure=0&view=3d&auto=1
    const q = new URLSearchParams(location.search);
    if (q.get("effect") && core.EFFECTS[q.get("effect")]) { state.effect = q.get("effect"); $("effect").value = state.effect; }
    if (q.get("background")) { state.background = q.get("background"); $("background").value = state.background; }
    if (["auto", "fixed"].includes(q.get("sway"))) { state.sway = q.get("sway"); $("sway").value = state.sway; }
    // 系统开启「减少动态效果」且用户没显式指定时，默认固定正视（不做自动摆动）
    else if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { state.sway = "fixed"; $("sway").value = "fixed"; }
    $("modelSway").value = state.sway;
    if (state.sway === "fixed") { state.tYaw = VIEW_HOME.yaw; state.tPitch = VIEW_HOME.pitch; }
    if (q.get("fit") === "cover") { state.fit = "cover"; $("fit").value = state.fit; }
    if (q.get("emission")) state.emission = Math.min(core.EFFECTS[state.effect].emission * 2, Math.max(0, +q.get("emission") || 0));
    if (q.get("base")) state.base = Math.min(2, Math.max(0, +q.get("base") || 0)); // 自动化：底图亮度（0 = .blend 原样）
    if (q.get("glare")) state.glare = Math.min(2, Math.max(0, +q.get("glare") || 0));
    if (q.get("exposure")) state.exposure = Math.min(2, Math.max(-2, +q.get("exposure") || 0));
    if (q.get("view") === "3d") autoView3d = true;
    if (q.get("fix")) {
      state.fixed = {
        yaw: +(q.get("yaw") || 0), pitch: +(q.get("pitch") || 0), dist: +(q.get("dist") || 0),
        scale: +(q.get("scale") || 0), w: +(q.get("w") || 0), h: +(q.get("h") || 0), truth: q.get("truth") === "1", ortho: q.get("ortho") === "1", probe: +(q.get("probe") || 0), maskMode: q.get("mask") ? +q.get("mask") : null,
        modelDebug: +(q.get("debug") || 0),
      };
    }
    $("modelBackground").value = state.background;
    setMode(["single", "model"].includes(q.get("mode")) ? q.get("mode") : "dual", true);
    applyEffect(!q.get("emission"));
    // 底图亮度：applyEffect 会把 base 重置成效果默认值，这里在之后按 URL 参数再设一次（自动化用，0 = .blend 原样）
    if (q.get("base") && core.EFFECTS[state.effect].base != null) { state.base = Math.min(2, Math.max(0, +q.get("base") || 0)); bs.value = state.base; $("baseVal").textContent = state.base.toFixed(2); paintRange(bs); applyParams(); }
    if (q.get("glare")) { gl.value = state.glare; $("glareVal").textContent = state.glare.toFixed(2); paintRange(gl); }
    if (q.get("exposure")) { ex.value = state.exposure; $("exposureVal").textContent = state.exposure.toFixed(2); paintRange(ex); }

    // 自动化 / 测试钩子
    window.HoloApp = {
      version: VERSION,
      state,
      get renderer() { return renderer2d; },
      get viewer() { return viewer; },
      generate, setViewMode, setMode, draw2d, view2d, buildModelNow, loadPrebuilt, exportGif,
      /** 自动化：打开对话框并按 opts 导出，返回 { frames, width, height, size, b64, decoded, mean, opaque, corner }（不点「保存」）。 */
      async gifExport(o) {
        if (!gifSession) openGifDialog();
        const { bytes, frames, width, height } = await exportGif(o || gifOptions());
        const bmp = await createImageBitmap(new Blob([bytes], { type: "image/gif" }));
        const cv = document.createElement("canvas");
        cv.width = bmp.width; cv.height = bmp.height;
        const ctx = cv.getContext("2d");
        ctx.drawImage(bmp, 0, 0);
        const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
        let opaque = 0, sum = 0;
        for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 0) opaque++; sum += d[i] + d[i + 1] + d[i + 2]; }
        let s = "";
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return { frames, width, height, size: bytes.length, b64: btoa(s), decoded: [bmp.width, bmp.height], opaque: opaque / (d.length / 4), mean: sum / (d.length / 4 * 3), corner: d[3] };
      },
      get gifSession() { return gifSession; },
      setFixed(v) { state.fixed = v; },
      /** 自动化：模型的调试输出（0 合成 / 1 主体遮罩 / 2 文字遮罩 / 3 背景 / 4 线描墨线 / 5 主体采样坐标 / 6 描金边 / 7 扫光）。 */
      setModelDebug(n) { state.fixed = Object.assign({ yaw: 0, pitch: 0, dist: 0, scale: 0, w: 0, h: 0 }, state.fixed || {}, { modelDebug: n }); },
      /** 自动化：直接改特效 / 视差参数（等同拖滑杆），可传 { effect, foil, line, sweep, spark, bloom, subjectDepth, backgroundDepth, subjectScale, safeScale, safeX, safeY }。 */
      setModelParams(o) {
        const p = state.model.params;
        if (o.effect != null) { p.effect = o.effect; p.foil = MODEL_FX.get(o.effect).intensity; }
        for (const k of ["foil", "line", "sweep", "spark", "bloom"]) if (o[k] != null) p[k] = +o[k];
        if (o.subjectDepth != null) p.parallax.subjectDepth = +o.subjectDepth;
        if (o.backgroundDepth != null) p.parallax.backgroundDepth = +o.backgroundDepth;
        if (o.subjectScale != null) p.parallax.subjectScale = +o.subjectScale;
        if (o.safeScale != null) p.safeArea.scale = +o.safeScale;
        if (o.safeX != null) p.safeArea.offset[0] = +o.safeX;
        if (o.safeY != null) p.safeArea.offset[1] = +o.safeY;
        syncModelSliders();
        applyModelParams();
      },
      /** 自动化：「下载模型」产出的 ZIP（base64），不触发下载。 */
      async modelZip() {
        const zip = await modelArchive(state.model.built, browserDeflate);
        let s = "";
        for (let i = 0; i < zip.length; i += 0x8000) s += String.fromCharCode.apply(null, zip.subarray(i, i + 0x8000));
        return btoa(s);
      },
      /** 用 .blend 默认透视相机在 2D 画布上渲染一帧（真值对照用）。 */
      renderBlendCamera(truth) {
        sizeCanvas();
        const v = viewFromCamera(blendCamera(renderer2d.canvas.width / renderer2d.canvas.height), renderer2d.canvas.height);
        v.truth = !!truth;
        v.maskMode = state.fixed && state.fixed.maskMode != null ? state.fixed.maskMode : undefined;
        renderer2d.render(v);
      },
      readPixels() { return renderer2d.readPixels(); },
    };

    const presetId = q.get("preset");
    const p = PRESETS.find((x) => x.id === presetId) || (presetId === BLANK.id ? BLANK : null);
    if (p) {
      const jobs = [loadPreset(p, "a")];
      if (state.mode === "dual") jobs.push(loadPreset(PRESETS.find((x) => x.id === q.get("b")) || partnerOf(p), "b"));
      Promise.all(jobs).then(generate).catch((e) => showPlaceholder(e.message));
    } else if (q.get("auto")) {
      selectPreset(PRESETS[0]);
    }
    if (state.mode === "model") {
      if (q.get("fx")) { state.model.params.effect = MODEL_FX.get(q.get("fx")).id; state.model.params.foil = MODEL_FX.get(q.get("fx")).intensity; syncModelSliders(); }
      const modelId = q.get("model") || (q.get("sample") ? "model-sample" : "");
      if (modelId) loadPrebuilt(modelId);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
