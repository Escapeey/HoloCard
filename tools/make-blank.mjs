/* make-blank.mjs — 生成内置素材「空白」：一张纯黑底图（1152×2064，与其余内置素材同尺寸）。
 * 用法: node tools/make-blank.mjs
 *
 * 为什么是纯黑：镭射着色器只取图片的 RGB（双卡 / 单卡里图片与镭射做滤色，玻璃碎片里图片是金属底色）。
 * 黑色让图片对画面的贡献为零，画面上剩下的全是特效本身；白底会把镭射冲成一片白，透明图按 RGB 算也等于黑。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodePNG } from "../pipeline/png.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const W = 1152, H = 2064;
const data = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < data.length; i += 4) data[i + 3] = 255; // RGB 全 0，alpha 不透明

const out = path.join(ROOT, "assets", "presets", "blank.png");
fs.writeFileSync(out, await encodePNG({ width: W, height: H, data }));
console.log("已生成", path.relative(ROOT, out), fs.statSync(out).size, "字节");
