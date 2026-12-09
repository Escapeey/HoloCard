/*
 * modelfx.js — 全息卡片的特效层：数据驱动的箔面场 / 色带 / 混合 / 闪光（扫光、描金边、闪星、箔闪点），编译成 GLSL。
 *
 * 借鉴 holo-card-studio 的 effect.json 方案（只读参考，未拷贝其代码）：经典镭射 / 粉钻 / 翡翠极光 / 古金四个预置的参数取自它的 effect.json，
 * 另有两个自写预置（冰晶 / 星云）。模型本身不含「怎么闪」的信息 —— 特效只按「表面角色」（front / edge / gold）和「图层名」绑定。
 *
 * 坐标：卡面 uv 与视线都是 y 向上（与卡空间一致）；GLB 的 TEXCOORD_0 是 v=0 在顶边，着色器里先翻成 y 向上再算视差与箔面，采样纹理时翻回去。
 * 合成在显示空间做（箔面的混合模式定义在显示值上），最后转回线性交给视图变换；特效强度为 0 时画面与无特效时逐像素相同。
 */
(function (root) {
  "use strict";

  const hex = (c) => (typeof c === "string"
    ? [0, 2, 4].map((i) => parseInt(c.replace("#", "").slice(i, i + 2), 16) / 255)
    : c.slice());
  const f = (n) => { let s = (+n).toFixed(4).replace(/0+$/, ""); if (s.endsWith(".")) s += "0"; return s === "-0.0" ? "0.0" : s; };
  const v2 = (a) => `vec2(${f(a[0])}, ${f(a[1])})`;
  const v3 = (a) => `vec3(${f(a[0])}, ${f(a[1])}, ${f(a[2])})`;

  // ------------------------------------------------------------------
  // 预置
  // ------------------------------------------------------------------
  const EFFECTS = [
    { id: "none", name: "无特效", intensity: 0, glints: [] },

    {
      id: "classic-holo", name: "经典镭射", intensity: 0.65,
      field: { type: "wave", direction: [0.848, -0.53], frequency: 0.55, warp: { amount: 7, scale: 1.5 }, viewShift: 2.4 },
      phase: { stretch: 0.8, noiseScale: 5, noiseAmount: 0.12, offset: 0 },
      ramp: [[0, [1, 0.32, 0.62]], [0.35, [1, 0.85, 0.32]], [0.7, [0.22, 0.62, 1]], [1, [1, 1, 1]]],
      blend: "overlay",
      opacity: { subject: 0.28, background: 0.36 },
      text: { mode: "print" },
      glints: [
        { type: "sweep", dir: [0.83, 0.35], viewShift: [1.8, 0.9], sharpness: 12, gain: 0.28, tint: "foil" },
        { type: "lineGlow", color: [1, 0.86, 0.55], range: [0.06, 0.25], gain: 0.7, follows: "sweep" },
        { type: "sparkle", color: [0.66, 0.86, 1], density: 105, threshold: 0.9, gain: 0.65, maskSubject: 0.7 },
      ],
      edge: { base: [0.55, 0.34, 0.1], foilMix: 0.65, foilMixGain: 0.2, shade: [0.8, 0.14], source: "field" },
      gold: hex("#bfa26b"),
      bloom: { strength: 0.18, radius: 0.35, threshold: 1 },
    },

    {
      id: "pink-diamond", name: "粉钻", intensity: 0.65,
      field: { type: "ripple", center: [0.5, 0.42], frequency: 0.9, warp: { amount: 6, scale: 2 }, viewShift: 1.5 },
      phase: { stretch: 0.6, noiseScale: 3.5, noiseAmount: 0.2, offset: 0 },
      ramp: [[0, "#ffd9ea"], [0.28, "#fff6f9"], [0.55, "#f6b4d4"], [0.8, "#d9c4ff"], [1, "#ffe9c9"]].map(([t, c]) => [t, hex(c)]),
      blend: "softLight",
      opacity: { subject: 0.32, background: 0.42 },
      text: { mode: "foil", foil: 0.45 },
      glints: [
        { type: "sweep", dir: [0.6, 0.8], viewShift: [1.4, 1.1], sharpness: 18, gain: 0.2, tint: [1, 1, 1] },
        { type: "lineGlow", color: [1, 0.9, 0.8], range: [0.05, 0.22], gain: 0.6, follows: "sweep" },
        { type: "sparkle", color: [1, 1, 1], density: 150, threshold: 0.84, gain: 0.8, maskSubject: 0.4 },
      ],
      edge: { base: hex("#804d5c"), foilMix: 0.7, foilMixGain: 0.15, shade: [0.85, 0.18], source: "foil" },
      gold: hex("#d8b7a0"),
      bloom: { strength: 0.2, radius: 0.4, threshold: 0.95 },
    },

    {
      id: "emerald-aurora", name: "翡翠极光", intensity: 0.65,
      field: { type: "noise", frequency: 1.6, warp: { amount: 0, scale: 1 }, viewShift: 2.2 },
      phase: { stretch: 1.6, noiseScale: 6, noiseAmount: 0.1, offset: 0 },
      ramp: [[0, "#0b6b4f"], [0.3, "#39e6a5"], [0.6, "#b8f5d0"], [0.82, "#f3d27a"], [1, "#fff7d6"]].map(([t, c]) => [t, hex(c)]),
      blend: "overlay",
      opacity: { subject: 0.3, background: 0.4 },
      text: { mode: "foil", foil: 0.5 },
      glints: [
        { type: "sweep", dir: [-0.7, 0.7], viewShift: [1.6, 0.8], sharpness: 10, gain: 0.24, tint: "foil" },
        { type: "lineGlow", color: [1, 0.9, 0.6], range: [0.06, 0.25], gain: 0.8, follows: "sweep" },
        { type: "sparkle", color: hex("#d9ffe8"), density: 90, threshold: 0.9, gain: 0.7, maskSubject: 0.6 },
      ],
      edge: { base: hex("#0d4d33"), foilMix: 0.7, foilMixGain: 0.2, shade: [0.85, 0.16], source: "field" },
      gold: hex("#d8c27a"),
      bloom: { strength: 0.22, radius: 0.42, threshold: 0.95 },
    },

    {
      id: "antique-gold", name: "古金", intensity: 0.65,
      field: { type: "ripple", center: [0.5, 0.5], frequency: 0.5, warp: { amount: 12, scale: 1.8 }, viewShift: 1.2 },
      phase: { stretch: 0.7, noiseScale: 2.5, noiseAmount: 0.3, offset: 0 },
      ramp: [[0, "#5a3a12"], [0.3, "#c98a2e"], [0.6, "#f6e3a1"], [0.85, "#b5781f"], [1, "#3d2408"]].map(([t, c]) => [t, hex(c)]),
      blend: "softLight",
      opacity: { subject: 0.3, background: 0.38 },
      text: { mode: "print" },
      glints: [
        { type: "sweep", dir: [0.94, -0.34], viewShift: [1.2, 0.6], sharpness: 6, gain: 0.2, tint: "foil" },
        { type: "lineGlow", color: [1, 0.88, 0.62], range: [0.06, 0.25], gain: 0.6, follows: "sweep" },
      ],
      edge: { base: hex("#52330f"), foilMix: 0.6, foilMixGain: 0.1, shade: [0.9, 0.12], source: "foil" },
      gold: hex("#c9a24a"),
      bloom: { strength: 0.14, radius: 0.35, threshold: 1 },
    },

    // ---- 自写预置 ----
    {
      id: "ice-crystal", name: "冰晶", intensity: 0.65,
      field: { type: "voronoi", frequency: 7, randomness: 0.9, aspect: 1.5, warp: { amount: 0, scale: 1 }, viewShift: 0.5 },
      phase: { stretch: 1.0, noiseScale: 4, noiseAmount: 0.08, offset: 0 },
      ramp: [[0, "#06182c"], [0.5, "#1f6fb0"], [0.8, "#9fdcff"], [0.93, "#ffffff"], [1, "#3aa0e8"]].map(([t, c]) => [t, hex(c)]),
      blend: "screen",
      opacity: { subject: 0.16, background: 0.3 },
      text: { mode: "foil", foil: 0.4 },
      glints: [
        { type: "sweep", dir: [0.5, 0.87], viewShift: [1.5, 1.0], sharpness: 16, gain: 0.18, tint: [1, 1, 1] },
        { type: "lineGlow", color: [0.85, 0.97, 1], range: [0.05, 0.22], gain: 0.8, follows: "sweep" },
        { type: "foilSpark", density: 60, aspect: 1.5, width: 0.1, viewShift: 1.8, drift: 0.05, core: 0.22, halo: 0.45, gain: 0.8, haloGain: 0.8, color: [1, 1, 1], haloTint: "foil", gate: 0.2, seed: [0.13, 0.71] },
      ],
      edge: { base: hex("#123a5c"), foilMix: 0.6, foilMixGain: 0.2, shade: [0.85, 0.16], source: "field" },
      gold: hex("#9fd0ee"),
      bloom: { strength: 0.22, radius: 0.4, threshold: 0.95 },
    },

    {
      id: "nebula", name: "星云", intensity: 0.65,
      field: { type: "noise", frequency: 1.1, warp: { amount: 3, scale: 1.2 }, viewShift: 1.6 },
      phase: { stretch: 1.3, noiseScale: 4.5, noiseAmount: 0.16, offset: 0 },
      ramp: [[0, "#1a0b3a"], [0.3, "#7a3cff"], [0.55, "#ff5fa8"], [0.8, "#ffb36b"], [1, "#fff1d6"]].map(([t, c]) => [t, hex(c)]),
      blend: "softLight",
      opacity: { subject: 0.26, background: 0.44 },
      text: { mode: "foil", foil: 0.5 },
      glints: [
        { type: "sweep", dir: [-0.5, 0.86], viewShift: [1.3, 0.9], sharpness: 14, gain: 0.2, tint: "foil" },
        { type: "lineGlow", color: [1, 0.82, 0.9], range: [0.06, 0.25], gain: 0.8, follows: "sweep" },
        { type: "sparkle", color: [1, 0.96, 0.76], density: 170, threshold: 0.86, gain: 0.85, maskSubject: 0.35 },
      ],
      edge: { base: hex("#2a1458"), foilMix: 0.7, foilMixGain: 0.2, shade: [0.85, 0.16], source: "field" },
      gold: hex("#d9b8ff"),
      bloom: { strength: 0.24, radius: 0.42, threshold: 0.95 },
    },
  ];
  const get = (id) => EFFECTS.find((e) => e.id === id) || EFFECTS[0];

  // ------------------------------------------------------------------
  // GLSL
  // ------------------------------------------------------------------
  const VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
uniform mat4 uViewProj;
out vec3 vPos;
out vec3 vNormal;
out vec2 vUv;
void main() {
  vPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

  const HEAD = `#version 300 es
precision highp float;
uniform float uTime;
uniform float uFoil;
uniform float uLineGain;
uniform float uSweepGain;
uniform float uSparkGain;
uniform vec3 uParallax; // subjectScale, subjectDepth, backgroundDepth
uniform vec3 uSafe;     // safeScale, safeOffset.xy
uniform vec3 uEye;
uniform int uOrtho;
uniform vec3 uViewDir;
uniform int uDebug;
in vec3 vPos;
in vec3 vNormal;
in vec2 vUv;
out vec4 outColor;
`;

  const COMMON = `
float hash21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float inside(vec2 p) { return step(0.0, p.x) * step(0.0, p.y) * step(p.x, 1.0) * step(p.y, 1.0); }
// 2.5D 视差：景深不是几何做出来的，是按视角对每层做 UV 偏移
vec2 parallax(vec2 p, float s, float d, vec3 view) { return (p - 0.5) * s + 0.5 + view.xy / max(abs(view.z), 0.35) * d * 0.14; }
vec3 toDisp(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
float toDisp(float c) { return pow(max(c, 0.0), 1.0 / 2.2); }
vec3 toLin(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
vec3 viewVec() { return uOrtho == 1 ? uViewDir : normalize(uEye - vPos); }
`;

  function rampGLSL(stops) {
    const out = ["vec3 ramp(float t) {", "  t = fract(t);"];
    stops.forEach(([t, c], i) => {
      if (i === stops.length - 1) return;
      const [t1, c1] = stops[i + 1];
      const seg = `mix(${v3(hex(c))}, ${v3(hex(c1))}, (t - ${f(t)}) / ${f(t1 - t)})`;
      out.push(i === stops.length - 2 ? `  return ${seg};` : `  if (t < ${f(t1)}) return ${seg};`);
    });
    out.push("}");
    return out.join("\n");
  }

  // 箔面场：p 为卡面 uv（y 向上），随视角平移（viewShift）
  function fieldGLSL(fd) {
    const a = `vec2 a = p + view.xy * ${f(fd.viewShift)};`;
    const w = `${f(fd.warp.amount)} * vnoise(a * ${f(fd.warp.scale)})`;
    if (fd.type === "wave") return `float field(vec2 p, vec3 view) {\n  ${a}\n  return 0.5 + 0.5 * sin(dot(a, ${v2(fd.direction)}) * 6.2831853 * ${f(fd.frequency)} + ${w});\n}`;
    if (fd.type === "ripple") return `float field(vec2 p, vec3 view) {\n  ${a}\n  return 0.5 + 0.5 * sin(length(a - ${v2(fd.center)}) * 6.2831853 * ${f(fd.frequency)} + ${w});\n}`;
    if (fd.type === "voronoi") {
      return `float field(vec2 p, vec3 view) {
  ${a}
  vec2 q = a * ${f(fd.frequency)} * vec2(1.0, ${f(fd.aspect)});
  vec2 id = floor(q), fr = fract(q);
  float d = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = mix(vec2(0.5), vec2(hash21(id + g), hash21(id + g + 43.3)), ${f(fd.randomness)});
    d = min(d, length(g + o - fr));
  }
  return clamp(d / 0.7071, 0.0, 1.0);
}`;
    }
    // noise：缓慢流动的极光场（uTime 漂移）
    return `float field(vec2 p, vec3 view) {
  ${a}
  vec2 q = a * ${f(fd.frequency)} * 3.0 + vec2(uTime * 0.05, uTime * 0.032);
  q += ${f(fd.warp.amount)} * 0.15 * vec2(vnoise(a * ${f(fd.warp.scale)}), vnoise(a * ${f(fd.warp.scale)} + 7.31));
  return clamp((vnoise(q) + 0.5 * vnoise(q * 2.17 + 3.7)) / 1.5, 0.0, 1.0);
}`;
  }

  const BLEND_GLSL = {
    overlay: "vec3 blendOp(vec3 b, vec3 f) { return mix(2.0 * b * f, 1.0 - 2.0 * (1.0 - b) * (1.0 - f), step(vec3(0.5), b)); }",
    screen: "vec3 blendOp(vec3 b, vec3 f) { return 1.0 - (1.0 - b) * (1.0 - f); }",
    softLight: "vec3 blendOp(vec3 b, vec3 f) { vec3 lo = b - (1.0 - 2.0 * f) * b * (1.0 - b); vec3 hi = b + (2.0 * f - 1.0) * (sqrt(max(b, vec3(0.0))) - b); return mix(lo, hi, step(vec3(0.5), f)); }",
    replace: "vec3 blendOp(vec3 b, vec3 f) { return f; }",
    lumaOver: "vec3 blendOp(vec3 b, vec3 f) { return mix(b, f, clamp(max(max(f.r, f.g), f.b), 0.0, 1.0)); }",
  };

  // 闪星：背景空间的哈希星点，随时间与视角闪烁
  function starGLSL(name, g) {
    return `float ${name}(vec2 p, vec3 view) {
  vec2 q = p * ${f(g.density)}, id = floor(q), fr = fract(q);
  float first = 9.0, second = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = vec2(hash21(id + g), hash21(id + g + 43.3));
    float d = length(g + o - fr);
    if (d < first) { second = first; first = d; } else second = min(second, d);
  }
  float edge = 1.0 - smoothstep(0.01, 0.035, second - first);
  float sparse = step(${f(g.threshold)}, hash21(id + 8.8));
  float twinkle = pow(0.5 + 0.5 * sin(uTime * 1.8 + hash21(id) * 30.0 + view.x * 27.0 + view.y * 21.0), 6.0);
  return edge * sparse * twinkle;
}`;
  }

  // 箔闪点：锁在卡面上的随机晶格，随视角换「哪一批格子亮」；白热核心 + 取箔色的光晕，箔暗处归零
  function foilSparkGLSL(name, g) {
    const halo = g.haloTint === "foil" ? "foil" : v3(g.haloTint);
    return `vec3 ${name}(vec2 p, vec3 foil, vec3 view) {
  vec2 q = (p + view.xy * ${f(g.drift)} + ${v2(g.seed)}) * ${f(g.density)} * vec2(1.0, ${f(g.aspect)});
  vec2 id = floor(q), fr = fract(q), cid = id;
  float d = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = vec2(hash21(id + g + ${v2(g.seed)}), hash21(id + g + 43.3 + ${v2(g.seed)}));
    float nd = length(g + o - fr);
    if (nd < d) { d = nd; cid = id + g; }
  }
  float pp = 1.0 - abs(mod(hash21(cid + 17.31) * 2.0 + view.x * ${f(g.viewShift)}, 2.0) - 1.0);
  float sel = smoothstep(${f(1 - 2 * g.width)}, 1.0, pp);
  float core = 1.0 - smoothstep(0.0, ${f(g.core)}, d);
  float hal = 1.0 - smoothstep(0.0, ${f(g.halo)}, d);
  float gate = mix(${f(g.gate)}, 1.0, min(dot(foil, vec3(0.2126, 0.7152, 0.0722)) * 3.0, 1.0));
  return (${v3(g.color)} * core * ${f(g.gain)} + ${halo} * hal * ${f(g.haloGain)}) * sel * gate;
}`;
  }

  function frontFrag(e) {
    const fx = e.id !== "none";
    const sweeps = e.glints.filter((g) => g.type === "sweep");
    const lines = e.glints.filter((g) => g.type === "lineGlow");
    const stars = e.glints.filter((g) => g.type === "sparkle");
    const sparks = e.glints.filter((g) => g.type === "foilSpark");
    const parts = [HEAD, "uniform sampler2D tBackground;\nuniform sampler2D tSubject;\nuniform sampler2D tText;\nuniform sampler2D tLine;", COMMON];
    if (fx) {
      parts.push(rampGLSL(e.ramp), fieldGLSL(e.field), BLEND_GLSL[e.blend]);
      stars.forEach((g, i) => parts.push(starGLSL(`star${i}`, g)));
      sparks.forEach((g, i) => parts.push(foilSparkGLSL(`foilSpark${i}`, g)));
    }
    const body = [];
    body.push("void main() {");
    body.push("  vec3 view = viewVec();");
    body.push("  vec2 uv = vec2(vUv.x, 1.0 - vUv.y); // 卡面 uv：y 向上");
    body.push("  vec2 su = parallax(uv, uParallax.x, uParallax.y, view) * uSafe.x + uSafe.yz; // 主体、线描图共用");
    body.push("  vec2 bu = parallax(uv, 1.0, uParallax.z, view);                               // 背景");
    body.push("  vec2 suT = vec2(su.x, 1.0 - su.y), buT = vec2(bu.x, 1.0 - bu.y);               // 纹理 v=0 在顶边");
    body.push("  float inS = inside(su);");
    body.push("  vec4 sub = texture(tSubject, clamp(suT, 0.0, 1.0));");
    body.push("  sub.a *= inS;");
    body.push("  vec3 bgLin = texture(tBackground, clamp(buT, 0.0, 1.0)).rgb;");
    body.push("  vec3 bg = toDisp(bgLin);");
    if (fx) {
      body.push(`  float ph = field(uv, view) * ${f(e.phase.stretch)} + vnoise(uv * ${f(e.phase.noiseScale)}) * ${f(e.phase.noiseAmount)} + ${f(e.phase.offset)};`);
      body.push("  vec3 foil = ramp(ph);");
      sweeps.forEach((g, i) => body.push(`  float sweep${i} = pow(max(0.0, sin((dot(uv, ${v2(g.dir)}) + dot(view.xy, ${v2(g.viewShift)})) * 6.2831853)), ${f(g.sharpness)});`));
      body.push(`  bg = mix(bg, blendOp(bg, foil), uFoil * ${f(e.opacity.background)});`);
      body.push(`  vec3 subject = mix(toDisp(sub.rgb), blendOp(toDisp(sub.rgb), foil), uFoil * ${f(e.opacity.subject)});`);
      body.push("  vec3 col = mix(bg, subject, sub.a); // 主体压在背景上");
    } else {
      body.push("  vec3 col = mix(bg, toDisp(sub.rgb), sub.a); // 主体压在背景上");
    }
    // 线描图不是直接盖在卡面上的一层：它随主体采样、被主体 alpha 遮住，只作为特效（描金边）的输入；无特效时不画
    body.push("  float ink = (1.0 - texture(tLine, clamp(suT, 0.0, 1.0)).r) * inS * sub.a;");
    // 闪光：按数组顺序叠加
    let sweepIdx = 0, starIdx = 0, sparkIdx = 0, lineMask = "0.0";
    e.glints.forEach((g) => {
      if (g.type === "sweep") {
        const tint = g.tint === "foil" ? "foil" : v3(g.tint);
        body.push(`  col += ${tint} * sweep${sweepIdx} * uFoil * ${f(g.gain)} * uSweepGain;`);
        sweepIdx++;
      } else if (g.type === "lineGlow") {
        // 描金边：光带扫到主体时，轮廓才亮
        const follow = g.follows === "sweep" && sweeps.length ? `sweep${Math.min(sweepIdx, sweeps.length - 1)}` : "1.0";
        const name = `lg${lines.indexOf(g)}`;
        body.push(`  float ${name} = 1.0 - smoothstep(${f(g.range[0])}, ${f(g.range[1])}, toDisp(texture(tLine, clamp(suT, 0.0, 1.0)).r));`);
        body.push(`  ${name} *= inS * sub.a * ${follow};`);
        body.push(`  col += ${v3(g.color)} * ${name} * uFoil * ${f(g.gain)} * uLineGain;`);
        lineMask = name;
      } else if (g.type === "sparkle") {
        body.push(`  col += ${v3(g.color)} * star${starIdx}(bu, view) * uFoil * ${f(g.gain)} * uSparkGain * (1.0 - sub.a * ${f(g.maskSubject)});`);
        starIdx++;
      } else if (g.type === "foilSpark") {
        body.push(`  col += foilSpark${sparkIdx}(uv, foil, view) * uFoil * uSparkGain;`);
        sparkIdx++;
      }
    });
    // 文字：钉在卡面上（原始 uv）
    body.push("  vec4 txt = texture(tText, vUv);");
    if (!fx || e.text.mode === "print") body.push("  col = mix(col, toDisp(txt.rgb), txt.a);");
    else {
      body.push(`  vec3 tc = mix(toDisp(txt.rgb), foil, clamp(${f(e.text.foil)} * uFoil, 0.0, 1.0));`);
      body.push("  col = mix(col, tc, txt.a);");
    }
    // 调试输出（线性值）：1 主体遮罩 / 2 文字遮罩 / 3 背景 / 4 线描墨线 / 5 主体采样坐标 / 6 描金边 / 7 扫光
    body.push("  if (uDebug == 1) { outColor = vec4(vec3(sub.a), 1.0); return; }");
    body.push("  if (uDebug == 2) { outColor = vec4(vec3(txt.a), 1.0); return; }");
    body.push("  if (uDebug == 3) { outColor = vec4(bgLin, 1.0); return; }");
    body.push("  if (uDebug == 4) { outColor = vec4(vec3(ink), 1.0); return; }");
    body.push("  if (uDebug == 5) { outColor = vec4(su, inS, 1.0); return; }");
    if (fx) {
      body.push(`  if (uDebug == 6) { outColor = vec4(vec3(${lineMask}), 1.0); return; }`);
      body.push(`  if (uDebug == 7) { outColor = vec4(vec3(${sweeps.length ? "sweep0" : "0.0"}), 1.0); return; }`);
    }
    body.push("  outColor = vec4(toLin(col), 1.0);");
    body.push("}");
    parts.push(body.join("\n"));
    return parts.join("\n");
  }

  // 侧边 / 外圈压边 / 金线 / 背面
  function roleFrag(e) {
    const fx = e.id !== "none";
    const parts = [HEAD, "uniform int uRole; // 1 侧边 / 外圈压边 / 2 背面 / 3 金线", COMMON];
    if (fx) parts.push(rampGLSL(e.ramp), fieldGLSL(e.field));
    const body = ["void main() {", "  vec3 view = viewVec();", "  float lit = 0.55 + 0.45 * abs(dot(normalize(vNormal), view));", "  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);", "  vec3 col;"];
    if (!fx) {
      body.push("  if (uRole == 1) col = vec3(0.55, 0.34, 0.10);");
      body.push("  else if (uRole == 3) col = vec3(0.52, 0.36, 0.15);");
      body.push("  else col = vec3(0.025, 0.042, 0.064);");
      body.push("  outColor = vec4(col * lit, 1.0);");
    } else {
      const src = e.edge.source === "field"
        ? `ramp(field(uv, view))`
        : `ramp(field(uv, view) * ${f(e.phase.stretch)} + vnoise(uv * ${f(e.phase.noiseScale)}) * ${f(e.phase.noiseAmount)} + ${f(e.phase.offset)})`;
      body.push("  vec3 neutral = uRole == 1 ? vec3(0.55, 0.34, 0.10) : (uRole == 3 ? vec3(0.52, 0.36, 0.15) : vec3(0.025, 0.042, 0.064)); // 无特效时的角色色（线性）");
      body.push(`  if (uRole == 1) col = mix(${v3(e.edge.base)}, ${src}, clamp(${f(e.edge.foilMix)} + uFoil * ${f(e.edge.foilMixGain)}, 0.0, 1.0)) * ${f(e.edge.shade[0])} + ${f(e.edge.shade[1])};`);
      body.push(`  else if (uRole == 3) col = ${v3(e.gold)};`);
      body.push("  else col = toDisp(neutral);");
      // 特效强度为 0 时逐像素等于无特效；达到预置默认强度时完全用特效的卡边 / 金线颜色
      body.push(`  float k = clamp(uFoil / ${f(e.intensity)}, 0.0, 1.0);`);
      body.push("  outColor = vec4(mix(neutral * lit, toLin(col * lit), k), 1.0);");
    }
    body.push("}");
    parts.push(body.join("\n"));
    return parts.join("\n");
  }

  root.HoloModelFx = { EFFECTS, get, VERT, frontFrag, roleFrag };
})(typeof self !== "undefined" ? self : this);
