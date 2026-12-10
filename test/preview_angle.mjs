/* preview_angle.mjs — 2D 预览的默认视角与拖动（无头 Chrome，真实 GPU）：
 *   默认正视（镭射环带在卡面中间）；自动摆动在正视附近小幅摆动且锁定；固定视角下按住左键拖动卡片跟着走，松手后停在最后的位置。
 * 前置: node test/with-browser.mjs test/preview_angle.mjs
 */
import { newTab, connect, sleep } from "./cdp.mjs";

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

await c.send("Page.navigate", { url: `http://localhost:${PORT}/?preset=Claude&b=DeepSeek&mode=dual&effect=twin` });
await c.waitEvent("Page.loadEventFired");
await c.until(`!!(window.HoloApp && HoloApp.state.a && HoloApp.state.b && HoloApp.renderer.hasImages())`, 60000);

// 1) 自动摆动：4 秒内的 yaw / pitch 范围（正视附近）
const range = await c.eval(`(async () => {
  const s = HoloApp.state; let y0 = Infinity, y1 = -Infinity, p0 = Infinity, p1 = -Infinity;
  for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 100)); y0 = Math.min(y0, s.yaw); y1 = Math.max(y1, s.yaw); p0 = Math.min(p0, s.pitch); p1 = Math.max(p1, s.pitch); }
  return JSON.stringify({ y0, y1, p0, p1 });
})()`);
const r = JSON.parse(range);
check("自动摆动：yaw 在正视附近 [−0.11, 0.11]，pitch 在 [−0.07, 0.07]", r.y0 >= -0.11 && r.y1 <= 0.11 && r.p0 >= -0.07 && r.p1 <= 0.07, `yaw ${r.y0.toFixed(3)} ~ ${r.y1.toFixed(3)}，pitch ${r.p0.toFixed(3)} ~ ${r.p1.toFixed(3)}`);

// 2) 固定视角：停在正视
await c.eval(`(() => { const e = document.getElementById('sway'); e.value = 'fixed'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await c.until(`Math.abs(HoloApp.state.yaw) < 0.003 && Math.abs(HoloApp.state.pitch) < 0.003`, 30000, 200);
const fixed = JSON.parse(await c.eval(`JSON.stringify({ yaw: HoloApp.state.yaw, pitch: HoloApp.state.pitch })`));
check("固定视角：停在正视（yaw 0 / pitch 0）", Math.abs(fixed.yaw) < 0.005 && Math.abs(fixed.pitch) < 0.005, JSON.stringify(fixed));

// 3) 默认视角下镭射环带在卡面中间：环带核心（开发光时被烧到近白、关掉发光后不是近白的像素）相对卡面的重心
const band = (mode) => c.eval(`(() => {
  HoloApp.setMode('${mode}', true);
  const r = HoloApp.renderer;
  HoloApp.setFixed({ yaw: 0, pitch: 0, dist: 6, scale: 250, w: 540, h: 960 });
  r.setParams({ emissionScale: 1 }); HoloApp.draw2d(); const a = HoloApp.readPixels();
  r.setParams({ emissionScale: 0 }); HoloApp.draw2d(); const b = HoloApp.readPixels();
  r.setParams({ emissionScale: 1 });
  HoloApp.setFixed(null);
  let n = 0, sx = 0, sy = 0;
  for (let y = 0; y < 960; y++) for (let x = 0; x < 540; x++) {
    const i = ((959 - y) * 540 + x) * 4;
    if (Math.min(a[i], a[i + 1], a[i + 2]) >= 235 && Math.min(b[i], b[i + 1], b[i + 2]) < 200) { n++; sx += x; sy += y; }
  }
  return JSON.stringify({ share: n / (500 * 918), x: (sx / n - 20) / 500, y: (sy / n - 21) / 918 }); // 卡面在画布里的范围：x 20–520，y 21–939
})()`);
for (const mode of ["dual", "single"]) {
  const b = JSON.parse(await band(mode));
  check(`${mode === "dual" ? "双卡" : "单卡"}：默认视角下镭射环带在卡面中间`, b.x > 0.35 && b.x < 0.65 && b.y > 0.3 && b.y < 0.7 && b.share > 0.03 && b.share < 0.6, `环带核心重心 x ${b.x.toFixed(2)}、y ${b.y.toFixed(2)}（0–1 为卡面范围），占卡面 ${(b.share * 100).toFixed(0)}%`);
}

// 4) 拖动：自动摆动锁定；固定视角下跟着左键走，松手后停在最后的位置
await c.eval(`(() => {
  HoloApp.setMode('dual', true);
  HoloApp.generate(); // 前面量环带时用过固定机位（会停掉渲染循环），这里重新开始
  const wrap = document.getElementById('canvasWrap'), b = wrap.getBoundingClientRect();
  window.__ev = (type, x) => wrap.dispatchEvent(new PointerEvent(type, { clientX: b.left + b.width * x, clientY: b.top + b.height * 0.5, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', bubbles: true }));
  window.__aShare = (yaw) => { HoloApp.setFixed({ yaw, pitch: 0, dist: 6, scale: 250, w: 540, h: 960, probe: 5 }); HoloApp.draw2d(); const p = HoloApp.readPixels(); let n = 0; for (let i = 0; i < p.length; i += 4) if (p[i] > 128) n++; HoloApp.setFixed(null); return n / (500 * 918); };
  window.__sway = (v) => { const e = document.getElementById('sway'); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
})()`);
const drag = (x) => c.eval(`(async () => {
  const s = HoloApp.state, wait = (ms) => new Promise(r => setTimeout(r, ms));
  __ev('pointermove', ${x}); await wait(400);                            // 只是悬停
  const hover = s.yaw;
  __ev('pointerdown', ${x}); __ev('pointermove', ${x}); await wait(1000); // 按住左键
  const during = s.yaw, dragging = s.dragging;
  __ev('pointerup', ${x}); await wait(1600);                              // 松手
  return JSON.stringify({ hover, during, after: s.yaw, dragging, released: !s.dragging });
})()`);
await c.eval(`__sway('auto')`);
const au = JSON.parse(await drag(0.95));
check("自动摆动：锁定，左键拖动不起作用（不被鼠标带跑）", !au.dragging && au.during >= -0.11 && au.during <= 0.11 && au.after >= -0.11 && au.after <= 0.11, `拖动中 ${au.during.toFixed(2)}，松手后 ${au.after.toFixed(2)}`);
await c.eval(`__sway('fixed')`);
const fx = JSON.parse(await drag(0.05));
check("固定视角：按住左键拖动时卡片跟着指针走；松手后停在最后的位置（不回弹）", fx.dragging && fx.during < -0.4 && fx.released && fx.after < -0.4, `拖动中 ${fx.during.toFixed(2)}，松手后 ${fx.after.toFixed(2)}`);
const fx2 = JSON.parse(await drag(0.95));
check("固定视角：再拖到另一侧，停在新的位置", fx2.dragging && fx2.during > 0.4 && fx2.after > 0.4, `拖动中 ${fx2.during.toFixed(2)}，松手后 ${fx2.after.toFixed(2)}`);
const share = JSON.parse(await c.eval(`JSON.stringify({ left: __aShare(-0.4), right: __aShare(0.4) })`));
check("拖到左 / 右端分别显示图片 A / 图片 B（双卡换图仍可用）", share.left > 0.9 && share.right < 0.1, `左 ${(share.left * 100).toFixed(0)}%，右 ${(share.right * 100).toFixed(0)}%`);

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
