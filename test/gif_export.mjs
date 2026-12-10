/* gif_export.mjs — 3D 模式导出 GIF（无头 Chrome，真实 GPU）：结构、帧数、尺寸、延时、透明背景、浏览器能解码、导出后画布恢复。
 * 前置: node test/with-browser.mjs test/gif_export.mjs
 */
import { newTab, connect, sleep } from "./cdp.mjs";
import { parseGif, lzwDecode } from "./giflib.mjs";

const PORT = +process.env.PORT || 8767;
const CDP = +process.env.CDP_PORT || 9222;
let fail = 0;
const check = (name, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

const tab = await newTab("about:blank", CDP);
const c = connect(tab.webSocketDebuggerUrl);
await c.open;
await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Log.enable");
await c.send("Network.enable"); await c.send("Network.setCacheDisabled", { cacheDisabled: true });
await c.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

async function open(query, ready) {
  await c.send("Page.navigate", { url: `http://localhost:${PORT}/${query}` });
  await c.waitEvent("Page.loadEventFired");
  await c.until(ready, 60000);
}

// 页面里：导出 → 浏览器自己解码第一帧 → 返回统计 + 整份 GIF 的 base64
const run = (opts) => c.eval(`(async () => {
  const v = HoloApp.viewer, r = v.renderer;
  const before = { w: v.canvas.width, h: v.canvas.height, bg: r.params.background };
  const { bytes, frames, width, height } = await HoloApp.exportGif(${JSON.stringify(opts)});
  const after = { w: v.canvas.width, h: v.canvas.height, bg: r.params.background };
  const bmp = await createImageBitmap(new Blob([bytes], { type: "image/gif" }));
  const cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
  const ctx = cv.getContext("2d"); ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
  let opaque = 0, sum = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] > 0) opaque++; sum += d[i] + d[i + 1] + d[i + 2]; }
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return JSON.stringify({ frames, width, height, size: bytes.length, before, after, decoded: [bmp.width, bmp.height], opaque: opaque / (d.length / 4), mean: sum / (d.length / 4 * 3), corner: d[3], glError: r.gl.getError(), b64: btoa(s) });
})()`);

// ---------- 1) 双卡 + 彩虹镭射：左右摆动 ----------
await open("?preset=Claude&b=DeepSeek&mode=dual&effect=twin&view=3d", `!!(window.HoloApp && HoloApp.state.a && HoloApp.state.b && HoloApp.viewer && HoloApp.viewer.renderer.hasContent())`);
await sleep(500);
const sway = JSON.parse(await run({ action: "sway", background: "dark", width: 360, height: 640, fps: 12, seconds: 2 }));
const g1 = parseGif(Buffer.from(sway.b64, "base64"));
check("GIF89a、360×640、24 帧（12 fps × 2 秒）、循环播放", g1.sig === "GIF89a" && g1.width === 360 && g1.height === 640 && g1.frames.length === 24 && sway.frames === 24 && g1.loop === 0 && g1.end, `${(sway.size / 1024).toFixed(0)} KB`);
check("每帧全幅、延时 8 百分秒（≈12 fps）、不透明帧没有透明标志", g1.frames.every((f) => f.x === 0 && f.y === 0 && f.w === 360 && f.h === 640 && f.gce.delay === 8 && (f.gce.packed & 1) === 0));
check("浏览器能解码：尺寸一致、画面非黑", sway.decoded[0] === 360 && sway.decoded[1] === 640 && sway.mean > 5 && sway.opaque > 0.9, `mean ${sway.mean.toFixed(1)}，不透明 ${(sway.opaque * 100).toFixed(0)}%`);
{
  const a = lzwDecode(g1.frames[0].minCode, g1.frames[0].data), b = lzwDecode(g1.frames[6].minCode, g1.frames[6].data);
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  check("画面在动：第 0 帧与第 6 帧（摆到另一侧）不同", a.length === 360 * 640 && b.length === 360 * 640 && diff / a.length > 0.05, `${(diff / a.length * 100).toFixed(0)}% 像素不同`);
}
check("导出后画布尺寸与背景恢复、无 GL 错误", sway.before.w === sway.after.w && sway.before.h === sway.after.h && sway.before.bg === sway.after.bg && sway.glError === 0, `${sway.before.w}×${sway.before.h} ${sway.before.bg}`);

// ---------- 2) 透明背景 ----------
const tr = JSON.parse(await run({ action: "sway", background: "transparent", width: 360, height: 640, fps: 12, seconds: 1 }));
const g2 = parseGif(Buffer.from(tr.b64, "base64"));
check("透明背景：GCE 标了透明 + 处置方式 2；解码后四角是透明的", g2.frames.length === 12 && g2.frames.every((f) => (f.gce.packed & 1) === 1 && ((f.gce.packed >> 2) & 7) === 2) && tr.corner === 0 && tr.opaque > 0.2 && tr.opaque < 0.95, `不透明 ${(tr.opaque * 100).toFixed(0)}%`);

// ---------- 3) 界面：按钮打开对话框、选项、导出、取消 ----------
const dlg = () => c.eval(`JSON.stringify({ open: !document.getElementById('gifDialog').hidden, text: document.getElementById('gifProgress').textContent, btn: document.getElementById('gifBtn').textContent })`);
await c.eval(`document.getElementById('gifBtn').click()`);
let d = JSON.parse(await dlg());
check("3D 工具条有「导出 GIF」按钮，点击打开对话框", d.open && d.btn === "导出 GIF");
await c.eval(`(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; }; set('gifAction', 'spin'); set('gifBackground', 'dark'); set('gifSize', '360x640'); set('gifFps', '12'); set('gifSeconds', '2'); document.getElementById('gifExportBtn').click(); })()`);
await c.until(`/已导出 24 帧/.test(document.getElementById('gifProgress').textContent)`, 120000);
d = JSON.parse(await dlg());
check("点「导出」：完成后显示帧数与体积", d.open && /已导出 24 帧 · [\d.]+ MB/.test(d.text), d.text);
await c.eval(`document.getElementById('gifCancelBtn').click()`);
d = JSON.parse(await dlg());
check("点「取消」：对话框关闭", !d.open);

// ---------- 4) 全息卡片 + 经典镭射：自动旋转 ----------
await open("?mode=model&model=model-sample&fx=classic-holo&view=3d", `!!(window.HoloApp && HoloApp.state.model.built && HoloApp.viewer && HoloApp.viewer.renderer.model)`);
await sleep(500);
const spin = JSON.parse(await run({ action: "spin", background: "dark", width: 360, height: 640, fps: 12, seconds: 2 }));
const g4 = parseGif(Buffer.from(spin.b64, "base64"));
check("全息卡片 + 经典镭射：自动旋转导出 24 帧、可解码、非黑", g4.frames.length === 24 && spin.decoded[0] === 360 && spin.mean > 5 && spin.glError === 0, `${(spin.size / 1024).toFixed(0)} KB，mean ${spin.mean.toFixed(1)}`);

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
