/* capture_site.mjs — 页面整体校验与留证：结构/版本/页脚、奶油乳胶主题（浅/深/D 键/持久化）、
 * 效果切换、2D 预览、3D 自由视角（拖拽/重置/自动旋转）、PNG 导出（真实下载）、无横向溢出、无页面错误。
 * 前置: node test/with-browser.mjs test/capture_site.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newTab, connect, sleep } from "./cdp.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +process.env.PORT || 8767;
const CDP = +process.env.CDP_PORT || 9222;
const SITE = `http://localhost:${PORT}/`;
const OUT = path.join(ROOT, "docs", "analysis", "shots");
const DL = path.join(ROOT, ".chrome-test", "downloads");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(DL, { recursive: true });

let fail = 0;
const check = (name, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

const tab = await newTab("about:blank", CDP);
const c = connect(tab.webSocketDebuggerUrl);
await c.open;
await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Log.enable");
await c.send("Network.enable"); await c.send("Network.setCacheDisabled", { cacheDisabled: true });
await c.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await c.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DL, eventsEnabled: true });

async function shot(name) {
  await sleep(500);
  const s = await c.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(s.data, "base64"));
  console.log("saved", name);
}
async function load(query) {
  await c.send("Page.navigate", { url: SITE + "?" + query });
  await c.waitEvent("Page.loadEventFired");
  await c.until(`!!(window.HoloApp && HoloApp.state.a && HoloApp.state.b && HoloApp.renderer && HoloApp.renderer.hasImages())`, 60000);
  await sleep(300);
}
const state = () => c.eval(`JSON.stringify({
  dark: document.documentElement.classList.contains('dark'), stored: localStorage.getItem('holocard-theme'),
  badge: document.getElementById('versionBadge').textContent, footer: document.getElementById('footerVersion').textContent,
  h1: document.querySelector('.brand h1').textContent, title: document.title,
  footHint: document.querySelector('.foot .hint').textContent,
  radius: getComputedStyle(document.documentElement).getPropertyValue('--radius').trim(),
  raised: getComputedStyle(document.documentElement).getPropertyValue('--neu-raised').trim().length > 0,
  overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  effect: document.getElementById('effect').value, emission: document.getElementById('emission').value,
  statEffect: document.getElementById('statEffect').textContent, statSize: document.getElementById('statSize').textContent,
  view: document.querySelector('#viewToggle .seg-btn.active').dataset.view
})`);

// ---------- 1) 结构 / 版本 / 主题 ----------
await load("preset=Claude&b=DeepSeek&effect=twin&fix=1&yaw=0.1&pitch=0.04");
await c.eval(`localStorage.setItem('holocard-theme','light'); document.documentElement.classList.remove('dark')`);
let s = JSON.parse(await state());
check("浅色默认（无 .dark）", s.dark === false && s.stored === "light", JSON.stringify({ dark: s.dark, stored: s.stored }));
check("版本徽章 === 页脚版本", s.badge === s.footer && /^v\d+\.\d+\.\d+$/.test(s.badge), s.badge);
check("标题「镭射卡生成器」+ <title> 同步", s.h1 === "镭射卡生成器" && s.title.includes("镭射卡生成器") && s.title.includes("HoloCard"), s.title);
check("页脚署名 开发者:Veyr", s.footHint === "开发者:Veyr", s.footHint);
check("页面不出现 blend 字样", await c.eval(`!document.body.innerText.match(/blend/i)`), await c.eval(`(document.body.innerText.match(/.{0,12}blend.{0,12}/i) || [""])[0]`));
check("效果参数下没有介绍文字", await c.eval(`!document.getElementById("effectInfo")`));
const thumbs = await c.eval(`JSON.stringify([...document.querySelectorAll('#presetGrid .preset')].map(b => b.dataset.id + ':' + getComputedStyle(b.querySelector('img')).objectPosition))`);
check("素材缩略图顶部对齐（露出主体头部）；哈基米按素材下移", thumbs === JSON.stringify(["Claude:50% 0%", "DeepSeek:50% 0%", "Gemini:50% 0%", "GPT:50% 0%", "Grok:50% 0%", "Kimi:50% 0%", "Qwen:50% 0%", "Hakimi:50% 65%", "Blank:50% 0%"]), thumbs);
check("奶油乳胶 token 已加载（--radius 1rem、--neu-raised）", s.radius === "1rem" && s.raised, `radius=${s.radius}`);
check("无横向溢出", s.overflowX <= 0, "overflowX=" + s.overflowX);
check("默认效果 彩虹镭射 / 发光 4.5 / 2D", s.effect === "twin" && s.emission === "4.5" && s.view === "2d" && s.statEffect === "效果 彩虹镭射" && await c.eval(`document.querySelector("#effect option[value=twin]").textContent === "彩虹镭射"`), JSON.stringify({ effect: s.effect, emission: s.emission, view: s.view, stat: s.statEffect }));
await shot("site_2d_twin_light.png");

await c.eval(`document.getElementById('themeToggle').click()`);
await sleep(300);
s = JSON.parse(await state());
check("点击切换 → 深色 + 持久化", s.dark === true && s.stored === "dark");
await shot("site_2d_twin_dark.png");
await c.eval(`document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'d',bubbles:true}))`);
await sleep(300);
s = JSON.parse(await state());
check("D 键 → 浅色", s.dark === false && s.stored === "light");
await c.eval(`document.getElementById('themeToggle').click()`);
await c.send("Page.reload");
await c.waitEvent("Page.loadEventFired");
await c.until(`!!(window.HoloApp && HoloApp.state.a && HoloApp.state.b)`, 60000);
await sleep(300);
s = JSON.parse(await state());
check("刷新后仍为深色（持久化）", s.dark === true && s.stored === "dark");
await c.eval(`localStorage.setItem('holocard-theme','light'); document.documentElement.classList.remove('dark')`);

// ---------- 2) 效果切换 / 背景 ----------
await load("preset=Claude&b=DeepSeek&effect=twin&fix=1&yaw=-0.12&pitch=0.03");
await c.eval(`(() => { const e = document.getElementById('effect'); e.value = 'dense'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await sleep(400);
s = JSON.parse(await state());
check("切换到 密集镭射：发光默认回到 2.0", s.effect === "dense" && +s.emission === 2 && s.statEffect.includes("密集镭射"), JSON.stringify({ effect: s.effect, emission: s.emission, stat: s.statEffect }));
await shot("site_2d_dense_light.png");
await c.eval(`(() => { const e = document.getElementById('background'); e.value = 'transparent'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await sleep(300);
await shot("site_2d_dense_transparent.png");
await c.eval(`(() => { const e = document.getElementById('background'); e.value = 'dark'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);

// ---------- 3) 2D 导出（真实下载） ----------
const size0 = JSON.parse(await c.eval(`JSON.stringify([HoloApp.renderer.canvas.width, HoloApp.renderer.canvas.height])`));
const before = new Set(fs.readdirSync(DL));
await c.eval(`document.getElementById('downloadBtn').click()`);
let file = null;
for (let i = 0; i < 100 && !file; i++) {
  await sleep(200);
  const f = fs.readdirSync(DL).find((n) => !before.has(n) && n.endsWith(".png"));
  if (f) { try { const st = fs.statSync(path.join(DL, f)); if (st.size > 10000) file = f; } catch (e) { /* 还在写 */ } }
}
if (file) {
  const buf = fs.readFileSync(path.join(DL, file));
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  check("下载 PNG：1620×2880", buf.readUInt32BE(0) === 0x89504e47 && w === 1620 && h === 2880, `${file} ${w}x${h} ${(buf.length / 1024).toFixed(0)}KB`);
  fs.rmSync(path.join(DL, file));
} else check("下载 PNG", false, "没有等到下载文件");
const cv = JSON.parse(await c.eval(`JSON.stringify([HoloApp.renderer.canvas.width, HoloApp.renderer.canvas.height])`));
check("导出后画布恢复预览尺寸", cv[0] === size0[0] && cv[1] === size0[1], cv.join("×") + "（导出前 " + size0.join("×") + "）");

// ---------- 4) 3D 自由视角 ----------
await c.eval(`document.querySelector('#viewToggle .seg-btn[data-view="3d"]').click()`);
await c.until(`!!(HoloApp.viewer && HoloApp.viewer.canvas.width > 100)`, 30000);
await sleep(600);
const cam0 = JSON.parse(await c.eval(`JSON.stringify(HoloApp.viewer.camera.position.toArray())`));
const mean3d = await c.eval(`(() => { const p = HoloApp.viewer.renderer.readPixels(); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i+1] + p[i+2]; return s / (p.length / 4 * 3); })()`);
check("3D 视图渲染非黑", mean3d > 5, "mean=" + mean3d.toFixed(1));
const box = JSON.parse(await c.eval(`JSON.stringify((() => { const r = HoloApp.viewer.canvas.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })())`));
await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box[0], y: box[1], button: "left", clickCount: 1 });
for (let i = 1; i <= 8; i++) { await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box[0] + i * 12, y: box[1] + i * 4, button: "left", buttons: 1 }); await sleep(30); }
await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box[0] + 96, y: box[1] + 32, button: "left", clickCount: 1 });
await sleep(700);
const cam1 = JSON.parse(await c.eval(`JSON.stringify(HoloApp.viewer.camera.position.toArray())`));
const moved = Math.hypot(cam1[0] - cam0[0], cam1[1] - cam0[1], cam1[2] - cam0[2]);
check("拖拽改变视角", moved > 0.2, `moved=${moved.toFixed(3)}`);
await shot("site_3d_dense_light.png");
await c.eval(`document.getElementById('resetViewBtn').click()`);
await sleep(500);
const cam2 = JSON.parse(await c.eval(`JSON.stringify(HoloApp.viewer.camera.position.toArray())`));
check("重置视角回到默认", Math.hypot(cam2[0] - cam0[0], cam2[1] - cam0[1], cam2[2] - cam0[2]) < 0.05, JSON.stringify(cam2.map((v) => +v.toFixed(3))));
// 右键平移：卡片连同特效整体在屏幕上平移（像素逐一对应），相机不动；之后旋转仍然绕卡片中心
const grab3d = () => c.eval(`(() => { const v = HoloApp.viewer, r = v.renderer; v._renderOnce(); const p = r.readPixels(); let s = ""; for (let i = 0; i < p.length; i += 0x8000) s += String.fromCharCode.apply(null, p.subarray(i, i + 0x8000)); return btoa(s); })()`);
const center3d = () => c.eval(`(() => { const v = HoloApp.viewer, cam = v.camera, W = v.canvas.width, H = v.canvas.height; cam.updateMatrixWorld(true); const e = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).elements, w = e[15]; return JSON.stringify({ x: (e[12] / w * 0.5 + 0.5) * W, y: (1 - (e[13] / w * 0.5 + 0.5)) * H, W, H, target: v.controls.target.toArray(), pan: [v.pan.x, v.pan.y], cam: cam.position.toArray() }); })()`);
await c.eval(`HoloApp.viewer.setActive(false)`); // 停掉渲染循环，逐帧比较
const panA = Buffer.from(await grab3d(), "base64");
const pc0 = JSON.parse(await center3d());
await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box[0], y: box[1], button: "right", buttons: 2, clickCount: 1 });
for (let i = 1; i <= 6; i++) { await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box[0] + i * 10, y: box[1] + i * 4, button: "right", buttons: 2 }); await sleep(30); }
await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box[0] + 60, y: box[1] + 24, button: "right", buttons: 0, clickCount: 1 });
await sleep(200);
const panB = Buffer.from(await grab3d(), "base64");
const pc1 = JSON.parse(await center3d());
{
  const dx = Math.round(pc1.pan[0]), dy = Math.round(pc1.pan[1]), { W, H } = pc1;
  let bad = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const xx = x + dx, yy = y + dy;
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const a = ((H - 1 - y) * W + x) * 4, b = ((H - 1 - yy) * W + xx) * 4;
    n++;
    if (Math.abs(panA[a] - panB[b]) + Math.abs(panA[a + 1] - panB[b + 1]) + Math.abs(panA[a + 2] - panB[b + 2]) > 3) bad++;
  }
  const camSame = Math.hypot(pc1.cam[0] - pc0.cam[0], pc1.cam[1] - pc0.cam[1], pc1.cam[2] - pc0.cam[2]) < 1e-6;
  check("右键平移：卡片连同特效整体平移（平移前后像素逐一对应），相机不动", dx === 60 && dy === 24 && camSame && bad === 0 && n > 100000, `平移 (${dx}, ${dy}) 像素，比较 ${n} 像素，不一致 ${bad}`);
  check("平移后卡片中心在屏幕上的位置 = 画布中心 + 平移量", Math.abs(pc1.x - (pc1.W / 2 + dx)) < 1 && Math.abs(pc1.y - (pc1.H / 2 + dy)) < 1 && pc1.target.join() === "0,0,0", `中心 (${pc1.x.toFixed(1)}, ${pc1.y.toFixed(1)})，画布中心 (${pc1.W / 2}, ${pc1.H / 2})`);
}
await c.eval(`HoloApp.viewer.setActive(true)`);
await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box[0], y: box[1], button: "left", clickCount: 1 });
for (let i = 1; i <= 6; i++) { await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box[0] + i * 10, y: box[1] + i * 3, button: "left", buttons: 1 }); await sleep(30); }
await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box[0] + 60, y: box[1] + 18, button: "left", clickCount: 1 });
await sleep(900);
const pc2 = JSON.parse(await center3d());
check("平移后再旋转：旋转轴仍是卡片中心（原点投影位置不变），视角确实转了", Math.abs(pc2.x - pc1.x) < 1 && Math.abs(pc2.y - pc1.y) < 1 && pc2.target.join() === "0,0,0" && Math.hypot(pc2.cam[0] - pc1.cam[0], pc2.cam[1] - pc1.cam[1], pc2.cam[2] - pc1.cam[2]) > 0.2, `中心 (${pc2.x.toFixed(1)}, ${pc2.y.toFixed(1)})，相机移动 ${Math.hypot(pc2.cam[0] - pc1.cam[0], pc2.cam[1] - pc1.cam[1], pc2.cam[2] - pc1.cam[2]).toFixed(2)}`);
await c.eval(`document.getElementById('resetViewBtn').click()`);
await sleep(500);
const pc3 = JSON.parse(await center3d());
check("重置视角：平移归零", pc3.pan[0] === 0 && pc3.pan[1] === 0 && Math.abs(pc3.x - pc3.W / 2) < 1 && Math.abs(pc3.y - pc3.H / 2) < 1, `平移 (${pc3.pan.join(", ")})`);
await c.eval(`document.getElementById('autoSway').click()`);
await sleep(900);
const sw3 = JSON.parse(await c.eval(`JSON.stringify({ on: HoloApp.viewer.sway, yaw: HoloApp.viewer._swayPose && HoloApp.viewer._swayPose.yaw, autoRotate: HoloApp.viewer.controls.autoRotate })`));
check("3D「自动摆动」开关生效（左右摆动，不是自动旋转）", sw3.on && Math.abs(sw3.yaw) <= 0.45 && sw3.autoRotate !== true, JSON.stringify(sw3));
await c.eval(`document.getElementById('autoSway').click()`);
await c.eval(`(() => { const e = document.getElementById('effect'); e.value = 'twin'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await sleep(600);
await c.eval(`document.querySelector('#viewToggle .seg-btn[data-view="2d"]').click()`);
await sleep(400);
s = JSON.parse(await state());
check("切回 2D 预览", s.view === "2d" && s.effect === "twin");

// ---------- 5) 单卡工作区：玻璃碎片 ----------
await c.eval(`document.querySelector("#modeToggle [data-mode=single]").click()`);
await sleep(500);
check("单卡：槽位 B 隐藏、玻璃碎片可选", await c.eval(`document.getElementById("slotB").hidden && !document.querySelector("#effect option[value=glass]").hidden && document.getElementById("aTitle").textContent === "图片"`));
await c.eval(`(() => { const e = document.getElementById("effect"); e.value = "glass"; e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
await sleep(500);
s = JSON.parse(await state());
check("单卡 + 玻璃碎片：发光默认 10", s.effect === "glass" && +s.emission === 10 && s.statEffect.includes("玻璃碎片镭射"), JSON.stringify({ effect: s.effect, emission: s.emission }));
check("单卡 + 玻璃碎片：底图亮度滑杆默认 0.5、量程 0–2", await c.eval(`(() => { const b = document.getElementById("base"); return !document.getElementById("baseField").hidden && +b.value === 0.5 && b.min === "0" && b.max === "2"; })()`));
const meanNow = () => c.eval(`(() => { const p = HoloApp.readPixels(); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i + 1] + p[i + 2]; return s / (p.length / 4 * 3); })()`);
const m05 = await meanNow();
await c.eval(`(() => { const b = document.getElementById("base"); b.value = 0; b.dispatchEvent(new Event("input", { bubbles: true })); })()`);
await sleep(300);
const m0 = await meanNow();
check("底图亮度 0（.blend 原样）明显更暗", m0 < m05 - 10, `mean ${m0.toFixed(1)} < ${m05.toFixed(1)}`);
await c.eval(`(() => { const b = document.getElementById("base"); b.value = 0.5; b.dispatchEvent(new Event("input", { bubbles: true })); })()`);
await sleep(300);
await shot("site_2d_single_glass_light.png");
await c.eval(`document.querySelector('#viewToggle .seg-btn[data-view="3d"]').click()`);
await c.until(`!!(HoloApp.viewer && HoloApp.viewer.canvas.width > 100)`, 30000);
await sleep(700);
await shot("site_3d_single_glass_light.png");
await c.eval(`document.querySelector('#viewToggle .seg-btn[data-view="2d"]').click()`);
await sleep(300);
await c.eval(`(() => { const e = document.getElementById("effect"); e.value = "twin"; e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
await sleep(400);
await shot("site_2d_single_twin_light.png");

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
