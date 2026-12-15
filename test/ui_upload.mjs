/* ui_upload.mjs — 「用户输入」来源：真实驱动文件上传槽位 + 内置素材点击/槽位选择/清除 B。
 * 前置: node test/with-browser.mjs test/ui_upload.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newTab, connect, sleep } from "./cdp.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +process.env.PORT || 8767;
const CDP = +process.env.CDP_PORT || 9222;
const OUT = path.join(ROOT, "docs", "analysis", "shots");
fs.mkdirSync(OUT, { recursive: true });

let fail = 0;
const check = (name, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

const tab = await newTab("about:blank", CDP);
const c = connect(tab.webSocketDebuggerUrl);
await c.open;
await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Log.enable"); await c.send("DOM.enable");
await c.send("Network.enable"); await c.send("Network.setCacheDisabled", { cacheDisabled: true });
await c.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await c.send("Page.navigate", { url: `http://localhost:${PORT}/` });
await c.waitEvent("Page.loadEventFired");
await c.until(`!!window.HoloApp`, 30000);

const snap = async () => JSON.parse(await c.eval(`JSON.stringify({
  a: document.getElementById('aName').textContent, b: document.getElementById('bName').textContent,
  aPrev: !document.getElementById('aPreview').hidden, bPrev: !document.getElementById('bPreview').hidden,
  stats: document.getElementById('statImages').textContent, ph: document.getElementById('placeholder').hidden,
  dl: !document.getElementById('downloadBtn').disabled, active: [...document.querySelectorAll('#presetGrid .preset.active')].map(e => e.dataset.id),
  tagA: [...document.querySelectorAll('#presetGrid .preset')].filter(e => !e.querySelector('[data-slot=a]').hidden).map(e => e.dataset.id),
  tagB: [...document.querySelectorAll('#presetGrid .preset')].filter(e => !e.querySelector('[data-slot=b]').hidden).map(e => e.dataset.id),
  aSel: document.getElementById('aPreset').value, bSel: document.getElementById('bPreset').value,
  blankActive: document.getElementById('blankBtn').classList.contains('active'), gridCount: document.querySelectorAll('#presetGrid .preset').length,
  blankText: document.getElementById('blankBtn').textContent, blankHasImg: !!document.getElementById('blankBtn').querySelector('img'),
  mode: HoloApp.state.mode, slotBHidden: document.getElementById("slotB").hidden, aTitle: document.getElementById("aTitle").textContent,
  glassHidden: document.querySelector("#effect option[value=glass]").hidden, effect: document.getElementById("effect").value,
  statEffect: document.getElementById("statEffect").textContent, emission: +document.getElementById("emission").value, emissionMax: +document.getElementById("emission").max,
  baseShown: !document.getElementById("baseField").hidden, base: +document.getElementById("base").value,
  mean: (() => { const p = HoloApp.readPixels(); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i+1] + p[i+2]; return s / (p.length / 4 * 3); })()
})`));
async function setFile(selector, file) {
  const { root } = await c.send("DOM.getDocument", { depth: -1 });
  const { nodeId } = await c.send("DOM.querySelector", { nodeId: root.nodeId, selector });
  if (!nodeId) throw new Error("selector not found " + selector);
  await c.send("DOM.setFileInputFiles", { files: [file], nodeId });
  await c.until(`document.getElementById('${selector.slice(1, -4)}Name').textContent.includes('上传')`, 30000);
  await sleep(300);
}

// 0) 初始：占位提示
let s = await snap();
check("初始无图：占位提示 + 下载禁用", !s.ph && !s.dl && s.a.includes("未设置"), JSON.stringify({ a: s.a, b: s.b }));

// 1) 点击内置素材 → A=Claude、B=下一张 DeepSeek（与两个 .blend 的默认配对一致）
await c.eval(`document.querySelector('#presetGrid .preset[data-id="Claude"]').click()`);
await c.until(`!!(HoloApp.state.a && HoloApp.state.b)`, 30000);
await sleep(400);
s = await snap();
check("点击内置素材载入 A+B", s.a === "Claude · 内置" && s.b === "DeepSeek · 内置" && s.ph && s.dl, s.stats);
check("缩略图角标 A/B 与高亮", s.active.join() === "Claude" && s.tagA.join() === "Claude" && s.tagB.join() === "DeepSeek", JSON.stringify({ active: s.active, tagA: s.tagA, tagB: s.tagB }));
check("渲染非黑", s.mean > 5, "mean=" + s.mean.toFixed(1));

// 2) 槽位内选择 B = Gemini（只换 B）
await c.eval(`(() => { const e = document.getElementById('bPreset'); e.value = 'Gemini'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await c.until(`HoloApp.state.b && HoloApp.state.b.presetId === 'Gemini'`, 30000);
await sleep(300);
s = await snap();
check("槽位选择只换 B", s.a === "Claude · 内置" && s.b === "Gemini · 内置" && s.bSel === "Gemini" && s.aSel === "Claude", JSON.stringify({ a: s.a, b: s.b }));

// 3) 用户上传 A、B
await setFile("#aFile", path.join(ROOT, "assets", "presets", "GPT.png"));
s = await snap();
check("上传图片 A", s.a === "GPT.png · 上传" && s.aPrev && s.active.length === 0 && s.aSel === "", s.a);
await setFile("#bFile", path.join(ROOT, "assets", "presets", "Kimi.png"));
s = await snap();
check("上传图片 B", s.b === "Kimi.png · 上传" && s.bPrev && s.tagB.length === 0, s.b);
check("上传后仍可渲染", s.mean > 5 && s.dl, "mean=" + s.mean.toFixed(1));

// 4) 清除 B → 回退到 A
await c.eval(`document.getElementById('clearB').click()`);
await sleep(400);
s = await snap();
check("清除 B = 同图片 A", s.b.includes("未设置") && !s.bPrev && s.mean > 5, s.b);

// 5) 切到单卡工作区：只剩一个槽位，效果多出玻璃碎片；点击素材只换图片
await c.eval(`document.querySelector("#modeToggle [data-mode=single]").click()`);
await sleep(500);
s = await snap();
check("单卡：槽位 B 隐藏、标题改为「图片」、玻璃碎片可选", s.mode === "single" && s.slotBHidden && s.aTitle === "图片" && !s.glassHidden && s.stats.startsWith("图片"), JSON.stringify({ aTitle: s.aTitle, stats: s.stats }));
await c.eval(`document.querySelector("#presetGrid .preset[data-id=Kimi]").click()`);
await c.until(`HoloApp.state.a && HoloApp.state.a.presetId === "Kimi"`, 30000);
await sleep(300);
s = await snap();
check("单卡：点击素材只载入图片（不配对 B、不显示 B 角标）", s.a === "Kimi · 内置" && s.b.includes("未设置") && s.tagB.length === 0, JSON.stringify({ a: s.a, b: s.b }));
await c.eval(`(() => { const e = document.getElementById("effect"); e.value = "glass"; e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
await sleep(500);
s = await snap();
check("单卡 + 玻璃碎片：发光默认 10、量程 20、渲染非黑", s.effect === "glass" && s.emission === 10 && s.emissionMax === 20 && s.statEffect.includes("玻璃碎片镭射") && s.mean > 5 && s.baseShown && s.base === 0.5, JSON.stringify({ effect: s.effect, emission: s.emission, max: s.emissionMax, mean: +s.mean.toFixed(1) }));
await c.eval(`document.querySelector("#modeToggle [data-mode=dual]").click()`);
await sleep(500);
s = await snap();
check("切回双卡：槽位 B 回来、玻璃碎片不可选、效果回落到彩虹镭射", s.mode === "dual" && !s.slotBHidden && s.glassHidden && s.effect === "twin" && s.aTitle === "图片 A", JSON.stringify({ effect: s.effect, aTitle: s.aTitle }));

// 6) 「图片来源」旁边的「默认」按钮：纯黑底图，双卡里 A、B 都是它；固定正视时卡面只剩特效 —— 角落是黑的，环带是亮的
await c.eval(`document.getElementById("blankBtn").click()`);
await c.until(`HoloApp.state.a && HoloApp.state.a.presetId === "Blank" && HoloApp.state.b && HoloApp.state.b.presetId === "Blank"`, 30000);
await c.eval(`(() => { const e = document.getElementById("sway"); e.value = "fixed"; e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
await sleep(1500); // 固定视角是从当前位置平滑回到正视，等它停稳
s = await snap();
const px = JSON.parse(await c.eval(`JSON.stringify((() => {
  const p = HoloApp.readPixels(), w = HoloApp.renderer.canvas.width, h = HoloApp.renderer.canvas.height;
  const at = (u, v) => { const i = (Math.round((1 - v) * (h - 1)) * w + Math.round(u * (w - 1))) * 4; return Math.max(p[i], p[i + 1], p[i + 2]); }; // v 从上往下
  return { corner: at(0.63, 0.125), centre: at(0.5, 0.5) }; // 卡面占画布宽约 0.34–0.66：0.63 在卡面右上角内侧（0.67 已经在卡外）
})())`));
check("默认：按钮在「图片来源」标题里、没有图；素材缩略图仍是 8 张", s.blankText === "默认" && !s.blankHasImg && s.gridCount === 8 && await c.eval(`document.querySelector("#sourcePanel h2 #blankBtn") !== null`), JSON.stringify({ text: s.blankText, hasImg: s.blankHasImg, grid: s.gridCount }));
check("默认：双卡 A、B 都是默认底图（按钮高亮，缩略图和下拉里都没有它）", s.a === "默认 · 内置" && s.b === "默认 · 内置" && s.blankActive && s.active.length === 0 && s.tagA.length === 0 && s.tagB.length === 0 && s.aSel === "" && s.bSel === "", JSON.stringify({ a: s.a, b: s.b, active: s.active, tagA: s.tagA, tagB: s.tagB, aSel: s.aSel, bSel: s.bSel }));
check("默认：图片对画面贡献为零 —— 右上角接近纯黑、卡面中心是环带高亮", px.corner <= 24 && px.centre >= 150, JSON.stringify(px));
await c.eval(`document.querySelector('#presetGrid .preset[data-id="Claude"]').click()`);
await c.until(`HoloApp.state.a && HoloApp.state.a.presetId === "Claude" && HoloApp.state.b && HoloApp.state.b.presetId === "DeepSeek"`, 30000);
await sleep(300);
s = await snap();
check("默认：换回内置素材后按钮不再高亮", !s.blankActive && s.active.join() === "Claude" && s.aSel === "Claude", JSON.stringify({ blankActive: s.blankActive, active: s.active }));
await c.eval(`(() => { const e = document.getElementById("sway"); e.value = "auto"; e.dispatchEvent(new Event("change", { bubbles: true })); })()`);

const shot = await c.send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(path.join(OUT, "site_upload.png"), Buffer.from(shot.data, "base64"));
const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
