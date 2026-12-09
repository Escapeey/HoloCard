/*
 * core.js — 镭射卡「着色器节点图 + 合成器」的忠实移植（纯数据 + GLSL 生成，无 DOM 依赖）
 *
 * 来源（逐节点对照，见 docs/analysis/dump_*.txt 与 docs/archive/version/v0-0-1.md）：
 *   密集镭射.blend  → EFFECTS.dense   材质「密集镭射材质」+ 合成器 眩光(Streaks)
 *   双面闪卡.blend  → EFFECTS.twin    材质「材质」/「材质.003」+ 合成器 眩光(Simple Star) → 眩光(Bloom)
 *
 * 移植自 Blender 5.2.3（e13b728c6880）源码，许可 GPL-2.0-or-later（Voronoi 部分 MIT AND GPL-2.0-or-later）；
 * AgX 视图变换取自 three.js r160（MIT）。本文件因此按 GPL-2.0-or-later 授权。
 *
 * 浏览器挂到 globalThis.HoloCore，Node 下 module.exports（供 test/validate.mjs 校验）。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.HoloCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const BLENDER_VERSION = "5.2.3 (e13b728c6880)";
  const WORLD = 0.05087608844041824; // 两个 .blend 的世界背景灰（线性）
  const LUMA = [0.2126729, 0.7151522, 0.072175]; // Blender RGB to BW（scene linear）
  const SQRT3 = 1.7320508075688772;
  const OBJECT_Z_SCALE = 1.2; // 双面闪卡两个平面的物体 Z 缩放

  // ------------------------------------------------------------------
  // 节点图参数（数值逐项抄自 dump_*.txt）
  // ------------------------------------------------------------------
  const EFFECTS = {
    dense: {
      id: "dense",
      name: "密集镭射",
      blend: "密集镭射.blend",
      blurb: "细密织纹镭射 + 宽角度双图渐变；合成器：眩光 Streaks",
      viewTransform: "agx",
      emission: 2.0, // 原理化 BSDF Emission Strength
      coat: 0.1818181872367859,
      quadHalf: [1.0, 1.8], // 平面 2.0 × 3.6（世界单位）
      faceHalf: [1.0, 1.8],
      faceRadius: 0.0,
      frame: null,
      uvRect: [0.0, 1.0, 0.0, 1.0], // u0, uRange, v0, vRange
      imageMask: {
        mapping: { loc: [0, 0, 0], rot: [0, 0, 0], scale: [29.2, 1, 1] },
        maskA: { interp: "LINEAR", stops: [[0.3309090733528137, [0, 0, 0]], [0.7709091901779175, [1, 1, 1]]] },
        maskB: { interp: "B_SPLINE", stops: [[0.15636363625526428, [1, 1, 1]], [0.8909090757369995, [0, 0, 0]]] },
      },
      laser: {
        coord: "generated",
        mapping: { loc: [0.44, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] },
        voronoi: { scale: 15.299999237060547, detail: 5.5, roughness: 1.0, lacunarity: 41.0, randomness: 0.0, normalize: true }, // 节点 Normalize = True
        rampPhase: { interp: "B_SPLINE", stops: [[0.2945454716682434, [0, 0, 0]], [0.825454592704773, [1, 1, 1]]] },
        rampColor: {
          interp: "B_SPLINE",
          stops: [
            [0.3272726833820343, [0, 0, 0]],
            [0.3886362910270691, [0.43635737895965576, 0.47913670539855957, 0.048330094665288925]],
            [0.4545455276966095, [0.17948077619075775, 1.0, 0.7118815183639526]],
            [0.5215909481048584, [0.11414389312267303, 0.15707547962665558, 0.7087786197662354]],
            [0.5918180346488953, [0, 0, 0]],
          ],
        },
        blend: { type: "MIX", fac: 0.5 },
      },
      glare: [
        { type: "STREAKS", threshold: 1.0, smoothness: 0.1, strength: 1.0, size: 0.5, streaks: 4, angle: 0.0, iterations: 3, fade: 0.9, colorModulation: 0.25, quality: "MEDIUM" },
      ],
    },
    twin: {
      id: "twin",
      name: "双面闪卡",
      blend: "双面闪卡.blend",
      blurb: "点阵彩虹环带 + 视角驱动高光闪点，约 ±2° 翻转 A/B 图；合成器：Simple Star → Bloom",
      viewTransform: "standard",
      emission: 4.5,
      coat: 1.0,
      quadHalf: [1.0, 1.53 * OBJECT_Z_SCALE], // 边框 平面.001：2.0 × 3.672
      faceHalf: [0.9791836142539978, 1.509183645248413 * OBJECT_Z_SCALE], // 卡面 平面：1.958 × 3.622
      faceRadius: 0.06828, // 物体局部坐标下的圆角半径
      frame: { half: [1.0, 1.53], radius: 0.0875, color: [0.8000229597091675, 0.6691457033157349, 0.08148020505905151] },
      uvRect: [0.010408194735646248, 0.9791836421936751, 0.00680272001773119, 0.9863945422694087],
      imageMask: {
        mapping: { loc: [-10.3, 9.09, 0], rot: [0.015707969665527344, 0.514872133731842, 0], scale: [54, -3.8, 1] },
        maskA: { interp: "LINEAR", stops: [[0.6472727656364441, [0, 0, 0]], [1.0, [1, 1, 1]]] },
        maskB: { interp: "LINEAR", stops: [[0.805454432964325, [1, 1, 1]], [1.0, [0, 0, 0]]] },
      },
      laser: {
        coord: "object",
        mapping: { loc: [6.33, -1, 0], rot: [0, 0, 0], scale: [1, 1, 1] },
        voronoi: { scale: 0.17000000178813934, detail: 0.18000000715255737, roughness: 1.0, lacunarity: 199.39999389648438, randomness: 0.0, normalize: false }, // 节点 Normalize = False
        rampPhase: { interp: "B_SPLINE", stops: [[0.09027270972728729, [0.04323015362024307, 0.04323015362024307, 0.04323015362024307]], [0.3935457766056061, [1, 1, 1]]] },
        rampColor: {
          interp: "LINEAR",
          stops: [
            [0.3269999921321869, [0, 0, 0]],
            [0.4560000002384186, [0.0, 0.03748202323913574, 1.0]],
            [0.5709999799728394, [0.04518623277544975, 1.0, 0.2746773362159729]],
            [0.625, [0.9116252064704895, 1.0, 0.05491994321346283]],
            [0.6919999718666077, [0.4153335988521576, 0.0460953563451767, 0.008743681944906712]],
            [0.8040000200271606, [0, 0, 0]],
          ],
        },
        blend: { type: "SCREEN", fac: 0.5 },
      },
      sparkle: {
        gateGain: 3.0, // HF_带亮度放大
        gateMax: 1.0, // HF_带亮度封顶
        coreRadius: 0.4, // MapRange From Max
        haloRadius: 0.65,
        a: { loc: [3.0999999046325684, 7.699999809265137, 1.2999999523162842], scale: 70.0, viewPush: 1.600000023841858, selectMin: 0.699999988079071, coreGain: 4.0, haloGain: 1.2000000476837158 },
        b: { loc: [11.399999618530273, 2.9000000953674316, 5.599999904632568], scale: 189.0, viewPush: 3.680000066757202, selectMin: 0.9399999976158142, coreGain: 1.7999999523162842, haloGain: 0.6000000238418579 },
      },
      glare: [
        { type: "SIMPLE_STAR", threshold: 1.0, smoothness: 0.1, strength: 0.2, size: 0.5, streaks: 4, angle: 0.0, iterations: 2, fade: 0.9, colorModulation: 0.25, diagonal: true, quality: "MEDIUM" },
        { type: "BLOOM", threshold: 1.0, smoothness: 0.1, strength: 0.2, size: 0.5, quality: "MEDIUM" },
      ],
    },
  };

  // ------------------------------------------------------------------
  // GLSL 生成工具
  // ------------------------------------------------------------------
  function glf(x) {
    let s = Number(x).toPrecision(9);
    if (!/[.eE]/.test(s)) s += ".0";
    return s;
  }
  function glv(a) {
    return `vec${a.length}(${a.map(glf).join(", ")})`;
  }

  /** 颜色渐变（LINEAR）：Blender BKE_colorband_evaluate 的分段线性 + 两端钳制。 */
  function genRampLinear(name, stops) {
    let s = `vec3 ${name}(float x) {\n`;
    s += `  if (x <= ${glf(stops[0][0])}) return ${glv(stops[0][1])};\n`;
    for (let i = 1; i < stops.length; i++) {
      const [pL, cL] = stops[i - 1];
      const [pR, cR] = stops[i];
      s += `  if (x < ${glf(pR)}) return mix(${glv(cL)}, ${glv(cR)}, (x - ${glf(pL)}) / ${glf(pR - pL)});\n`;
    }
    s += `  return ${glv(stops[stops.length - 1][1])};\n}\n`;
    return s;
  }

  /** 颜色渐变（B_SPLINE）：Blender 的均匀三次 B 样条；首尾段按 colorband.cc 的 left/right 补点规则。 */
  function genRampBSpline(name, stops) {
    const n = stops.length;
    const P = (i) => (i < 0 || i >= n ? null : stops[i]);
    const seg = (cond, u, p0, p1, p2, p3) =>
      `  ${cond} { u = ${u}; P0 = ${glv(p0)}; P1 = ${glv(p1)}; P2 = ${glv(p2)}; P3 = ${glv(p3)}; }\n`;
    let s = `vec3 ${name}(float x) {\n  float u; vec3 P0; vec3 P1; vec3 P2; vec3 P3;\n`;
    // a = 0：首停之前，left = 首停颜色、pos = 0
    s += seg(`if (x < ${glf(stops[0][0])})`, `clamp(x / ${glf(stops[0][0])}, 0.0, 1.0)`, stops[0][1], stops[0][1], stops[0][1], stops[1][1]);
    for (let a = 1; a < n; a++) {
      // 段 [stop[a-1], stop[a]]：P0 = a<2 ? stop[a-1] : stop[a-2]；P3 = a>=n-1 ? stop[a] : stop[a+1]
      const p0 = a < 2 ? P(a - 1) : P(a - 2);
      const p3 = a >= n - 1 ? P(a) : P(a + 1);
      const [pL] = stops[a - 1];
      const [pR] = stops[a];
      s += seg(`else if (x < ${glf(pR)})`, `(x - ${glf(pL)}) / ${glf(pR - pL)}`, p0[1], P(a - 1)[1], P(a)[1], p3[1]);
    }
    // a = n：末停之后，right = 末停颜色、pos = 1
    s += seg("else", `clamp((x - ${glf(stops[n - 1][0])}) / ${glf(1 - stops[n - 1][0])}, 0.0, 1.0)`, P(n - 2)[1], P(n - 1)[1], P(n - 1)[1], P(n - 1)[1]);
    s += "  return bspline4(P0, P1, P2, P3, u);\n}\n";
    return s;
  }

  /** EEVEE 的颜色渐变在 GPU 上是 257 宽的查找表 + 线性插值（compute_color_map_coordinate），这里逐字复现。 */
  function genRampTable(name, ramp) {
    return `vec3 ${name}(float t) {\n  float s = clamp(t, 0.0, 1.0) * 256.0;\n  float i = floor(s);\n  return mix(${ramp}(i * (1.0 / 256.0)), ${ramp}(min(i + 1.0, 256.0) * (1.0 / 256.0)), s - i);\n}\n`;
  }

  function genRamp(name, ramp) {
    const raw = ramp.interp === "B_SPLINE" ? genRampBSpline(name + "_raw", ramp.stops) : genRampLinear(name + "_raw", ramp.stops);
    return raw + genRampTable(name, name + "_raw");
  }

  // ------------------------------------------------------------------
  // 公共 GLSL：Blender 数学/矢量/沃罗诺伊/哈希/渐变
  // ------------------------------------------------------------------
  const GLSL_COMMON = `
const float SQRT3 = 1.7320508;
const vec3 LUMA = vec3(0.2126729, 0.7151522, 0.0721750);

float math_average(vec3 a) { return (a.x + a.y + a.z) * (1.0 / 3.0); }
float pingpong(float a, float b) { return (b != 0.0) ? abs(fract((a - b) / (b * 2.0)) * b * 2.0 - b) : 0.0; }
float map_range(float v, float fmin, float fmax, float tmin, float tmax) {
  float f = (fmax != fmin) ? (v - fmin) / (fmax - fmin) : 0.0;
  f = (fmax > fmin) ? clamp(f, 0.0, 1.0) : clamp(f, 1.0, 0.0);
  return tmin + f * (tmax - tmin);
}
// 映射节点 POINT：from_rotation(EulerXYZ) * (vector * scale) + location（X→Y→Z 依次旋转）
mat3 euler_xyz_to_mat3(vec3 e) {
  float ci = cos(e.x), cj = cos(e.y), ch = cos(e.z);
  float si = sin(e.x), sj = sin(e.y), sh = sin(e.z);
  float cc = ci * ch, cs = ci * sh, sc = si * ch, ss = si * sh;
  return mat3(
    vec3(cj * ch, cj * sh, -sj),
    vec3(sj * sc - cs, sj * ss + cc, cj * si),
    vec3(sj * cc + ss, sj * cs - sc, cj * ci));
}
vec3 mapping_point(vec3 v, vec3 loc, vec3 rot, vec3 scale) {
  return euler_xyz_to_mat3(rot) * (v * scale) + loc;
}
vec3 bspline4(vec3 p0, vec3 p1, vec3 p2, vec3 p3, float u) {
  float u2 = u * u, u3 = u2 * u;
  float w0 = (1.0 - 3.0 * u + 3.0 * u2 - u3) / 6.0;
  float w1 = (3.0 * u3 - 6.0 * u2 + 4.0) / 6.0;
  float w2 = (-3.0 * u3 + 3.0 * u2 + 3.0 * u + 1.0) / 6.0;
  float w3 = u3 / 6.0;
  return clamp(w0 * p0 + w1 * p1 + w2 * p2 + w3 * p3, 0.0, 1.0);
}
// Blender hash_int3_to_vec3（PCG3D）：int32 回绕语义用 uint 逐位复现，>> 16 为算术右移
uvec3 sar16(uvec3 v) { return (v >> 16) | (uvec3(greaterThan(v, uvec3(0x7FFFFFFFu))) * 0xFFFF0000u); }
vec3 hash_int3_to_vec3(ivec3 k) {
  uvec3 v = uvec3(k);
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v = v ^ sar16(v);
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return vec3(v & 0x7fffffffu) * (1.0 / 2147483647.0);
}
// 到最近整数格点的逐轴距离。不用 floor/frac：实测部分 GPU（Intel + ANGLE/D3D11）对大数的 floor 会返回 x-0.5 甚至乱值，
// 使高倍频程距离爆掉；改用「截断取整 + 小数部分」。float32 下 |q| ≥ 2^24 必为整数，直接取 0（与 Blender GPU 结果一致）。
vec3 lattice_distance(vec3 q) {
  vec3 qi = vec3(ivec3(clamp(q, vec3(-2147480000.0), vec3(2147480000.0))));
  vec3 fr = abs(q - qi);
  return (0.5 - abs(fr - 0.5)) * (1.0 - step(vec3(16777216.0), abs(q)));
}
// 沃罗诺伊 3D F1（EUCLIDEAN）：randomness = 0 时特征点即整数格点（闭式解，与 27 邻域循环等价）
void voronoi_f1_3d(vec3 coord, float randomness, out float dist, out vec3 color) {
  vec3 cellF = floor(coord);
  vec3 local = coord - cellF;
  if (randomness == 0.0) {
    dist = length(lattice_distance(coord));
    color = vec3(0.0);
    return;
  }
  ivec3 cell = ivec3(cellF);
  float minD = 3.0e38;
  ivec3 target = ivec3(0);
  for (int k = -1; k <= 1; k++) {
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        ivec3 off = ivec3(i, j, k);
        vec3 pt = vec3(off) + hash_int3_to_vec3(cell + off) * randomness;
        float d = distance(pt, local);
        if (d < minD) { target = off; minD = d; }
      }
    }
  }
  dist = minD;
  color = hash_int3_to_vec3(cell + target);
}
float gOct3 = 0.0; float gOctNorm = 1.0; // 探针：前三个倍频程（确定性部分）的原始距离和，及其归一化系数
// 分形沃罗诺伊（fractal_voronoi_x_fx）；节点勾选 Normalize 时 Distance /= max_amplitude * max_distance
float fractal_voronoi_f1_3d(vec3 coord, float scale, float detail, float roughness, float lacunarity, float randomness, bool normalize) {
  coord *= scale;
  float maxDistance = (0.5 + 0.5 * randomness) * SQRT3;
  float amplitude = 1.0;
  float maxAmplitude = 0.0;
  float sc = 1.0;
  float distanceSum = 0.0;
  bool zeroInput = (detail == 0.0) || (roughness == 0.0);
  int octaves = int(ceil(detail));
  for (int i = 0; i <= octaves; i++) {
    float od; vec3 oc;
    voronoi_f1_3d(coord * sc, randomness, od, oc);
    if (i < 3) gOct3 += od;
    if (zeroInput) { maxAmplitude = 1.0; distanceSum = od; break; }
    else if (float(i) <= detail) {
      maxAmplitude += amplitude;
      distanceSum += od * amplitude;
      sc *= lacunarity;
      amplitude *= roughness;
    }
    else {
      float remainder = detail - floor(detail);
      if (remainder != 0.0) {
        maxAmplitude = mix(maxAmplitude, maxAmplitude + amplitude, remainder);
        distanceSum = mix(distanceSum, distanceSum + od * amplitude, remainder);
      }
    }
  }
  gOctNorm = normalize ? 1.0 / (maxAmplitude * maxDistance) : 1.0;
  return distanceSum * gOctNorm;
}
float sd_round_rect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
`;

  // ------------------------------------------------------------------
  // 材质片元着色器（节点图）
  // ------------------------------------------------------------------
  const MATERIAL_VERT = `#version 300 es
precision highp float;
uniform mat4 uViewProj;
in vec2 aPos;
out vec2 vPos;
void main() {
  vPos = aPos;
  gl_Position = uViewProj * vec4(aPos, 0.0, 1.0);
}
`;

  function materialFrag(key) {
    const E = EFFECTS[key];
    const L = E.laser;
    const M = E.imageMask;
    const V = L.voronoi;
    const mp = (m, v) => `mapping_point(${v}, ${glv(m.loc)}, ${glv(m.rot)}, ${glv(m.scale)})`;
    const coord = L.coord === "generated"
      ? `vec3 gen = vec3((p.x + ${glf(E.quadHalf[0])}) / ${glf(2 * E.quadHalf[0])}, (p.y + ${glf(E.quadHalf[1])}) / ${glf(2 * E.quadHalf[1])}, 0.5);` // 平面退化轴的 Generated z 实测为 0.5
      : `vec3 obj = vec3(p.x, 0.0, p.y / ${glf(OBJECT_Z_SCALE)});`;

    let sparkle = "";
    if (E.sparkle) {
      const S = E.sparkle;
      sparkle = `
vec3 sparkle(vec3 Rw, float X, vec3 loc, float scale, float push, float selMin, float coreGain, float haloGain, float gate, vec3 laser) {
  float dist; vec3 cellColor;
  voronoi_f1_3d((Rw + loc) * scale, 1.0, dist, cellColor);
  dist = ${S.normalize ? "dist / SQRT3" : "dist"};
  float sel = map_range(pingpong(cellColor.r + X * push, 1.0), selMin, 1.0, 0.0, 1.0);
  float core = map_range(dist, 0.0, ${glf(S.coreRadius)}, 1.0, 0.0) * coreGain;
  float halo = map_range(dist, 0.0, ${glf(S.haloRadius)}, 1.0, 0.0) * haloGain;
  return (vec3(1.0) * core + laser * halo) * (sel * gate);
}
`;
    }

    const sparkCalls = E.sparkle
      ? `  float gate = min(dot(laser, LUMA) * ${glf(E.sparkle.gateGain)}, ${glf(E.sparkle.gateMax)});
  vec3 spA = sparkle(Rw, X, ${glv(E.sparkle.a.loc)}, ${glf(E.sparkle.a.scale)}, ${glf(E.sparkle.a.viewPush)}, ${glf(E.sparkle.a.selectMin)}, ${glf(E.sparkle.a.coreGain)}, ${glf(E.sparkle.a.haloGain)}, gate, laser);
  vec3 spB = sparkle(Rw, X, ${glv(E.sparkle.b.loc)}, ${glf(E.sparkle.b.scale)}, ${glf(E.sparkle.b.viewPush)}, ${glf(E.sparkle.b.selectMin)}, ${glf(E.sparkle.b.coreGain)}, ${glf(E.sparkle.b.haloGain)}, gate, laser);
  vec3 foil = laser + spA + spB;
`
      : "  vec3 foil = laser;\n";
    const finalBlend = L.blend.type === "SCREEN"
      ? `mix(foil, 1.0 - (1.0 - foil) * (1.0 - imageBlend), ${glf(L.blend.fac)})`
      : `mix(foil, imageBlend, ${glf(L.blend.fac)})`;

    // 形状：卡面 / 边框
    let shape;
    if (E.frame) {
      const F = E.frame;
      shape = `
  vec2 pl = vec2(p.x, p.y / ${glf(OBJECT_Z_SCALE)});
  float sdFrame = sd_round_rect(pl, ${glv(F.half)}, ${glf(F.radius)});
  float sdFace = sd_round_rect(pl, ${glv([E.faceHalf[0], E.faceHalf[1] / OBJECT_Z_SCALE])}, ${glf(E.faceRadius)});
  float cover = clamp(0.5 - sdFrame / uPixel, 0.0, 1.0);
  float faceCover = clamp(0.5 - sdFace / uPixel, 0.0, 1.0);
  vec2 f = (pl + ${glv([E.faceHalf[0], E.faceHalf[1] / OBJECT_Z_SCALE])}) / ${glv([2 * E.faceHalf[0], 2 * E.faceHalf[1] / OBJECT_Z_SCALE])};
  vec2 uv = ${glv([E.uvRect[0], E.uvRect[2]])} + f * ${glv([E.uvRect[1], E.uvRect[3]])};
  vec3 base = mix(${glv(F.color)}, shade(p, uv, Rw), faceCover);
  float emit = faceCover;`;
    } else {
      shape = `
  float cover = clamp(0.5 - sd_round_rect(p, ${glv(E.quadHalf)}, 0.0) / uPixel, 0.0, 1.0);
  float faceCover = 1.0;
  vec2 uv = (p + ${glv(E.quadHalf)}) / ${glv([2 * E.quadHalf[0], 2 * E.quadHalf[1]])} * ${glv([E.uvRect[1], E.uvRect[3]])} + ${glv([E.uvRect[0], E.uvRect[2]])};
  vec3 base = shade(p, uv, Rw);
  float emit = 1.0;`;
    }

    return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform vec4 uUvA;        // 图片 A 的 cover 适配：uv * xy + zw
uniform vec4 uUvB;
uniform vec3 uEye;        // 视点（卡片空间：x 右、y 上、z 朝向观众）
uniform int uOrtho;       // 1 = 正交相机：反射向量取相机方向（处处相同），对应 Blender 的正交取景
uniform vec3 uViewDir;    // 正交时由表面指向观众的方向（卡片空间）
uniform float uEmission;  // 原理化 BSDF Emission Strength
uniform vec3 uWorld;      // 世界背景辐亮度（金属/清漆反射）
uniform float uPixel;     // 每输出像素对应的卡片单位（边缘抗锯齿）
uniform int uTruth;       // 1 = 只输出节点图颜色（不含 BSDF/发光/合成器）；2..7 = 探针：沃罗诺伊距离 / 相位渐变 / 镭射色 / 遮罩 A / 遮罩 B / 前三倍频程距离和
in vec2 vPos;
out vec4 outColor;
${GLSL_COMMON}
${genRamp("ramp_maskA", M.maskA)}
${genRamp("ramp_maskB", M.maskB)}
${genRamp("ramp_phase", L.rampPhase)}
${genRamp("ramp_laser", L.rampColor)}
${sparkle}
float gVoronoi; float gPhase; vec3 gLaser; float gMaskA; float gMaskB; // 探针输出（uTruth 2..6）
vec3 shade(vec2 p, vec2 uv, vec3 Rw) {
  // 图片组：反射 → 映射 → 矢量转浮点(平均) → 颜色渐变 → 遮罩 A/B → 相乘 → 混合 0.5
  float m = math_average(${mp(M.mapping, "Rw")});
  float maskA = ramp_maskA(m).r;
  float maskB = ramp_maskB(m).r;
  gMaskA = maskA; gMaskB = maskB;
  vec3 imgA = texture(uTexA, uv * uUvA.xy + uUvA.zw).rgb;
  vec3 imgB = texture(uTexB, uv * uUvB.xy + uUvB.zw).rgb;
  vec3 imageBlend = mix(maskA * imgA, maskB * imgB, 0.5);
  // 镭射效果：${L.coord} → 映射 → 沃罗诺伊 3D F1；UV → 映射(Location/Rotation/Scale=反射) → X；相加 → 颜色渐变 ×2
  ${coord}
  float d = fractal_voronoi_f1_3d(${mp(L.mapping, L.coord === "generated" ? "gen" : "obj")}, ${glf(V.scale)}, ${glf(V.detail)}, ${glf(V.roughness)}, ${glf(V.lacunarity)}, ${glf(V.randomness)}, ${V.normalize ? "true" : "false"});
  float X = mapping_point(vec3(uv, 0.0), Rw, Rw, Rw).x;
  // 颜色渐变 → 颜色渐变：颜色转浮点的隐式转换 = 亮度（RGB to BW），不是直接取值
  float phase = dot(ramp_phase(d + X), LUMA);
  vec3 laser = ramp_laser(phase);
  gVoronoi = d; gPhase = phase; gLaser = laser;
${sparkCalls}  return ${finalBlend};
}
void main() {
  vec2 p = vPos;
  vec3 N = vec3(0.0, 0.0, gl_FrontFacing ? 1.0 : -1.0);
  vec3 V = (uOrtho == 1) ? uViewDir : normalize(uEye - vec3(p, 0.0));
  vec3 R = reflect(-V, N);
  vec3 Rw = vec3(R.x, -R.z, R.y); // 卡片空间 → Blender 世界（X 右、Y 背离观众、Z 上）
${shape}
  // 原理化 BSDF：Metallic 1 / Roughness 0.05 / Coat + Emission（均匀世界 + 菲涅耳）
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float f5 = pow(1.0 - ndv, 5.0);
  vec3 F = base + (1.0 - base) * f5;
  float Fc = ${glf(E.coat)} * emit * (0.04 + 0.96 * f5);
  vec3 radiance = base * (uEmission * emit) + ((1.0 - Fc) * F + Fc) * uWorld;
  if (uTruth == 1) radiance = base;
  if (uTruth == 2) radiance = vec3(gVoronoi);
  if (uTruth == 3) radiance = vec3(gPhase);
  if (uTruth == 4) radiance = gLaser;
  if (uTruth == 5) radiance = vec3(gMaskA);
  if (uTruth == 6) radiance = vec3(gMaskB);
  if (uTruth == 7) radiance = vec3(gOct3 * gOctNorm);
  outColor = vec4(radiance * cover, cover);
}
`;
  }

  // ------------------------------------------------------------------
  // 合成器（眩光）着色器
  // ------------------------------------------------------------------
  const POST_VERT = `#version 300 es
precision highp float;
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

  const POST_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
out vec4 outColor;
`;

  // 眩光 → 高光提取（compositor_glare_highlights.glsl，Quality=Medium：2×2 平均后阈值化）
  const HIGHLIGHTS_FRAG = `${POST_HEAD}
uniform sampler2D uInput;
uniform vec2 uOutSize;
uniform float uThreshold;
uniform float uSmoothness;
void main() {
  vec3 c = texture(uInput, gl_FragCoord.xy / uOutSize).rgb;
  float v = max(c.r, max(c.g, c.b));
  float s = min(uSmoothness, uThreshold);
  float d = (s > 0.0) ? max(s - abs(uThreshold - v), 0.0) : 0.0;
  float clamped = max(uThreshold, v) + d * d / (4.0 * s + 1.0e-20);
  float v2 = clamped - uThreshold;
  outColor = vec4((v > 0.0) ? c * (v2 / v) : vec3(0.0), 1.0);
}
`;

  // 眩光 Simple Star：两个方向（对角 + 反对角，或水平 + 垂直）各做一趟「因果 + 非因果」递归滤波，冲激响应见 core.simpleStarTaps。
  // 注意是「两向之和」：Blender 里轴对齐版本在竖直趟里加水平趟，对角版本在反对角趟里加对角趟（DC 增益 2，不是 4）。
  function starFrag(k, diagonal) {
    return `${POST_HEAD}
#define K ${k}
uniform sampler2D uInput;
uniform ivec2 uSize;
uniform float uTaps[K + 1];
vec3 fetch(ivec2 q) {
  return (q.x >= 0 && q.y >= 0 && q.x < uSize.x && q.y < uSize.y) ? texelFetch(uInput, q, 0).rgb : vec3(0.0);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 acc = vec3(0.0);
  for (int m = -K; m <= K; m++) {
    float g = uTaps[abs(m)];
    ${diagonal ? "acc += g * (fetch(p + ivec2(m, m)) + fetch(p + ivec2(m, -m)));" : "acc += g * (fetch(p + ivec2(m, 0)) + fetch(p + ivec2(0, m)));"}
  }
  outColor = vec4(acc, 1.0);
}
`;
  }

  // 眩光 Streaks：沿条纹方向取 3 个等距邻居加权（compositor_glare_streaks_filter.glsl），边界外为 0
  const STREAK_FRAG = `${POST_HEAD}
uniform sampler2D uInput;
uniform vec2 uSize;
uniform vec2 uVector;     // 像素
uniform vec3 uFade;       // fade^1, fade^2, fade^3
uniform float uColorMod;
vec3 sample_border(vec2 pos) {
  vec2 inside = clamp(min(pos + 0.5, uSize - 0.5 - pos), 0.0, 1.0);
  return texture(uInput, pos / uSize).rgb * (inside.x * inside.y);
}
void main() {
  vec2 c = gl_FragCoord.xy;
  vec3 n0 = sample_border(c + uVector);
  vec3 n1 = sample_border(c + uVector * 2.0);
  vec3 n2 = sample_border(c + uVector * 3.0);
  n0.gb *= uColorMod;
  n1.rg *= uColorMod;
  n2.rb *= uColorMod;
  vec3 sum = uFade.x * n0 + uFade.y * n1 + uFade.z * n2;
  outColor = vec4((texture(uInput, c / uSize).rgb + sum) * 0.5, 1.0);
}
`;

  // 累加：acc += streak * attenuation（用加法混合实现）
  const ACCUM_FRAG = `${POST_HEAD}
uniform sampler2D uInput;
uniform float uAtten;
void main() { outColor = vec4(texture(uInput, gl_FragCoord.xy / vec2(textureSize(uInput, 0))).rgb * uAtten, 1.0); }
`;

  // 眩光 Bloom 下采样（13 点双线性；首轮 Karis 平均抑制萤火虫）
  function bloomDownFrag(karis) {
    return `${POST_HEAD}
${karis ? "#define KARIS_AVERAGE" : "#define SIMPLE_AVERAGE"}
uniform sampler2D uInput;
uniform vec2 uOutSize;
uniform vec2 uInSize;
float reduce_max(vec3 c) { return max(c.r, max(c.g, c.b)); }
vec3 karis_sum(vec3 c1, vec3 c2, vec3 c3, vec3 c4) {
  vec4 w = 1.0 / (vec4(reduce_max(c1), reduce_max(c2), reduce_max(c3), reduce_max(c4)) + 1.0);
  return (c1 * w.x + c2 * w.y + c3 * w.z + c4 * w.w) / (w.x + w.y + w.z + w.w);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uOutSize;
  vec2 px = 1.0 / uInSize;
  vec3 center = texture(uInput, uv).rgb;
  vec3 uln = texture(uInput, uv + px * vec2(-1.0, 1.0)).rgb;
  vec3 urn = texture(uInput, uv + px * vec2(1.0, 1.0)).rgb;
  vec3 lln = texture(uInput, uv + px * vec2(-1.0, -1.0)).rgb;
  vec3 lrn = texture(uInput, uv + px * vec2(1.0, -1.0)).rgb;
  vec3 lf = texture(uInput, uv + px * vec2(-2.0, 0.0)).rgb;
  vec3 rf = texture(uInput, uv + px * vec2(2.0, 0.0)).rgb;
  vec3 uf = texture(uInput, uv + px * vec2(0.0, 2.0)).rgb;
  vec3 df = texture(uInput, uv + px * vec2(0.0, -2.0)).rgb;
  vec3 ulf = texture(uInput, uv + px * vec2(-2.0, 2.0)).rgb;
  vec3 urf = texture(uInput, uv + px * vec2(2.0, 2.0)).rgb;
  vec3 llf = texture(uInput, uv + px * vec2(-2.0, -2.0)).rgb;
  vec3 lrf = texture(uInput, uv + px * vec2(2.0, -2.0)).rgb;
#ifdef KARIS_AVERAGE
  vec3 cw = karis_sum(uln, urn, lrn, lln);
  vec3 ulw = karis_sum(ulf, uf, center, lf);
  vec3 urw = karis_sum(uf, urf, rf, center);
  vec3 lrw = karis_sum(center, rf, lrf, df);
  vec3 llw = karis_sum(lf, center, df, llf);
  vec3 res = (4.0 / 8.0) * cw + (1.0 / 8.0) * (ulw + urw + lrw + llw);
#else
  vec3 res = (4.0 / 32.0) * center + (4.0 / 32.0) * (uln + urn + lln + lrn)
           + (2.0 / 32.0) * (lf + rf + uf + df) + (1.0 / 32.0) * (ulf + urf + llf + lrf);
#endif
  outColor = vec4(res, 1.0);
}
`;
  }

  // 眩光 Bloom 上采样：3×3 帐篷滤波后加到上一级（加法混合）
  const BLOOM_UP_FRAG = `${POST_HEAD}
uniform sampler2D uInput;
uniform vec2 uOutSize;
void main() {
  vec2 uv = gl_FragCoord.xy / uOutSize;
  vec2 px = 1.0 / uOutSize;
  vec3 up = (4.0 / 16.0) * texture(uInput, uv).rgb;
  up += (2.0 / 16.0) * (texture(uInput, uv + px * vec2(-1.0, 0.0)).rgb + texture(uInput, uv + px * vec2(0.0, 1.0)).rgb
                     + texture(uInput, uv + px * vec2(1.0, 0.0)).rgb + texture(uInput, uv + px * vec2(0.0, -1.0)).rgb);
  up += (1.0 / 16.0) * (texture(uInput, uv + px * vec2(-1.0, -1.0)).rgb + texture(uInput, uv + px * vec2(-1.0, 1.0)).rgb
                     + texture(uInput, uv + px * vec2(1.0, -1.0)).rgb + texture(uInput, uv + px * vec2(1.0, 1.0)).rgb);
  outColor = vec4(up, 1.0);
}
`;

  // 混合（compositor_glare_mix.glsl：input + glare * tint）+ 视图变换（Standard / AgX）+ sRGB
  // AgX = Blender 5.2 的视图变换「AgX Base Rec.1886」（config.ocio）：
  //   Rec.709 → E-Gamut（M1）→ lg2 分配 [-12.47393, 12.52607] → 57³ LUT（四面体插值）→ Rec.1886 EOTF（^2.4）
  // 查找表与矩阵由 docs/analysis/export_agx.py 从 Blender 安装目录导出（js/agx_lut.js）。
  function mixFrag(agx) {
    if (!agx) throw new Error("缺少 AgX 查找表（js/agx_lut.js 未加载）");
    const m = agx.m1;
    const last = agx.size - 2;
    return `${POST_HEAD}
uniform sampler2D uInput;
uniform sampler2D uGlare;
uniform highp sampler3D uAgxLut;
uniform vec3 uTint;
uniform vec2 uInSize;
uniform int uFinal;
uniform int uView;       // 0 = Standard, 1 = AgX
uniform float uExposure;
const mat3 AGX_M1 = mat3(${glv([m[0], m[3], m[6]])}, ${glv([m[1], m[4], m[7]])}, ${glv([m[2], m[5], m[8]])});
vec3 agx_fetch(ivec3 q) { return texelFetch(uAgxLut, q, 0).rgb; }
vec3 agx(vec3 c) {
  c = AGX_M1 * c;
  vec3 t = clamp((log2(max(c, vec3(1.0e-10))) - (${glf(agx.alloc[0])})) / ${glf(agx.alloc[1] - agx.alloc[0])}, 0.0, 1.0);
  vec3 x = t * ${glf(agx.size - 1)};
  ivec3 i0 = min(ivec3(floor(x)), ivec3(${last}));
  vec3 f = x - vec3(i0);
  vec3 c000 = agx_fetch(i0);
  vec3 c111 = agx_fetch(i0 + ivec3(1));
  float w, a, b, cc;
  vec3 ca, cb;
  if (f.x > f.y) {
    if (f.y > f.z) { w = 1.0 - f.x; a = f.x - f.y; b = f.y - f.z; cc = f.z; ca = agx_fetch(i0 + ivec3(1, 0, 0)); cb = agx_fetch(i0 + ivec3(1, 1, 0)); }
    else if (f.x > f.z) { w = 1.0 - f.x; a = f.x - f.z; b = f.z - f.y; cc = f.y; ca = agx_fetch(i0 + ivec3(1, 0, 0)); cb = agx_fetch(i0 + ivec3(1, 0, 1)); }
    else { w = 1.0 - f.z; a = f.z - f.x; b = f.x - f.y; cc = f.y; ca = agx_fetch(i0 + ivec3(0, 0, 1)); cb = agx_fetch(i0 + ivec3(1, 0, 1)); }
  }
  else {
    if (f.z > f.y) { w = 1.0 - f.z; a = f.z - f.y; b = f.y - f.x; cc = f.x; ca = agx_fetch(i0 + ivec3(0, 0, 1)); cb = agx_fetch(i0 + ivec3(0, 1, 1)); }
    else if (f.z > f.x) { w = 1.0 - f.y; a = f.y - f.z; b = f.z - f.x; cc = f.x; ca = agx_fetch(i0 + ivec3(0, 1, 0)); cb = agx_fetch(i0 + ivec3(0, 1, 1)); }
    else { w = 1.0 - f.y; a = f.y - f.x; b = f.x - f.z; cc = f.z; ca = agx_fetch(i0 + ivec3(0, 1, 0)); cb = agx_fetch(i0 + ivec3(1, 1, 0)); }
  }
  vec3 v = w * c000 + a * ca + b * cb + cc * c111;
  return pow(clamp(v, 0.0, 1.0), vec3(2.4));
}
vec3 view_transform(vec3 c) {
  c *= exp2(uExposure);
  return (uView == 1) ? agx(c) : clamp(c, 0.0, 1.0);
}
vec3 srgb_oetf(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
void main() {
  vec2 uv = gl_FragCoord.xy / uInSize;
  vec4 inputColor = texelFetch(uInput, ivec2(gl_FragCoord.xy), 0);
  vec3 glare = texture(uGlare, uv).rgb * uTint;
  vec3 c = max(inputColor.rgb, 0.0) + glare;
  float a = inputColor.a;
  if (uFinal == 1) {
    c = srgb_oetf(view_transform(c));
    a = clamp(max(a, max(glare.r, max(glare.g, glare.b))), 0.0, 1.0);
  }
  outColor = vec4(c, a);
}
`;
  }

  // ------------------------------------------------------------------
  // Simple Star 冲激响应（纯 JS）
  // ------------------------------------------------------------------
  /**
   * 复现 compositor_glare_simple_star_*_pass.glsl 的「因果 + 非因果」一维递归滤波，
   * 返回对称冲激响应 g[0..K]（out[x] = Σ_m g[|m|] · in[x - m·step]），K 由阈值截断。
   */
  function simpleStarTaps(fade, iterations, epsilon = 1e-4) {
    const half = 256;
    const n = 2 * half + 1;
    let a = new Float64Array(n);
    let b = new Float64Array(n);
    a[half] = 1;
    for (let it = 0; it < iterations; it++) {
      const i = it; // 第 i 次迭代的步长
      if (i === 0) continue; // 步长 0：邻居就是自身，mix(in, in, fade) = in，整趟为恒等（着色器里是原地读写）
      for (let x = 0; x < n; x++) {
        const prev = x - i >= 0 ? b[x - i] : 0; // 因果输出 out[x - i]
        const next = x + i < n ? a[x + i] : 0; // 输入 in[x + i]
        b[x] = a[x] + ((prev + next) / 2 - a[x]) * fade;
      }
      for (let x = n - 1; x >= 0; x--) {
        const prev = x + i < n ? a[x + i] : 0; // 非因果输出 out[x + i]
        const next = x - i >= 0 ? b[x - i] : 0; // 因果输出 in[x - i]
        a[x] = b[x] + ((prev + next) / 2 - b[x]) * fade;
      }
    }
    let k = 0;
    while (k < half && Math.abs(a[half + k + 1]) > epsilon) k++;
    const taps = new Float32Array(k + 1);
    for (let m = 0; m <= k; m++) taps[m] = a[half + m];
    return { taps, k, asymmetry: Math.abs(a[half + 1] - a[half - 1]) };
  }

  /** Streaks：给定迭代序号返回（幅度、淡出权重、颜色调制）。 */
  function streakIteration(g, iteration) {
    const magnitude = Math.pow(4, iteration);
    const f = Math.pow(g.fade, magnitude);
    return {
      magnitude,
      fade: [f, f * f, f * f * f],
      colorMod: 1 - Math.pow(g.colorModulation, iteration + 1),
    };
  }

  /** 眩光强度倍率（用户「辉光强度」滑杆）作用在每个眩光节点的 Strength 上。 */
  function glareTint(g, scale, chainLength) {
    const norm = g.type === "BLOOM" ? Math.max(1, chainLength) : 1;
    return g.strength * scale / norm;
  }

  return {
    BLENDER_VERSION, WORLD, LUMA, OBJECT_Z_SCALE, EFFECTS,
    glf, glv, genRampLinear, genRampBSpline, genRampTable,
    GLSL_COMMON, MATERIAL_VERT, materialFrag,
    POST_VERT, HIGHLIGHTS_FRAG, starFrag, STREAK_FRAG, ACCUM_FRAG, bloomDownFrag, BLOOM_UP_FRAG, mixFrag,
    simpleStarTaps, streakIteration, glareTint,
  };
});
