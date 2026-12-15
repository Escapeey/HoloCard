/* validate.mjs — 纯 Node 校验（无浏览器）：移植参数与 .blend dump 一致、Simple Star 冲激响应、AgX 查找表、GLSL 生成。
 * 运行: node test/validate.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { decodePNG } from "../pipeline/png.mjs";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const core = require(path.join(ROOT, "js", "core.js"));
const agx = require(path.join(ROOT, "js", "agx_lut.js")).HoloAgx;

let fail = 0;
const check = (name, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

// ---------- 1) 参数与 dump 逐项一致 ----------
function numbersIn(file) {
  const txt = fs.readFileSync(path.join(ROOT, "docs", "analysis", file), "utf8");
  return (txt.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) || []).map(Number);
}
const dumps = { twin: numbersIn("dump_双面闪卡.txt"), dense: numbersIn("dump_密集镭射.txt"), glass: numbersIn("dump_玻璃碎片镭射.txt") };
const near = (list, v) => list.some((n) => Math.abs(n - v) <= 1e-6 * Math.max(1, Math.abs(v)));
// 只查节点图/合成器参数；卡片几何与 UV 来自 render_*.log 的网格顶点（不在 dump 里），另行断言
// depth（迷幻纹理层数）dump 不打印，由探针实测为 3；objectYScale 来自物体缩放
const GEOM_KEYS = new Set(["quadHalf", "faceHalf", "faceRadius", "frame", "uvRect", "depth", "objectYScale"]);
function collect(effect) {
  const out = [];
  const walk = (o, key) => {
    if (GEOM_KEYS.has(key)) return;
    if (typeof o === "number") out.push(o);
    else if (Array.isArray(o)) o.forEach((v) => walk(v, key));
    else if (o && typeof o === "object") Object.entries(o).forEach(([k, v]) => walk(v, k));
  };
  walk(effect, "");
  return out;
}
for (const key of ["twin", "dense", "glass"]) {
  const E = core.EFFECTS[key];
  const missing = collect(E).filter((v) => !near(dumps[key], v));
  check(`${E.blend} 参数全部能在 dump 中找到`, missing.length === 0, missing.length ? "缺失: " + missing.slice(0, 8).join(", ") : `${collect(E).length} 个数值`);
}
check("密集镭射 Voronoi Normalize=True、双面闪卡=False（dump_voronoi.py 实测）", core.EFFECTS.dense.laser.voronoi.normalize === true && core.EFFECTS.twin.laser.voronoi.normalize === false);
check("视图变换：双面闪卡 Standard、密集镭射 / 玻璃碎片 AgX", core.EFFECTS.twin.viewTransform === "standard" && core.EFFECTS.dense.viewTransform === "agx" && core.EFFECTS.glass.viewTransform === "agx");
check("玻璃碎片：自发光 Strength 10、Roughness 0.5、迷幻纹理层数 3（探针实测）", core.EFFECTS.glass.emission === 10 && core.EFFECTS.glass.roughness === 0.5 && core.EFFECTS.glass.shards.magic.depth === 3);
check("发光强度 4.5 / 2.0", core.EFFECTS.twin.emission === 4.5 && core.EFFECTS.dense.emission === 2.0);

// ---------- 2) Simple Star 冲激响应 ----------
for (const it of [2, 3, 4]) {
  const st = core.simpleStarTaps(0.9, it);
  let sum = 0;
  for (let m = 0; m <= st.k; m++) sum += st.taps[m] * (m === 0 ? 1 : 2);
  check(`Simple Star 冲激响应对称（fade 0.9, iterations ${it}）`, st.asymmetry < 1e-12, `K=${st.k} asymmetry=${st.asymmetry.toExponential(2)}`);
  check(`Simple Star 直流增益≈1（fade 0.9, iterations ${it}）`, Math.abs(sum - 1) < 2e-3, `Σg=${sum.toFixed(6)}`);
  check(`Simple Star 截断误差 < 1e-3（fade 0.9, iterations ${it}）`, Math.abs(st.taps[st.k]) < 1e-3, `g[K]=${st.taps[st.k].toExponential(2)}`);
}
check("Streaks 衰减系数 = 1/(5+1-iterations)", Math.abs(1 / (5 + 1 - 3) - 1 / 3) < 1e-15 && core.streakIteration({ fade: 0.9, colorModulation: 0.25 }, 1).magnitude === 4 && Math.abs(core.streakIteration({ fade: 0.9, colorModulation: 0.25 }, 2).colorMod - (1 - 0.25 ** 3)) < 1e-12);
check("Bloom 强度 = strength / chainLength", Math.abs(core.glareTint({ type: "BLOOM", strength: 0.2 }, 1, 8) - 0.025) < 1e-12 && core.glareTint({ type: "SIMPLE_STAR", strength: 0.2 }, 1, 8) === 0.2);

// ---------- 3) AgX 查找表 ----------
{
  const n = agx.size, raw = Buffer.from(agx.data, "base64");
  check("AgX LUT 尺寸 57³ RGB uint16", n === 57 && raw.length === n * n * n * 6, `bytes=${raw.length}`);
  const rows = [0, 1, 2].map((r) => agx.m1[r * 3] + agx.m1[r * 3 + 1] + agx.m1[r * 3 + 2]);
  check("AgX M1（Rec.709→E-Gamut）行和≈1（中性灰不变）", rows.every((s) => Math.abs(s - 1) < 1e-6), rows.map((s) => s.toFixed(7)).join(", "));
  check("AgX 分配区间 [-12.47393, 12.5260688117]", agx.alloc[0] === -12.47393 && agx.alloc[1] === 12.5260688117);
  const f = core.mixFrag(agx);
  check("mixFrag 含 3D LUT 采样与四面体插值", /sampler3D uAgxLut/.test(f) && /agx_fetch\(i0 \+ ivec3\(1, 1, 0\)\)/.test(f) && /pow\(clamp\(v, 0\.0, 1\.0\), vec3\(2\.4\)\)/.test(f));
  let threw = false;
  try { core.mixFrag(null); } catch (e) { threw = true; }
  check("缺少 AgX 查找表时 mixFrag 报错", threw);
}

// ---------- 4) GLSL 生成 ----------
for (const key of ["twin", "dense"]) {
  const src = core.materialFrag(key);
  const bad = src.split("\n").filter((l) => /float in\b|\(in\b|\bin\s*[<>=]/.test(l));
  check(`${key} 材质着色器不含 GLSL 保留字标识符`, bad.length === 0, bad.slice(0, 2).join(" | "));
  check(`${key} 材质着色器含节点图关键函数`, ["ramp_maskA", "ramp_maskB", "ramp_phase", "ramp_laser", "fractal_voronoi_f1_3d", "mapping_point", "lattice_distance"].every((t) => src.includes(t)));
  check(`${key} 颜色渐变 → 浮点用亮度（RGB to BW）`, /dot\(ramp_phase\(d \+ X\), LUMA\)/.test(src));
  check(`${key} 矢量 → 浮点用平均`, /math_average\(mapping_point\(Rw/.test(src));
}
check("环带驱动换图：遮罩与镭射色带共用相位（uMaskMode 0/1/2）", ["twin", "dense"].every((k) => { const s = core.materialFrag(k); return s.includes("uniform int uMaskMode") && s.includes("ramp_maskA_band(phase).r") && s.includes("(uMaskMode == 1) ? ramp_maskA(m).r") && s.includes("(uMaskMode == 2) ? 1.0"); }));
check("玻璃碎片：底图亮度参数（base 0.5 → uBase）", core.EFFECTS.glass.base === 0.5 && core.materialFrag("glass").includes("img * uBase"));
check("玻璃碎片：4D 沃罗诺伊 + 迷幻纹理 + 饱和度×2 + 粗糙金属 EnvBRDF + 混合着色器", ["voronoi_f1_4d", "fractal_voronoi_color_4d", "magic_texture", "hsv_saturation", "env_brdf_approx", "ramp_cell", "ramp_band", "mix(bsdf, emitColor * strength, f)"].every((t) => core.materialFrag("glass").includes(t)));
check("玻璃碎片：细噪声沃罗诺伊未归一化（Normalize=False）", core.materialFrag("glass").includes("fractal_voronoi_f1_3d(gen, 1000.00000, 0.100000000, 0.500000000, 2.00000000, 1.00000000, false)"));
check("双面闪卡：高光闪点 + SCREEN 0.5 + 金色边框", /vec3 sparkle\(/.test(core.materialFrag("twin")) && /1\.0 - \(1\.0 - foil\) \* \(1\.0 - imageBlend\)/.test(core.materialFrag("twin")) && /0\.800022960/.test(core.materialFrag("twin")));
check("密集镭射：Generated 坐标（退化轴 z=0.5）+ MIX 0.5", /vec3 gen = vec3\([^;]*, 0\.5\);/.test(core.materialFrag("dense")) && /return mix\(foil, imageBlend, 0\.500000000\)/.test(core.materialFrag("dense")));
// 卡片几何（来自 render_双面闪卡.log 的网格顶点 / UV）
{
  const T = core.EFFECTS.twin;
  const log = numbersIn("render_双面闪卡.log");
  check("双面闪卡卡面 0.97918×1.50918（物体 Z 缩放 1.2）、边框 1.0×1.53", near(log, T.faceHalf[0]) && near(log, 1.509183645248413) && T.faceHalf[1] === 1.509183645248413 * core.OBJECT_Z_SCALE && T.frame.half[0] === 1 && T.frame.half[1] === 1.53);
  check("双面闪卡 UV 范围 0.0104..0.9896 / 0.0068..0.9932", near(log, T.uvRect[0]) && near(log, 0.9895918369293213) && near(log, T.uvRect[2]) && near(log, 0.9931972622871399));
  check("圆角半径 = 顶点差（卡面 0.06828、边框 0.0875）", Math.abs(T.faceHalf[0] - 0.9108992218971252 - T.faceRadius) < 1e-4 && Math.abs(1 - 0.9125374555587769 - T.frame.radius) < 1e-4);
}

// ---------- 5) 内置素材「空白」 ----------
// 镭射着色器只取图片的 RGB：黑底让图片对画面的贡献为零（白底会把镭射冲成一片白），所以这张图必须是纯黑、不透明。
{
  const img = decodePNG(fs.readFileSync(path.join(ROOT, "assets", "presets", "blank.png")));
  let bad = 0;
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i] | img.data[i + 1] | img.data[i + 2] | (img.data[i + 3] ^ 255)) bad++;
  check("内置素材 blank.png：1152×2064、每个像素都是不透明的纯黑", img.width === 1152 && img.height === 2064 && bad === 0, `${img.width}×${img.height}，非纯黑像素 ${bad}`);
}

console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
