/* app.js — 页面交互：双来源图片（内置素材 / 用户上传）、镭射效果、发光/辉光/曝光、2D 预览 / 3D 自由视角、PNG 导出；
 * 全息模型：四张图 → 模型（card.glb + layers/*.png + model.json），用最小的角色 / 图层绑定渲染器查看。 */
import { CardViewer, blendCamera, viewFromCamera } from "./view3d.js";
import { buildModel, parseGlb, modelArchive } from "../pipeline/core.mjs";

(function () {
  "use strict";
  const core = window.HoloCore;
  const { HoloRenderer, orthoView, eyeFromAngles } = window.HoloRender;
  const VERSION = "v0.2.0";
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
    { id: "Hakimi", name: "哈基米", file: "哈基米.png" },
  ];
  const ASSET = "assets/presets/";
  const MAX_SAMPLE_SIDE = 4096; // 贴图分辨率上限（性能护栏）
  const EYE_DIST = 6; // 2D 预览虚拟视点到卡片中心的距离（卡片半宽 = 1）
  const MODEL_EYE_DIST = 14; // 全息模型（卡高 9.45）2D 预览的虚拟视点距离
  const MAX_DPR = 2;
  const EXPORT = { w: 1620, h: 2880 }; // 下载 PNG 的画幅
  const LAYER_LABEL = { background: "背景", subject: "主体", text: "文字", lineart: "线描图" };
  const SAMPLE_DIR = "assets/model-sample/source/";

  const $ = (id) => document.getElementById(id);
  const state = {
    a: null, b: null, aLabel: "", bLabel: "",
    mode: "dual", // 大类：dual 双卡切换（A/B 两张图随视角换图）| single 单卡镭射（一张图 + 镭射效果）| model 全息模型（四张图 → 分层景深卡模型）
    model: { inputs: { background: null, subject: null, text: null, lineart: null }, built: null, error: null },
    effect: "twin", background: "dark", sway: "auto", fit: "stretch",
    emission: core.EFFECTS.twin.emission, base: core.EFFECTS.glass.base, glare: 1, exposure: 0,
    activePreset: null,
    viewMode: "2d",
    yaw: 0, pitch: 0, tYaw: 0, tPitch: 0, pointerInside: false, t0: 0,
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
    document.querySelectorAll(".preset").forEach((el) => {
      const id = el.dataset.id;
      el.classList.toggle("active", state.a && state.a.presetId === id);
      el.querySelector('[data-slot="a"]').hidden = !(state.a && state.a.presetId === id);
      el.querySelector('[data-slot="b"]').hidden = !(state.mode === "dual" && state.b && state.b.presetId === id);
    });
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
      modelDebug: f && f.modelDebug ? f.modelDebug : 0, // 自动化：模型调试输出（1 主体遮罩 / 2 文字遮罩 / 3 背景 / 4 线描墨线）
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
    let ty = 0, tp = 0;
    if (state.sway === "fixed") { /* 正视 */ }
    else if (state.sway === "pointer" || state.pointerInside) { ty = state.tYaw; tp = state.tPitch; }
    else { ty = 0.42 * Math.sin(t * 0.9); tp = 0.16 * Math.sin(t * 0.63 + 1.0); }
    state.yaw += (ty - state.yaw) * 0.18;
    state.pitch += (tp - state.pitch) * 0.18;
    draw2d();
  }

  function startLoop() {
    if (!raf && !state.fixed && state.viewMode === "2d") raf = requestAnimationFrame(tick);
  }

  function generate() {
    if (glError) { showPlaceholder(glError); return; }
    if (state.mode === "model") return buildModelNow();
    if (!state.a) { showPlaceholder("请选择内置素材或上传图片"); return; }
    $("placeholder").hidden = true;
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
    $("preview").hidden = state.viewMode !== "2d";
    startLoop();
    if (autoView3d) { autoView3d = false; setViewMode("3d"); }
  }

  function showPlaceholder(msg) {
    $("placeholder").hidden = false;
    $("placeholder").textContent = msg;
    $("preview").hidden = true;
    $("downloadBtn").disabled = true;
    $("downloadModelBtn").disabled = true;
    $("statEffect").textContent = $("statSize").textContent = $("statImages").textContent = $("statTime").textContent = "—";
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

  // ---------- 全息模型：四张图 → 模型三件套 ----------
  const modelView = (built) => ({ primitives: parseGlb(built.glb).primitives, layers: built.layers, modelJson: built.modelJson });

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
      const manifest = { id: "holo-model", title: "全息卡模型", source: { background: "背景.png", subject: "主体.png", text: { file: "文字.png", convert: $("textConvert").value } } };
      const built = buildModel(M.inputs, manifest); // 尺寸不一致 / 主体是假抠图 / 线描图不是白底墨线 → 这里抛错，不产出坏卡
      const view = modelView(built);
      M.built = built; M.error = null;
      renderer2d.setModel(view);
      if (viewer) viewer.setModel(view);
      $("modelNote").textContent = built.notes.join("；");
      $("placeholder").hidden = true;
      if (state.viewMode === "2d") draw2d();
      else if (viewer) viewer._renderOnce();
      const c = state.viewMode === "2d" ? $("preview") : viewer.canvas;
      $("statEffect").textContent = "模型 全息卡";
      $("statSize").textContent = `画布 ${c.width}×${c.height}`;
      $("statImages").textContent = `图层 ${built.modelJson.size.join("×")} · 4 张`;
      $("statTime").textContent = `${(performance.now() - t0).toFixed(0)} ms`;
      $("downloadBtn").disabled = false;
      $("downloadModelBtn").disabled = false;
      $("preview").hidden = state.viewMode !== "2d";
      startLoop();
      if (autoView3d) { autoView3d = false; setViewMode("3d"); }
    } catch (e) {
      M.built = null; M.error = e.message;
      if (renderer2d) renderer2d.clearModel();
      if (viewer) viewer.clearModel();
      $("modelNote").textContent = "";
      showPlaceholder("构建失败：" + e.message);
    }
  }

  async function loadSampleModel() {
    try {
      const files = ["背景.png", "主体.png", "文字.png"];
      const imgs = await Promise.all(files.map((f) => loadLayer(SAMPLE_DIR + f)));
      ["background", "subject", "text"].forEach((n, i) => setLayer(n, imgs[i], files[i] + " · 示例", SAMPLE_DIR + files[i]));
      setLayer("lineart", null);
      $("textConvert").value = "luminanceAlpha";
      await generate();
    } catch (e) { showPlaceholder(e.message); }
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
    triggerDownload(url, `holo-model-${built.modelJson.size.join("x")}.zip`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------- 大类：双卡切换 / 单卡镭射 / 全息模型 ----------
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
      // 模型与镭射卡共用一个渲染器：切到模型时把已构建的模型装上去，没有就清空
      if (state.model.built) { const v = modelView(state.model.built); if (renderer2d) renderer2d.setModel(v); if (viewer) viewer.setModel(v); }
      else { if (renderer2d) renderer2d.clearModel(); if (viewer) viewer.clearModel(); showPlaceholder("请上传背景、主体、文字三张图，或载入示例"); }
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
    const ready = isModel ? !!state.model.built : !!state.a;
    $("view3dBar").hidden = !is3d;
    if (is3d) {
      cancelAnimationFrame(raf); raf = 0;
      $("preview").hidden = true;
      $("view3d").hidden = false;
      if (glError) { $("placeholder").hidden = false; return; }
      if (!viewer) {
        try {
          viewer = new CardViewer($("view3d"));
          viewer.setEffect(state.effect);
          viewer.setParams(params());
          if (isModel) { if (state.model.built) viewer.setModel(modelView(state.model.built)); }
          else { if (state.a) viewer.setImage("a", state.a); if (state.b) viewer.setImage("b", state.b); }
        } catch (e) { glError = e.message; showPlaceholder(glError); return; }
      }
      viewer.setActive(true);
      viewer.setAutoRotate($("autoRotate").checked);
      if (ready) $("placeholder").hidden = true; else $("placeholder").hidden = false;
    } else {
      if (viewer) viewer.setActive(false);
      $("view3d").hidden = true;
      if (renderer2d && renderer2d.hasContent()) { $("placeholder").hidden = true; $("preview").hidden = false; draw2d(); startLoop(); }
      else { $("preview").hidden = true; $("placeholder").hidden = false; }
    }
  }

  // ---------- 素材 / 上传 ----------
  function buildPresets() {
    const grid = $("presetGrid");
    for (const p of PRESETS) {
      const btn = document.createElement("button");
      btn.className = "preset"; btn.dataset.id = p.id; btn.type = "button";
      btn.innerHTML = `<img src="${ASSET + p.file}" alt="${p.name}" loading="lazy"><span>${p.name}</span><i class="tag" data-slot="a" hidden>A</i><i class="tag b" data-slot="b" hidden>B</i>`;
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
  }

  async function loadPreset(p, kind) {
    const img = await loadImage(ASSET + p.file);
    img.presetId = p.id;
    setSlot(kind, img, p.name + " · 内置", ASSET + p.file, p.id);
    if (kind === "a") state.activePreset = p.id;
  }

  async function selectPreset(p) {
    try {
      await loadPreset(p, "a");
      if (state.mode === "dual") await loadPreset(PRESETS[(PRESETS.indexOf(p) + 1) % PRESETS.length], "b");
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

  /** 全息模型的图层槽位：上传后登记，凑齐背景 / 主体 / 文字就构建。 */
  function bindLayerUpload(name) {
    $(name + "File").addEventListener("change", async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      try {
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
    $("sampleModelBtn").addEventListener("click", loadSampleModel);
    $("buildModelBtn").addEventListener("click", generate);
    $("downloadModelBtn").addEventListener("click", downloadModel);
    $("textConvert").addEventListener("change", generate);
    $("modelBackground").addEventListener("change", (e) => { state.background = e.target.value; $("background").value = state.background; applyParams(); draw2d(); });
    document.querySelectorAll("#viewToggle .seg-btn").forEach((b) => b.addEventListener("click", () => setViewMode(b.dataset.view)));
    document.querySelectorAll("#modeToggle .seg-btn").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
    $("resetViewBtn").addEventListener("click", () => viewer && viewer.resetView());
    $("autoRotate").addEventListener("change", (e) => viewer && viewer.setAutoRotate(e.target.checked));

    try {
      renderer2d = new HoloRenderer($("preview"));
    } catch (e) { glError = e.message; showPlaceholder(glError); }
    applyEffect(true);

    $("effect").addEventListener("change", (e) => { state.effect = e.target.value; applyEffect(true); generate(); });
    $("background").addEventListener("change", (e) => { state.background = e.target.value; $("modelBackground").value = state.background; applyParams(); draw2d(); });
    $("sway").addEventListener("change", (e) => { state.sway = e.target.value; });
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
    wrap.addEventListener("pointermove", (e) => {
      const r = wrap.getBoundingClientRect();
      state.tYaw = ((e.clientX - r.left) / r.width * 2 - 1) * 0.5;
      state.tPitch = (1 - (e.clientY - r.top) / r.height * 2) * 0.35;
      state.pointerInside = true;
    });
    wrap.addEventListener("pointerleave", () => { state.pointerInside = false; });
    window.addEventListener("resize", () => { if (state.viewMode === "2d") draw2d(); });

    // URL 参数（分享 / 自动化）: ?mode=dual|single&preset=Claude&b=DeepSeek&effect=twin|dense|glass&background=dark&sway=auto&emission=4.5&glare=1&exposure=0&view=3d&auto=1
    const q = new URLSearchParams(location.search);
    if (q.get("effect") && core.EFFECTS[q.get("effect")]) { state.effect = q.get("effect"); $("effect").value = state.effect; }
    if (q.get("background")) { state.background = q.get("background"); $("background").value = state.background; }
    if (q.get("sway")) { state.sway = q.get("sway"); $("sway").value = state.sway; }
    // 系统开启「减少动态效果」且用户没显式指定时，默认固定正视（不做自动摆动）
    else if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { state.sway = "fixed"; $("sway").value = "fixed"; }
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
      generate, setViewMode, setMode, draw2d, view2d, buildModelNow, loadSampleModel,
      setFixed(v) { state.fixed = v; },
      /** 自动化：模型的调试输出（0 合成 / 1 主体遮罩 / 2 文字遮罩 / 3 背景 / 4 线描墨线）。 */
      setModelDebug(n) { state.fixed = Object.assign({ yaw: 0, pitch: 0, dist: 0, scale: 0, w: 0, h: 0 }, state.fixed || {}, { modelDebug: n }); },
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
    const p = PRESETS.find((x) => x.id === presetId);
    if (p) {
      const jobs = [loadPreset(p, "a")];
      if (state.mode === "dual") jobs.push(loadPreset(PRESETS.find((x) => x.id === q.get("b")) || PRESETS[(PRESETS.indexOf(p) + 1) % PRESETS.length], "b"));
      Promise.all(jobs).then(generate).catch((e) => showPlaceholder(e.message));
    } else if (q.get("auto")) {
      selectPreset(PRESETS[0]);
    }
    if (state.mode === "model" && q.get("sample")) loadSampleModel();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
