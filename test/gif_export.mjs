/* gif_export.mjs — 导出 GIF（无头 Chrome，真实 GPU）：按钮位置、对话框实时预览、导出结果、文件结构、透明背景、成品可解码。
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
const preview = () => c.eval(`(() => { const s = HoloApp.gifSession, cv = s.renderer.canvas, p = s.renderer.readPixels(); let sum = 0; for (let i = 0; i < p.length; i += 4) sum += p[i] + p[i + 1] + p[i + 2]; return JSON.stringify({ open: !document.getElementById('gifDialog').hidden, w: cv.width, h: cv.height, css: [cv.clientWidth, cv.clientHeight], mean: sum / (p.length / 4 * 3), err: s.renderer.gl.getError() }); })()`);

// ---------- 1) 入口：和「下载 PNG」并排 ----------
await open("?preset=Claude&b=DeepSeek&mode=dual&effect=twin", `!!(window.HoloApp && HoloApp.state.a && HoloApp.state.b && HoloApp.renderer.hasImages())`);
const place = JSON.parse(await c.eval(`(() => { const g = document.getElementById('gifBtn'), d = document.getElementById('downloadBtn'); const a = g.getBoundingClientRect(), b = d.getBoundingClientRect(); return JSON.stringify({ sameRow: Math.abs(a.top - b.top) < 2 && a.right <= b.left + 1, sameHeight: Math.abs(a.height - b.height) < 1, disabled: g.disabled, text: g.textContent, inActions: !!g.closest('.output-actions'), inBar: !!g.closest('.view3d-bar') }); })()`));
check("「导出 GIF」和「下载 PNG」并排、同样式；有内容时可用", place.sameRow && place.sameHeight && !place.disabled && place.text === "导出 GIF" && place.inActions && !place.inBar, JSON.stringify(place));

// ---------- 2) 对话框：实时预览 ----------
await c.eval(`document.getElementById('gifBtn').click()`);
await c.until(`!!HoloApp.gifSession && HoloApp.gifSession.renderer.hasContent()`, 30000);
await sleep(700);
let pv = JSON.parse(await preview());
check("点按钮打开对话框：预览画布实时渲染（非黑、尺寸 = 显示尺寸）", pv.open && pv.mean > 5 && pv.w === pv.css[0] && pv.h === pv.css[1] && pv.err === 0, `画布 ${pv.w}×${pv.h}，mean ${pv.mean.toFixed(1)}`);
await c.eval(`(() => { const e = document.getElementById('gifAction'); e.value = 'spin'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await sleep(500);
pv = JSON.parse(await preview());
check("改动作后预览继续渲染", pv.mean > 5 && pv.err === 0, `mean ${pv.mean.toFixed(1)}`);

// ---------- 3) 导出（钩子）：双卡 + 彩虹镭射，左右摆动 ----------
const sway = await c.eval(`HoloApp.gifExport({ action: "sway", background: "dark", width: 360, height: 640, fps: 12, seconds: 2 })`);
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
pv = JSON.parse(await preview());
check("导出后预览画布恢复成显示尺寸、无 GL 错误", pv.w === pv.css[0] && pv.h === pv.css[1] && pv.err === 0, `${pv.w}×${pv.h}`);

// ---------- 4) 透明背景 ----------
const tr = await c.eval(`HoloApp.gifExport({ action: "sway", background: "transparent", width: 360, height: 640, fps: 12, seconds: 1 })`);
const g2 = parseGif(Buffer.from(tr.b64, "base64"));
check("透明背景：GCE 标了透明 + 处置方式 2；解码后四角是透明的", g2.frames.length === 12 && g2.frames.every((f) => (f.gce.packed & 1) === 1 && ((f.gce.packed >> 2) & 7) === 2) && tr.corner === 0 && tr.opaque > 0.2 && tr.opaque < 0.95, `不透明 ${(tr.opaque * 100).toFixed(0)}%`);

// ---------- 5) 界面流程：导出 → 成品预览 + 保存链接 → 改选项清掉 → 关闭 ----------
await c.eval(`(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; }; set('gifAction', 'spin'); set('gifBackground', 'dark'); set('gifSize', '360x640'); set('gifFps', '12'); set('gifSeconds', '2'); document.getElementById('gifExportBtn').click(); })()`);
await c.until(`!document.getElementById('gifSaveLink').hidden && document.getElementById('gifResult').naturalWidth > 0`, 120000);
const ui = () => c.eval(`JSON.stringify({ text: document.getElementById('gifProgress').textContent, w: document.getElementById('gifResult').naturalWidth, h: document.getElementById('gifResult').naturalHeight, dl: document.getElementById('gifSaveLink').download, href: document.getElementById('gifSaveLink').href.slice(0, 5), save: !document.getElementById('gifSaveLink').hidden, exportBtn: !document.getElementById('gifExportBtn').hidden, cancel: document.getElementById('gifCancelBtn').textContent, canvas: !document.getElementById('gifPreview').hidden, img: !document.getElementById('gifResult').hidden })`);
let u = JSON.parse(await ui());
check("点「导出」：成品预览 + 「保存 GIF」链接 + 帧数与体积", /已导出 24 帧 · [\d.]+ MB/.test(u.text) && u.w === 360 && u.h === 640 && /\.gif$/.test(u.dl) && u.href === "blob:" && u.save && !u.exportBtn && u.img && !u.canvas && u.cancel === "关闭", JSON.stringify(u));
await c.eval(`(() => { const e = document.getElementById('gifFps'); e.value = '15'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
u = JSON.parse(await ui());
check("改选项：成品清掉、回到实时预览", !u.save && u.exportBtn && u.canvas && !u.img && u.cancel === "取消");
await c.eval(`document.getElementById('gifCloseBtn').click()`);
const closed = JSON.parse(await c.eval(`JSON.stringify({ dialog: document.getElementById('gifDialog').hidden, session: HoloApp.gifSession === null })`));
check("关闭：对话框隐藏、预览渲染器释放", closed.dialog && closed.session);

// ---------- 6) 没有内容时按钮不可用；全息卡片 + 经典镭射：自动旋转 ----------
await open("?mode=model", `!!window.HoloApp`);
const none = await c.eval(`document.getElementById('gifBtn').disabled`);
check("没有内容时「导出 GIF」不可用", none === true);
await open("?mode=model&model=model-sample&fx=classic-holo", `!!(window.HoloApp && HoloApp.state.model.built && HoloApp.renderer.model)`);
const spin = await c.eval(`HoloApp.gifExport({ action: "spin", background: "dark", width: 360, height: 640, fps: 12, seconds: 2 })`);
const g4 = parseGif(Buffer.from(spin.b64, "base64"));
check("全息卡片 + 经典镭射：自动旋转导出 24 帧、可解码、非黑", g4.frames.length === 24 && spin.decoded[0] === 360 && spin.mean > 5, `${(spin.size / 1024).toFixed(0)} KB，mean ${spin.mean.toFixed(1)}`);

// ---------- 摆动机位：卡片轮廓在画面里居中（透视下近侧偏大造成的偏移要校正） ----------
{
  const res = JSON.parse(await c.eval(`(async () => {
    const m = await import('/js/view3d.js');
    const r = HoloApp.renderer, W = r.canvas.width, H = r.canvas.height, out = [];
    HoloApp.setModelParams({ effect: 'none' }); // 这一段在「全息卡片」页面上：先关掉特效（否则辉光会溢出卡外），背景透明 → 轮廓 = alpha > 128 的像素
    r.setParams({ emissionScale: 0, background: 'transparent' });
    for (const yaw of [0.45, 0.2, -0.2, -0.45]) {
      r.render(m.poseView(yaw, 0.05, W, H, r.extent, 0, 35));
      const p = r.readPixels();
      let x0 = W, x1 = -1, y0 = H, y1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = ((H - 1 - y) * W + x) * 4; if (p[i + 3] > 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
      out.push({ yaw, cx: (x0 + x1) / 2 - W / 2, cy: (y0 + y1) / 2 - H / 2, w: x1 - x0 + 1 });
    }
    r.setParams({ emissionScale: 1, background: 'dark' });
    HoloApp.setModelParams({ effect: 'classic-holo' });
    HoloApp.draw2d();
    return JSON.stringify(out);
  })()`));
  check("摆动机位：卡片轮廓在画面里居中（左右 / 上下偏差 ≤ 2 像素）", res.every((q) => Math.abs(q.cx) <= 2 && Math.abs(q.cy) <= 2), res.map((q) => `yaw ${q.yaw}：偏移 ${q.cx.toFixed(1)}, ${q.cy.toFixed(1)}`).join("；"));
}

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
