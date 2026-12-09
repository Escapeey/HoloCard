/* build-prebuilt.mjs — 重新生成页面用的预装模型 assets/models/（card.glb + layers/*.png + model.json + index.json）。
 * 用法: node tools/build-prebuilt.mjs
 *
 * - model-sample：来自本仓库的 assets/model-sample（合成图形，可再生）
 * - mega-diancie：来自 ../holo-card-studio/assets/mega-diancie（只读；该目录不存在时跳过，已入库的产物保持不变）
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDirectory } from "../pipeline/build.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(ROOT, "assets", "models");
const SOURCES = [
  { id: "model-sample", title: "示例水晶", dir: path.join(ROOT, "assets", "model-sample") },
  // 超级蒂安希的素材清单里写的是 subjectDepth 0.4；预装模型按用户要求统一用 0.5（素材不动，只改这个参数）
  { id: "mega-diancie", title: "超级蒂安希", dir: path.join(ROOT, "..", "holo-card-studio", "assets", "mega-diancie"), patch: { parallax: { subjectDepth: 0.5 } } },
];
const index = [];
for (const s of SOURCES) {
  const have = fs.existsSync(path.join(s.dir, "card.json"));
  const built = fs.existsSync(path.join(out, s.id, "model.json"));
  if (have) {
    const { dir, model } = await buildDirectory(s.dir, out, (m) => console.log(`· ${s.id}：${m}`), s.patch || null);
    console.log(`已生成 ${dir}（${model.modelJson.size.join("×")}）`);
  } else if (built) {
    console.log(`跳过 ${s.id}：找不到素材目录 ${s.dir}（保留已入库的模型）`);
  } else {
    console.log(`跳过 ${s.id}：找不到素材目录 ${s.dir}`);
    continue;
  }
  index.push({ id: s.id, title: s.title, thumb: `${s.id}/layers/subject.png` });
}
fs.writeFileSync(path.join(out, "index.json"), JSON.stringify({ schema: 1, models: index }, null, 2) + "\n");
console.log("已写入", path.join(out, "index.json"));
