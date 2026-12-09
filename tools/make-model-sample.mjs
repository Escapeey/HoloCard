/* make-model-sample.mjs — 重新生成示例素材 assets/model-sample/（合成图形，可再生）。
 * 用法: node tools/make-model-sample.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sampleLayers, SAMPLE_MANIFEST } from "../pipeline/sample.mjs";
import { encodePNG } from "../pipeline/png.mjs";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "model-sample");
fs.mkdirSync(path.join(dir, "source"), { recursive: true });
const layers = sampleLayers();
for (const [name, file] of [["background", "背景.png"], ["subject", "主体.png"], ["text", "文字.png"]]) {
  fs.writeFileSync(path.join(dir, "source", file), await encodePNG(layers[name]));
}
fs.writeFileSync(path.join(dir, "card.json"), JSON.stringify(SAMPLE_MANIFEST, null, 2) + "\n");
console.log("已写入", dir);
