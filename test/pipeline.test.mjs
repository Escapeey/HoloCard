/* pipeline.test.mjs — 全息卡片流水线（纯 Node，无浏览器）：清单、图层登记、校验、几何、GLB、视差、一条命令、打包、预装模型。
 * 运行: node test/pipeline.test.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as C from "../pipeline/core.mjs";
import { decodePNG, encodePNG } from "../pipeline/png.mjs";
import { sampleLayers, SAMPLE_MANIFEST } from "../pipeline/sample.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let fail = 0, total = 0;
const check = (name, cond, extra) => { total++; console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return e instanceof C.ModelError && re.test(e.message); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "holocard-pipeline-"));
const S = sampleLayers();
const manifest = C.loadManifest(SAMPLE_MANIFEST);
const clone = C.cloneImage;

// ---------- A. 清单 ----------
console.log("## 清单");
check("最小清单：id / 必填图层 / 默认参数", manifest.id === "model-sample" && !!manifest.source.background && !!manifest.source.subject && !!manifest.source.text && manifest.source.lineart.derive === "edges");
check("默认视差 {1.25, 0.5, −0.1}（主体深度按用户要求由 0.4 改为 0.5）、安全区 {1.12, [−0.06, −0.085]}", JSON.stringify(manifest.parallax) === JSON.stringify({ subjectScale: 1.25, subjectDepth: 0.5, backgroundDepth: -0.1 }) && JSON.stringify(manifest.safeArea) === JSON.stringify({ scale: 1.12, offset: [-0.06, -0.085] }));
check("默认几何 6.3 × 9.45 × 0.045，圆角 0.2", manifest.geometry.width === 6.3 && manifest.geometry.height === 9.45 && manifest.geometry.thickness === 0.045 && manifest.geometry.radius === 0.2);
check("非法 id 被拒", throws(() => C.loadManifest({ id: "Bad Id", source: manifest.source }), /id/));
check("未知图层名被拒", throws(() => C.loadManifest({ id: "x", source: { ...SAMPLE_MANIFEST.source, faceB: "a.png" } }), /不是图层名/));
check("缺主体被拒", throws(() => C.loadManifest({ id: "x", source: { background: "a.png", text: "c.png" } }), /subject/));
check("非法文字读法被拒", throws(() => C.loadManifest({ id: "x", source: { ...SAMPLE_MANIFEST.source, text: { file: "c.png", convert: "magic" } } }), /convert/));
check("非法几何被拒", throws(() => C.loadManifest({ id: "x", source: SAMPLE_MANIFEST.source, geometry: { radius: 99 } }), /geometry/));

// ---------- B. 图层登记 ----------
console.log("## 图层登记");
const built = C.buildModel(S, manifest);
const L = built.layers;
check("四张图层尺寸统一为背景尺寸", C.LAYERS.every((n) => L[n].width === 624 && L[n].height === 936));
check("背景不透明", L.background.data.every((v, i) => i % 4 !== 3 || v === 255));
check("主体保留真 alpha（透明 + 可见）", built.report.subject.transparent_fraction > 0.5 && built.report.subject.visible_fraction > 0.05, JSON.stringify(built.report.subject));
check("文字：黑底亮字 → 亮度转不透明度、保留原色", built.textHow === "luminanceAlpha" && L.text.data[3] === 0 && L.text.data[(80 * 624 + 151) * 4 + 3] > 200 && L.text.data[(80 * 624 + 151) * 4] > 200);
{
  const ring = [];
  for (let x = 0; x < L.lineart.width; x++) for (const y of [0, 1, L.lineart.height - 2, L.lineart.height - 1]) { const i = (y * L.lineart.width + x) * 4; ring.push(L.lineart.data[i]); }
  check("线描图：白底墨线（四边是白）", ring.every((v) => v === 255) && built.report.lineart.darkest <= 80 && built.report.lineart.lightest >= 230, JSON.stringify(built.report.lineart));
}
{
  // 线描墨线只出现在主体轮廓附近：墨线像素里，落在主体 alpha 膨胀 12px 内的比例
  const sub = L.subject, la = L.lineart, W = sub.width, H = sub.height;
  let ink = 0, near = 0;
  for (let y = 12; y < H - 12; y += 2) for (let x = 12; x < W - 12; x += 2) {
    if (la.data[(y * W + x) * 4] > 128) continue;
    ink++;
    let hit = false;
    for (let dy = -12; dy <= 12 && !hit; dy += 4) for (let dx = -12; dx <= 12; dx += 4) if (sub.data[((y + dy) * W + x + dx) * 4 + 3] > 0) { hit = true; break; }
    if (hit) near++;
  }
  check("线描图从主体推导：墨线贴着主体轮廓与内部边缘", ink > 500 && near / ink > 0.98, `墨线 ${ink}，贴近主体 ${(near / ink * 100).toFixed(1)}%`);
}
{
  // 文字三种读法（每 4 个像素里第 0 个是「字」，其余是底）；清单不写 convert = 自动识别
  const auto = C.loadManifest({ id: "x", source: { ...SAMPLE_MANIFEST.source, text: "t.png" } });
  const fill = (base, on) => { const img = C.makeImage(624, 936, base); for (let p = 0; p < 624 * 936; p += 4) on(img.data, p * 4); return img; };
  const t = fill([0, 0, 0, 255], (d, i) => { if ((i >> 2) % 4 === 0) d[i] = d[i + 1] = d[i + 2] = 200; });
  const a = C.prepareLayers({ background: S.background, subject: S.subject, text: t }, auto);
  check("文字读法 · 黑底亮字（自动识别）", a.textHow === "luminanceAlpha" && a.layers.text.data[7] === 0 && a.layers.text.data[0] === 200 && a.layers.text.data[3] === 255);
  const w = fill([255, 255, 255, 255], (d, i) => { if ((i >> 2) % 4 === 0) d[i] = d[i + 1] = d[i + 2] = 40; });
  const b = C.prepareLayers({ background: S.background, subject: S.subject, text: w }, auto);
  check("文字读法 · 白底深字（自动识别，反相亮度）", b.textHow === "inverseLuminance" && b.layers.text.data[7] === 0 && b.layers.text.data[3] === 215 && b.layers.text.data[0] === 40);
  const g = C.makeImage(624, 936, [128, 128, 128, 255]);
  check("文字读法 · 灰底识别不出来 → 报错", throws(() => C.prepareLayers({ background: S.background, subject: S.subject, text: g }, auto), /convert/));
  const al = fill([10, 20, 30, 0], (d, i) => { if ((i >> 2) % 4 === 0) d[i + 3] = 255; });
  const c = C.prepareLayers({ background: S.background, subject: S.subject, text: al }, auto);
  check("文字读法 · 带 alpha（自动识别）", c.textHow === "alpha" && c.layers.text.data[7] === 0 && c.layers.text.data[3] === 255 && c.layers.text.data[0] === 10);
  const col = C.loadManifest({ id: "x", source: { ...SAMPLE_MANIFEST.source, text: { file: "t.png", convert: "inverseLuminance", color: "#f4d087" } } });
  const d = C.prepareLayers({ background: S.background, subject: S.subject, text: w }, col);
  check("文字读法 · 白底深字 + 指定颜色", d.layers.text.data[0] === 0xf4 && d.layers.text.data[1] === 0xd0 && d.layers.text.data[2] === 0x87 && d.layers.text.data[3] === 215);
  // 线描图三种输入
  const ink = C.makeImage(624, 936, [255, 255, 255, 255]);
  for (let y = 300; y < 600; y++) for (let x = 300; x < 310; x++) { const i = (y * 624 + x) * 4; ink.data[i] = ink.data[i + 1] = ink.data[i + 2] = 0; }
  const e = C.prepareLayers({ ...S, lineart: ink }, manifest);
  check("线描图 · 白底墨线原样登记", e.layers.lineart.data[(300 * 624 + 305) * 4] === 0 && e.layers.lineart.data[0] === 255);
  const dark = C.makeImage(624, 936, [0, 0, 0, 255]);
  for (let y = 300; y < 600; y++) for (let x = 300; x < 310; x++) { const i = (y * 624 + x) * 4; dark.data[i] = dark.data[i + 1] = dark.data[i + 2] = 255; }
  const f = C.prepareLayers({ ...S, lineart: dark }, manifest);
  check("线描图 · 暗底亮线取反", f.layers.lineart.data[(300 * 624 + 305) * 4] === 0 && f.layers.lineart.data[0] === 255);
  const rgba = C.makeImage(624, 936, [0, 0, 0, 0]);
  for (let y = 300; y < 600; y++) for (let x = 300; x < 310; x++) { const i = (y * 624 + x) * 4; rgba.data[i] = rgba.data[i + 1] = rgba.data[i + 2] = 0; rgba.data[i + 3] = 255; }
  const g2 = C.prepareLayers({ ...S, lineart: rgba }, manifest);
  check("线描图 · 带 alpha 先合成到白底", g2.layers.lineart.data[(300 * 624 + 305) * 4] === 0 && g2.layers.lineart.data[0] === 255);
}

// ---------- C. 校验：坏输入必须报错 ----------
console.log("## 校验");
{
  const small = C.makeImage(600, 900, [0, 0, 0, 255]);
  check("尺寸不一致 → 报错", throws(() => C.buildModel({ ...S, text: small }, manifest), /600×900.*624×936.*尺寸必须一致/));
  const fake = clone(S.subject);
  for (let y = 0; y < fake.height; y++) for (let x = 0; x < fake.width; x++) { const i = (y * fake.width + x) * 4; const v = ((x >> 4) + (y >> 4)) % 2 ? 235 : 205; fake.data[i] = fake.data[i + 1] = fake.data[i + 2] = v; fake.data[i + 3] = 255; }
  check("主体是假抠图（画出来的棋盘格）→ 报错", throws(() => C.buildModel({ ...S, subject: fake }, manifest), /棋盘格/));
  const almost = clone(S.subject);
  for (let i = 3; i < almost.data.length; i += 4) almost.data[i] = 255;
  for (let i = 3; i < almost.data.length; i += 4 * 211) almost.data[i] = 0;
  check("主体几乎没有透明像素（<1%）→ 报错", throws(() => C.buildModel({ ...S, subject: almost }, manifest), /透明/));
  const gray = C.makeImage(624, 936, [128, 128, 128, 255]);
  check("线描图不是白底墨线 → 报错", throws(() => C.buildModel({ ...S, lineart: gray }, manifest), /白底墨线/));
  const black = C.makeImage(624, 936, [0, 0, 0, 255]);
  check("线描图整张黑（取反后没有墨线）→ 报错", throws(() => C.buildModel({ ...S, lineart: black }, manifest), /白底墨线/));
  const tiny = C.makeImage(100, 150, [0, 0, 0, 255]);
  check("图太小 → 报错", throws(() => C.buildModel({ ...S, background: tiny }, manifest), /太小/));
  check("缺主体 → 报错", throws(() => C.buildModel({ background: S.background, text: S.text }, manifest), /主体/));
}

// ---------- D. 几何与 GLB ----------
console.log("## 几何与 GLB");
{
  const g = C.DEFAULTS.geometry;
  const per = C.perimeter(g.width, g.height, g.radius);
  let area = 0;
  for (let i = 0; i < per.length; i++) { const [x1, y1] = per[i], [x2, y2] = per[(i + 1) % per.length]; area += x1 * y2 - x2 * y1; }
  const xs = per.map((p) => p[0]), ys = per.map((p) => p[1]);
  check("圆角矩形轮廓：52 个点、逆时针、落在卡面内", per.length === 52 && area > 0 && Math.max(...xs) <= g.width / 2 + 1e-9 && Math.min(...xs) >= -g.width / 2 - 1e-9 && Math.max(...ys) <= g.height / 2 + 1e-9);
  const shapes = C.buildShapes(g);
  const count = (list, v) => list.filter((r) => r === v).length;
  check("三个节点：card（正 / 侧 / 背）、frame（侧边）、gold（金线）", shapes.map((s) => s.key).join() === "card,frame,gold" && count(shapes[0].roles, "front") === 1 && count(shapes[0].roles, "edge") === 52 && count(shapes[0].roles, "back") === 1 && shapes[1].roles.length === 52 && count(shapes[1].roles, "edge") === 52 && shapes[2].roles.length === 52 && count(shapes[2].roles, "gold") === 52);
  const span = (s, k) => Math.max(...s.verts.map((v) => v[k])) - Math.min(...s.verts.map((v) => v[k]));
  // 「内缩 0.17」= 金线外沿离卡边 0.17（外框宽 = 卡宽 − 0.17，与参考仓库的 card.glb 一致）
  check("两道环：外圈贴卡边、带宽 0.06、抬高 0.025；金线外框内缩 0.17、带宽 0.018、抬高 0.026", shapes[1].offset === 0.025 && shapes[2].offset === 0.026 && Math.abs(span(shapes[2], 0) - (g.width - 0.17)) < 1e-9 && Math.abs(span(shapes[2], 1) - (g.height - 0.17)) < 1e-9 && Math.abs(span(shapes[1], 0) - g.width) < 1e-9 && Math.abs(span(shapes[1], 1) - g.height) < 1e-9);

  const glb = built.glb;
  const dv = new DataView(glb.buffer);
  const jsonLen = dv.getUint32(12, true), binLen = dv.getUint32(20 + jsonLen, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)));
  check("GLB 头：magic / 版本 2 / 长度自洽", dv.getUint32(0, true) === 0x46546c67 && dv.getUint32(4, true) === 2 && dv.getUint32(8, true) === glb.length && glb.length === 12 + 8 + jsonLen + 8 + binLen);
  check("JSON 块 / BIN 块按 4 字节对齐", jsonLen % 4 === 0 && binLen % 4 === 0 && new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)).trimEnd().endsWith("}"));
  check("bufferView 全部 4 字节对齐、accessor 数量吻合", json.bufferViews.every((v) => v.byteOffset % 4 === 0) && json.accessors.length === json.bufferViews.length && json.buffers[0].byteLength === binLen);
  const posAcc = json.meshes.flatMap((m) => m.primitives.map((p) => json.accessors[p.attributes.POSITION]));
  check("POSITION accessor 带 min / max", posAcc.length === 5 && posAcc.every((a) => Array.isArray(a.min) && Array.isArray(a.max) && a.min.length === 3 && a.max.length === 3));
  check("材质名 web_<角色>，extras.role 齐全", json.materials.map((m) => m.name).join() === "web_front,web_edge,web_back,web_gold" && json.materials.every((m) => m.extras.role === m.name.slice(4)));
  check("根节点 card-root → card / frame / gold", json.nodes[json.nodes.length - 1].name === "card-root" && json.nodes[json.nodes.length - 1].children.join() === "0,1,2" && json.scenes[0].nodes[0] === json.nodes.length - 1);

  const P = C.parseGlb(glb);
  const key = (p) => p.node + "/" + p.role;
  const prims = Object.fromEntries(P.primitives.map((p) => [key(p), p]));
  check("五个 primitive：card 正/侧/背 + frame + gold", Object.keys(prims).join() === "card/front,card/edge,card/back,frame/edge,gold/gold");
  const front = prims["card/front"], back = prims["card/back"], edge = prims["card/edge"], frame = prims["frame/edge"], gold = prims["gold/gold"];
  check("正面：z=0、法线朝 +z", front.position.every((v, i) => i % 3 !== 2 || v === 0) && front.normal.every((v, i) => i % 3 !== 2 || v === 1));
  check("背面：z=-thickness、法线朝 -z", back.position.every((v, i) => i % 3 !== 2 || Math.abs(v + g.thickness) < 1e-6) && back.normal.every((v, i) => i % 3 !== 2 || v === -1));
  check("侧边：法线水平、位于轮廓上", edge.normal.every((v, i) => i % 3 !== 2 || v === 0) && edge.position.length / 3 === 208);
  const uvOk = (p) => p.uv.every((v, i) => { const x = p.position[(i >> 1) * 3], y = p.position[(i >> 1) * 3 + 1]; return Math.abs(v - (i % 2 === 0 ? x / g.width + 0.5 : 0.5 - y / g.height)) < 1e-6; });
  check("UV = 整卡平面投影（v=0 在图的顶边）", [front, back, edge, frame, gold].every(uvOk));
  check("节点平移：frame z=0.025、gold z=0.026", frame.translation[2] === 0.025 && gold.translation[2] === 0.026 && front.translation.join() === "0,0,0");
  check("索引为扇形三角化、无越界", P.primitives.every((p) => { let ok = true; for (let i = 0; i < p.indices.length; i += 3) for (let k = 0; k < 3; k++) if (p.indices[i + k] >= p.position.length / 3) ok = false; return ok && p.indices.length % 3 === 0; }));
}

// ---------- E. 视差（2.5D） ----------
console.log("## 视差");
{
  const P = manifest.parallax, A = manifest.safeArea;
  const near = (a, b) => Math.abs(a - b) < 1e-12;
  const su0 = C.subjectUV([0.25, 0.75], P, A, [0, 0, 1]);
  check("正视：su = ((uv-.5)·1.25+.5)·1.12 + offset", near(su0[0], ((0.25 - 0.5) * 1.25 + 0.5) * 1.12 - 0.06) && near(su0[1], ((0.75 - 0.5) * 1.25 + 0.5) * 1.12 - 0.085));
  const v = [Math.sin(0.5), 0, Math.cos(0.5)];
  const s1 = C.subjectUV([0.5, 0.5], P, A, v), b1 = C.backgroundUV([0.5, 0.5], P, v);
  check("转视角：主体与背景反向平移（主体在前、背景更深）", near(s1[0] - (0.5 * 1.12 - 0.06), (Math.sin(0.5) / Math.cos(0.5)) * P.subjectDepth * 0.14 * 1.12) && near(b1[0] - 0.5, (Math.sin(0.5) / Math.cos(0.5)) * -0.1 * 0.14));
  const graze = C.parallax([0.5, 0.5], 1, 0.4, [Math.sin(1.5), 0, Math.cos(1.5)]);
  check("掠射角：除数被 max(|view.z|, .35) 限住", near(graze[0] - 0.5, Math.sin(1.5) / 0.35 * 0.4 * 0.14));
  // 主体图整张落在卡面内（不出界）：su 的逆映射把 [0,1]² 映到卡面 uv
  const inv = (t, view) => { const p = (t - A.offset[0]) / A.scale; return (p - 0.5 - (view[0] / Math.max(Math.abs(view[2]), 0.35)) * P.subjectDepth * 0.14) / P.subjectScale + 0.5; };
  const invY = (t, view) => { const p = (t - A.offset[1]) / A.scale; return (p - 0.5 - (view[1] / Math.max(Math.abs(view[2]), 0.35)) * P.subjectDepth * 0.14) / P.subjectScale + 0.5; };
  let ok = true;
  for (const yaw of [-0.6, -0.3, 0, 0.3, 0.6]) for (const pitch of [-0.3, 0, 0.3]) {
    const view = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    if (!(inv(0, view) >= 0 && inv(1, view) <= 1 && invY(0, view) >= 0 && invY(1, view) <= 1)) ok = false;
  }
  check("主体图整张都在卡面内（视角 ±0.6 / ±0.3 rad）", ok);
  check("inside()：采样坐标出界就裁掉", C.inside([0.5, 0.5]) === 1 && C.inside([-0.01, 0.5]) === 0 && C.inside([0.5, 1.01]) === 0);
  check("坐标约定：toUp / toDown 互逆（GLB 的 v=0 在顶边 ↔ 视差用的卡面 uv 是 y 向上）", C.toDown(C.toUp([0.2, 0.7])).every((v, i) => Math.abs(v - [0.2, 0.7][i]) < 1e-12) && Math.abs(C.toUp([0.2, 0.7])[1] - 0.3) < 1e-12);
}

// ---------- F. 一条命令 ----------
console.log("## 一条命令");
const run = (args) => spawnSync(process.execPath, [path.join(ROOT, "pipeline", "build.mjs"), ...args], { cwd: ROOT, encoding: "utf8" });
{
  const out = path.join(tmp, "models");
  const r = run([path.join(ROOT, "assets", "model-sample"), "--out", out]);
  const dir = path.join(out, "model-sample");
  const files = fs.existsSync(dir) ? fs.readdirSync(path.join(dir, "layers")).sort().join() + "|" + fs.readdirSync(dir).sort().join() : "";
  check("示例素材 → 模型目录（退出码 0）", r.status === 0 && files === "background.png,lineart.png,subject.png,text.png|card.glb,layers,model.json", r.stdout.trim().split("\n").pop());
  const mj = JSON.parse(fs.readFileSync(path.join(dir, "model.json"), "utf8"));
  check("model.json：尺寸 / 图层名 / 角色 / 视差参数", mj.size.join() === "624,936" && Object.keys(mj.layers).join() === C.LAYERS.join() && mj.roles.join() === "web_front,web_edge,web_back,web_gold" && mj.parallax.subjectScale === 1.25 && mj.geometry.file === "card.glb" && mj.geometry.width === 6.3);
  const same = C.LAYERS.every((n) => { const a = decodePNG(fs.readFileSync(path.join(dir, mj.layers[n]))); return a.width === L[n].width && a.height === L[n].height && a.data.every((v, i) => v === L[n].data[i]); });
  check("落盘的 layers/*.png 与流水线输出一致", same);
  check("落盘的 card.glb 可读回，五个 primitive", C.parseGlb(new Uint8Array(fs.readFileSync(path.join(dir, "card.glb")))).primitives.length === 5);

  // 四张图齐全（含线描图文件）的素材目录
  const asset = path.join(tmp, "asset4");
  fs.mkdirSync(path.join(asset, "source"), { recursive: true });
  const ink = C.makeImage(624, 936, [255, 255, 255, 255]);
  for (let y = 380; y < 560; y++) for (let x = 280; x < 344; x++) { const i = (y * 624 + x) * 4; ink.data[i] = ink.data[i + 1] = ink.data[i + 2] = 30; }
  await fs.promises.writeFile(path.join(asset, "source", "bg.png"), await encodePNG(S.background));
  await fs.promises.writeFile(path.join(asset, "source", "sub.png"), await encodePNG(S.subject));
  await fs.promises.writeFile(path.join(asset, "source", "txt.png"), await encodePNG(S.text));
  await fs.promises.writeFile(path.join(asset, "source", "line.png"), await encodePNG(ink));
  await fs.promises.writeFile(path.join(asset, "card.json"), JSON.stringify({ id: "four-images", source: { background: "bg.png", subject: "sub.png", text: "txt.png", lineart: "line.png" } }));
  const r4 = run([asset, "--out", out]);
  const la = decodePNG(fs.readFileSync(path.join(out, "four-images", "layers", "lineart.png")));
  check("四张图 + 最小清单 → 模型目录", r4.status === 0 && la.data[(400 * 624 + 300) * 4] === 30 && la.data[0] === 255, r4.stdout.trim().split("\n").pop());

  // 坏输入：报错、不产出
  const bad = path.join(tmp, "bad-size");
  fs.mkdirSync(path.join(bad, "source"), { recursive: true });
  await fs.promises.writeFile(path.join(bad, "source", "bg.png"), await encodePNG(S.background));
  await fs.promises.writeFile(path.join(bad, "source", "sub.png"), await encodePNG(S.subject));
  await fs.promises.writeFile(path.join(bad, "source", "txt.png"), await encodePNG(C.makeImage(600, 900, [0, 0, 0, 255])));
  await fs.promises.writeFile(path.join(bad, "card.json"), JSON.stringify({ id: "bad-size", source: { background: "bg.png", subject: "sub.png", text: "txt.png" } }));
  const rb = run([bad, "--out", out]);
  check("尺寸不一致 → 退出码 1、不产出目录", rb.status === 1 && /构建失败.*600×900.*624×936/.test(rb.stderr) && !fs.existsSync(path.join(out, "bad-size")) && !fs.readdirSync(out).some((n) => n.includes("staging")), rb.stderr.trim());
  const fake = path.join(tmp, "bad-cutout");
  fs.mkdirSync(path.join(fake, "source"), { recursive: true });
  const checker = clone(S.subject);
  for (let y = 0; y < checker.height; y++) for (let x = 0; x < checker.width; x++) { const i = (y * checker.width + x) * 4; const v = ((x >> 4) + (y >> 4)) % 2 ? 235 : 205; checker.data[i] = checker.data[i + 1] = checker.data[i + 2] = v; checker.data[i + 3] = 255; }
  await fs.promises.writeFile(path.join(fake, "source", "bg.png"), await encodePNG(S.background));
  await fs.promises.writeFile(path.join(fake, "source", "sub.png"), await encodePNG(checker));
  await fs.promises.writeFile(path.join(fake, "source", "txt.png"), await encodePNG(S.text));
  await fs.promises.writeFile(path.join(fake, "card.json"), JSON.stringify({ id: "bad-cutout", source: { background: "bg.png", subject: "sub.png", text: "txt.png" } }));
  const rf = run([fake, "--out", out]);
  check("主体是假抠图 → 退出码 1、不产出目录", rf.status === 1 && /构建失败.*棋盘格/.test(rf.stderr) && !fs.existsSync(path.join(out, "bad-cutout")), rf.stderr.trim());
  const rm = run([path.join(tmp, "nope"), "--out", out]);
  check("没有清单 → 退出码 1", rm.status === 1 && /找不到清单/.test(rm.stderr));
}

// ---------- G. 预装模型（assets/models/，页面直接读取） ----------
console.log("## 预装模型");
{
  const dir = path.join(ROOT, "assets", "models");
  const idx = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
  check("index.json 列出两个预装模型", idx.models.map((m) => m.id).join() === "model-sample,mega-diancie" && idx.models.every((m) => fs.existsSync(path.join(dir, m.thumb))));
  for (const m of idx.models) {
    const d = path.join(dir, m.id);
    const mj = JSON.parse(fs.readFileSync(path.join(d, "model.json"), "utf8"));
    const layers = Object.fromEntries(C.LAYERS.map((n) => [n, decodePNG(fs.readFileSync(path.join(d, mj.layers[n])))]));
    let report = null, err = "";
    try { report = C.validateLayers(layers); } catch (e) { err = e.message; }
    const prims = C.parseGlb(new Uint8Array(fs.readFileSync(path.join(d, mj.geometry.file)))).primitives;
    check(`${m.id}：model.json + card.glb（5 个 primitive）+ 4 张通过校验的图层`, mj.title === m.title && !err && report && prims.length === 5 && mj.size.join() === `${layers.background.width},${layers.background.height}` && mj.parallax.subjectScale === 1.25 && mj.parallax.subjectDepth === 0.5 && mj.safeArea.scale === 1.12, err || `${mj.size.join("×")}`);
  }
  // 示例水晶 = 用仓库里的示例素材重新构建一遍，应逐像素一致
  const src = path.join(ROOT, "assets", "model-sample");
  const inputs = Object.fromEntries(["background", "subject", "text"].map((n) => [n, decodePNG(fs.readFileSync(path.join(src, "source", { background: "背景.png", subject: "主体.png", text: "文字.png" }[n])))]));
  const fresh = C.buildModel(inputs, C.loadManifest(JSON.parse(fs.readFileSync(path.join(src, "card.json"), "utf8"))));
  const same = C.LAYERS.every((n) => { const a = decodePNG(fs.readFileSync(path.join(dir, "model-sample", "layers", n + ".png"))); return a.data.every((v, i) => v === fresh.layers[n].data[i]); });
  check("示例水晶与「用示例素材重新构建」逐像素一致（可再生）", same);
}

// ---------- H. PNG / ZIP ----------
console.log("## PNG / ZIP");
{
  const rt = decodePNG(await encodePNG(S.subject));
  check("PNG 往返（RGBA）逐像素一致", rt.width === S.subject.width && rt.height === S.subject.height && rt.data.every((v, i) => v === S.subject.data[i]));
  {
    // 块结构与 CRC 用 Node 自带的 zlib.crc32 独立核对（自己的解码器不查 CRC，不能只靠往返测试）
    const ok = [];
    for (const [name, img] of [["RGBA", S.subject], ["RGB", S.background]]) {
      const buf = Buffer.from(await encodePNG(img));
      let off = 8, good = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && off === 8;
      const names = [];
      while (good && off + 8 <= buf.length) {
        const len = buf.readUInt32BE(off), type = buf.toString("latin1", off + 4, off + 8);
        names.push(type);
        if ((zlib.crc32(buf.subarray(off + 4, off + 8 + len)) >>> 0) !== buf.readUInt32BE(off + 8 + len)) good = false;
        if (type === "IHDR" && (buf[off + 8 + 8] !== 8 || buf[off + 8 + 9] !== (name === "RGBA" ? 6 : 2))) good = false;
        off += 12 + len;
      }
      ok.push(good && off === buf.length && names.join() === "IHDR,IDAT,IEND");
    }
    check("PNG 编码：签名 / IHDR-IDAT-IEND / 每块 CRC 正确（zlib.crc32 核对）", ok.every(Boolean));
  }
  const raw = (w, h, depth, type, rows, extra = []) => {
    const chunk = (name, body) => { const len = Buffer.alloc(4); len.writeUInt32BE(body.length); const td = Buffer.concat([Buffer.from(name, "latin1"), body]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0); return Buffer.concat([len, td, crc]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = depth; ihdr[9] = type;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), ...extra.map(([n, b]) => chunk(n, b)), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
  };
  const g8 = decodePNG(raw(2, 1, 8, 0, [Buffer.from([0, 10, 200])]));
  const p8 = decodePNG(raw(2, 1, 8, 3, [Buffer.from([0, 0, 1])], [["PLTE", Buffer.from([255, 0, 0, 0, 255, 0])], ["tRNS", Buffer.from([255, 128])]]));
  const g16 = decodePNG(raw(1, 1, 16, 4, [Buffer.from([0, 0x80, 0x00, 0x40, 0x00])]));
  const rgb = decodePNG(raw(1, 1, 8, 2, [Buffer.from([0, 1, 2, 3])]));
  check("PNG 解码：灰度 / 调色板 + tRNS / 16 位灰度 + alpha / RGB", g8.data.join() === "10,10,10,255,200,200,200,255" && p8.data.join() === "255,0,0,255,0,255,0,128" && g16.data.join() === "128,128,128,64" && rgb.data.join() === "1,2,3,255");
  const zip = await C.modelArchive(built, (b) => new Uint8Array(zlib.deflateSync(b)));
  const zv = new DataView(zip.buffer);
  const names = [], crcs = [];
  let o = 0, ok = true;
  while (zv.getUint32(o, true) === 0x04034b50) {
    const n = zv.getUint16(o + 26, true), size = zv.getUint32(o + 18, true);
    names.push(new TextDecoder().decode(zip.subarray(o + 30, o + 30 + n)));
    const body = zip.subarray(o + 30 + n, o + 30 + n + size);
    crcs.push(C.crc32(body) === zv.getUint32(o + 14, true));
    if (names[names.length - 1].startsWith("layers/")) { const im = decodePNG(body); if (im.width !== 624 || im.height !== 936) ok = false; }
    o += 30 + n + size;
  }
  const cdOff = o;
  let files = 0;
  while (zv.getUint32(o, true) === 0x02014b50) { o += 46 + zv.getUint16(o + 28, true); files++; }
  const end = zv.getUint32(o, true) === 0x06054b50 && zv.getUint16(o + 10, true) === files && zv.getUint32(o + 12, true) === o - cdOff && zv.getUint32(o + 16, true) === cdOff && o + 22 === zip.length;
  check("模型 ZIP：card.glb + 4 张图层 + model.json，CRC / 中央目录 / 结尾记录正确", names.join() === "card.glb,layers/subject.png,layers/background.png,layers/text.png,layers/lineart.png,model.json" && crcs.every(Boolean) && ok && end && files === 6);
}

// ---------- I. 与参考仓库对照（存在才跑；只读，不改它） ----------
const REF = path.join(ROOT, "..", "holo-card-studio");
if (fs.existsSync(path.join(REF, "assets", "mega-diancie", "card.json"))) {
  console.log("## 与 holo-card-studio 的 mega-diancie 对照");
  const out = path.join(tmp, "ref");
  const r = run([path.join(REF, "assets", "mega-diancie"), "--out", out]);
  const dir = path.join(out, "mega-diancie");
  const refDir = path.join(REF, "models", "mega-diancie");
  const diff = (name) => {
    const a = decodePNG(fs.readFileSync(path.join(dir, "layers", name + ".png"))), b = decodePNG(fs.readFileSync(path.join(refDir, "layers", name + ".png")));
    let sum = 0, max = 0;
    for (let i = 0; i < a.data.length; i += 4) for (let k = 0; k < 3; k++) { const d = Math.abs(a.data[i + k] - b.data[i + k]); sum += d; if (d > max) max = d; }
    return { mean: sum / (a.width * a.height * 3), max };
  };
  const ds = ["subject", "background", "text"].map(diff);
  check("主体 / 背景 / 文字图层与参考产物逐像素一致", r.status === 0 && ds.every((d) => d.max === 0), ds.map((d) => d.mean.toFixed(3)).join(" / "));
  const dl = diff("lineart");
  check("线描图与参考产物一致（推导算法允许细微差别）", dl.mean < 1 && dl.max <= 16, `mean ${dl.mean.toFixed(3)} max ${dl.max}`);
  const mine = C.parseGlb(new Uint8Array(fs.readFileSync(path.join(dir, "card.glb")))), ref = C.parseGlb(new Uint8Array(fs.readFileSync(path.join(refDir, "card.glb"))));
  const key = (p) => p.node + "/" + p.role;
  let same = mine.primitives.length === ref.primitives.length, uvSame = true, goldUvMax = 0;
  for (const p of ref.primitives) {
    const q = mine.primitives.find((x) => key(x) === key(p));
    if (!q || q.material !== p.material || q.translation.join() !== p.translation.join() || q.position.length !== p.position.length || q.indices.length !== p.indices.length) { same = false; break; }
    for (const [a, b] of [[q.position, p.position], [q.normal, p.normal], [q.indices, p.indices]]) for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { same = false; break; }
    for (let i = 0; i < q.uv.length; i++) { const d = Math.abs(q.uv[i] - p.uv[i]); if (d > 0) uvSame = false; if (key(p) === "gold/gold" && d > goldUvMax) goldUvMax = d; }
  }
  check("card.glb 与参考产物逐顶点一致（节点 / 角色 / 位置 / 法线 / 索引）", same);
  // 参考仓库里金线环的 UV 是按它自己的外框投影的；这里按约定统一用整卡平面投影（上面已断言），所以只有金线的 UV 与参考不同
  check("UV：card / frame 与参考一致；gold 按整卡投影（与参考相差 ≤ 0.028）", (uvSame || goldUvMax > 0) && goldUvMax <= 0.028, `gold UV 最大差 ${goldUvMax.toFixed(4)}`);
  const nonGold = ref.primitives.filter((p) => key(p) !== "gold/gold").every((p) => { const q = mine.primitives.find((x) => key(x) === key(p)); return q.uv.every((v, i) => v === p.uv[i]); });
  check("UV：card / frame 的 UV 与参考逐值一致", nonGold);
  const mj = JSON.parse(fs.readFileSync(path.join(dir, "model.json"), "utf8")), rj = JSON.parse(fs.readFileSync(path.join(refDir, "model.json"), "utf8"));
  check("model.json 的几何 / 角色 / 尺寸 / 视差 / 安全区与参考一致", JSON.stringify(mj.geometry) === JSON.stringify(rj.geometry) && mj.roles.join() === rj.roles.join() && mj.size.join() === rj.size.join() && JSON.stringify(mj.parallax) === JSON.stringify(rj.parallax) && JSON.stringify(mj.safeArea) === JSON.stringify(rj.safeArea));
} else {
  console.log("（跳过：旁边没有 holo-card-studio）");
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail === 0 ? `ALL PASS（${total} 项）` : `${fail} FAIL / ${total}`);
process.exit(fail === 0 ? 0 : 1);
