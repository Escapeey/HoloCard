/* build.mjs — 一条命令：四张图 + card.json → 模型目录（card.glb + layers/*.png + model.json）
 *
 *   node pipeline/build.mjs <素材目录> [--out <模型根目录>]
 *
 * 素材目录里放 card.json 和输入图（放在 source/ 子目录里，或直接放在素材目录下）。
 * 默认产出到 ./models/<id>/。尺寸不一致、主体是假抠图、线描图不是白底墨线……都会报错并以退出码 1 结束，不产出坏卡。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildModel, loadManifest, ModelError, LAYERS } from "./core.mjs";
import { decodePNG, encodePNG } from "./png.mjs";

/** patch：可选，覆盖清单里的字段（对象递归合并、数组整体替换），用于预装模型这类「素材不动、只改参数」的场景。 */
export async function buildDirectory(assetDir, outRoot, log = () => {}, patch = null) {
  const manifestPath = path.join(assetDir, "card.json");
  if (!fs.existsSync(manifestPath)) throw new ModelError(`找不到清单 ${manifestPath}`);
  let data;
  try { data = JSON.parse(fs.readFileSync(manifestPath, "utf8")); } catch (e) { throw new ModelError(`card.json 不是合法 JSON：${e.message}`); }
  if (patch) {
    const merge = (a, b) => { for (const [k, v] of Object.entries(b)) { if (v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object" && !Array.isArray(a[k])) merge(a[k], v); else a[k] = v; } return a; };
    data = merge(data, patch);
  }
  const manifest = loadManifest(data);
  const srcDir = fs.existsSync(path.join(assetDir, "source")) ? path.join(assetDir, "source") : assetDir;
  const inputs = {};
  for (const name of LAYERS) {
    const spec = manifest.source[name];
    if (!spec || !spec.file) continue;
    const file = path.join(srcDir, spec.file);
    if (!fs.existsSync(file)) throw new ModelError(`找不到 ${name} 的输入图 ${file}`);
    try { inputs[name] = decodePNG(fs.readFileSync(file)); } catch (e) { throw new ModelError(`${spec.file} 读不出来：${e.message}`); }
  }
  const model = buildModel(inputs, manifest, log);
  // 先写暂存目录，全部成功后再整体换名：中途失败不会留下半成品
  fs.mkdirSync(outRoot, { recursive: true });
  const finalDir = path.join(outRoot, manifest.id);
  const stage = path.join(outRoot, `.${manifest.id}.staging-${process.pid}`);
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(path.join(stage, "layers"), { recursive: true });
  for (const name of LAYERS) fs.writeFileSync(path.join(stage, "layers", name + ".png"), await encodePNG(model.layers[name]));
  fs.writeFileSync(path.join(stage, "card.glb"), model.glb);
  fs.writeFileSync(path.join(stage, "model.json"), JSON.stringify(model.modelJson, null, 2) + "\n");
  fs.rmSync(finalDir, { recursive: true, force: true });
  fs.renameSync(stage, finalDir);
  return { dir: finalDir, model };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  if (!args.length || args[0] === "-h" || args[0] === "--help") {
    console.log("用法: node pipeline/build.mjs <素材目录> [--out <模型根目录>]\n素材目录里放 card.json 和输入图（source/ 子目录或素材目录本身）；默认产出到 ./models/<id>/");
    process.exit(args.length ? 0 : 1);
  }
  const outIdx = args.indexOf("--out");
  const out = path.resolve(outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : "models");
  try {
    const { dir, model } = await buildDirectory(path.resolve(args[0]), out, (m) => console.log("· " + m));
    console.log(`模型目录：${dir}`);
    console.log(`  card.glb（${model.glb.length} 字节） · layers/${LAYERS.map((n) => n + ".png").join(" · layers/")} · model.json`);
    console.log(`  尺寸 ${model.modelJson.size.join("×")} · 视差 ${JSON.stringify(model.modelJson.parallax)} · 安全区 ${JSON.stringify(model.modelJson.safeArea)}`);
  } catch (e) {
    console.error("构建失败：" + e.message);
    process.exit(1);
  }
}
