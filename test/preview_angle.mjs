/* preview_angle.mjs — 双卡 / 单卡预览的「露脸」角度：自动摆动只在小范围内摆，角色主体不被镭射环带盖住、不被切成 A/B 两半。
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

// 1) 自动摆动：4 秒内的 yaw / pitch 范围
const range = await c.eval(`(async () => {
  const s = HoloApp.state; let y0 = Infinity, y1 = -Infinity, p0 = Infinity, p1 = -Infinity;
  for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 100)); y0 = Math.min(y0, s.yaw); y1 = Math.max(y1, s.yaw); p0 = Math.min(p0, s.pitch); p1 = Math.max(p1, s.pitch); }
  return JSON.stringify({ y0, y1, p0, p1 });
})()`);
const r = JSON.parse(range);
check("自动摆动：yaw 始终在露脸区间 [−0.41, −0.19]，pitch 在 [−0.04, 0.10]", r.y0 >= -0.41 && r.y1 <= -0.19 && r.p0 >= -0.04 && r.p1 <= 0.1, `yaw ${r.y0.toFixed(3)} ~ ${r.y1.toFixed(3)}，pitch ${r.p0.toFixed(3)} ~ ${r.p1.toFixed(3)}`);

// 2) 固定视角（等平滑收敛；软件渲染下帧率很低，不能只等固定时长）
await c.eval(`(() => { const e = document.getElementById('sway'); e.value = 'fixed'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await c.until(`Math.abs(HoloApp.state.yaw + 0.3) < 0.003 && Math.abs(HoloApp.state.pitch - 0.03) < 0.003`, 30000, 200);
const fixed = JSON.parse(await c.eval(`JSON.stringify({ yaw: HoloApp.state.yaw, pitch: HoloApp.state.pitch })`));
check("固定视角：停在露脸角度（yaw −0.30 / pitch 0.03）", Math.abs(fixed.yaw + 0.3) < 0.005 && Math.abs(fixed.pitch - 0.03) < 0.005, JSON.stringify(fixed));

// 3) 露脸：摆动两端与正中视角下，图片 A 的占比（探针 5 = 遮罩 A）与中央区域被环带烧白的比例。
//    烧白要减去画面本身的白色（角色穿白裙）：先在 emission=0（不出镭射）下量一遍基线。
const measure = (mode, yaw) => c.eval(`(() => {
  HoloApp.setMode('${mode}', true);
  const f = { yaw: ${yaw}, pitch: 0.03, dist: 6, scale: 250, w: 540, h: 960, probe: 5, ortho: false };
  HoloApp.setFixed(f); HoloApp.draw2d();
  const W = 540, H = 960, p = HoloApp.readPixels();
  const cardPx = 500 * 918; // 卡面 2 × 3.672 单位，250 px / 单位
  let a = 0;
  for (let i = 0; i < p.length; i += 4) if (p[i] > 128) a++;
  f.probe = 0; HoloApp.setFixed(f); HoloApp.draw2d();
  const q = HoloApp.readPixels();
  let white = 0, n = 0;
  for (let y = 288; y < 672; y++) for (let x = 162; x < 378; x++) { const i = ((H - 1 - y) * W + x) * 4; n++; if (q[i] >= 245 && q[i + 1] >= 245 && q[i + 2] >= 245) white++; }
  HoloApp.setFixed(null);
  return JSON.stringify({ aShare: a / cardPx, white: white / n });
})()`);
await c.send("Page.navigate", { url: `http://localhost:${PORT}/?preset=Claude&b=DeepSeek&mode=dual&effect=twin&emission=0` });
await c.waitEvent("Page.loadEventFired");
await c.until(`!!(window.HoloApp && HoloApp.state.a && HoloApp.state.b && HoloApp.renderer.hasImages())`, 60000);
const base = { dual: JSON.parse(await measure("dual", -0.3)).white, single: JSON.parse(await measure("single", -0.3)).white };
await c.send("Page.navigate", { url: `http://localhost:${PORT}/?preset=Claude&b=DeepSeek&mode=dual&effect=twin` });
await c.waitEvent("Page.loadEventFired");
await c.until(`!!(window.HoloApp && HoloApp.state.a && HoloApp.state.b && HoloApp.renderer.hasImages())`, 60000);
for (const mode of ["dual", "single"]) {
  const m0 = JSON.parse(await measure(mode, 0)), ml = JSON.parse(await measure(mode, -0.4)), mr = JSON.parse(await measure(mode, -0.2));
  const band = (m) => m.white - base[mode]; // 环带额外烧白的比例
  check(`${mode === "dual" ? "双卡" : "单卡"}：摆动两端角色完整露出（环带没有压在中央；正视时正压在身上）`, band(ml) < 0.05 && band(mr) < 0.05 && band(m0) > 0.15, `中央被环带烧白：yaw −0.4 ${(band(ml) * 100).toFixed(1)}%，yaw −0.2 ${(band(mr) * 100).toFixed(1)}%，正视 ${(band(m0) * 100).toFixed(1)}%（画面本身的白 ${(base[mode] * 100).toFixed(1)}%）`);
  if (mode === "dual") check("双卡：摆动两端都显示图片 A（不被切成 A/B 两半）", ml.aShare > 0.9 && mr.aShare > 0.9 && m0.aShare < 0.7, `图片 A 占比：yaw −0.4 ${(ml.aShare * 100).toFixed(0)}%，yaw −0.2 ${(mr.aShare * 100).toFixed(0)}%，正视 ${(m0.aShare * 100).toFixed(0)}%`);
}

// 4) 左键拖动：两种模式下都能让卡片跟着指针走；只是悬停不影响；松手后回到各自的基准
await c.eval(`(() => {
  HoloApp.setMode('dual', true);
  HoloApp.generate(); // 前面量露脸时用过固定机位（会停掉渲染循环），这里重新开始
  const wrap = document.getElementById('canvasWrap'), b = wrap.getBoundingClientRect();
  window.__ev = (type, x) => wrap.dispatchEvent(new PointerEvent(type, { clientX: b.left + b.width * x, clientY: b.top + b.height * 0.5, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', bubbles: true }));
  window.__aShare = (yaw) => { HoloApp.setFixed({ yaw, pitch: 0.03, dist: 6, scale: 250, w: 540, h: 960, probe: 5 }); HoloApp.draw2d(); const p = HoloApp.readPixels(); let n = 0; for (let i = 0; i < p.length; i += 4) if (p[i] > 128) n++; HoloApp.setFixed(null); return n / (500 * 918); };
  window.__sway = (v) => { const e = document.getElementById('sway'); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
})()`);
const drag = (x) => c.eval(`(async () => {
  const s = HoloApp.state, wait = (ms) => new Promise(r => setTimeout(r, ms));
  __ev('pointermove', ${x}); await wait(500);                            // 只是悬停
  const hover = s.yaw;
  __ev('pointerdown', ${x}); __ev('pointermove', ${x}); await wait(1000); // 按住左键
  const during = s.yaw, dragging = s.dragging;
  __ev('pointerup', ${x}); await wait(1600);                              // 松手
  return JSON.stringify({ hover, during, after: s.yaw, dragging, released: !s.dragging });
})()`);
await c.eval(`__sway('fixed')`);
const fx = JSON.parse(await drag(0.95));
check("固定视角：悬停不影响；按住左键拖动时卡片跟着指针走；松手后回到固定视角", Math.abs(fx.hover + 0.3) < 0.01 && fx.dragging && fx.during > 0.35 && fx.released && Math.abs(fx.after + 0.3) < 0.01, `悬停 ${fx.hover.toFixed(2)}，拖动中 ${fx.during.toFixed(2)}，松手后 ${fx.after.toFixed(2)}`);
await c.eval(`__sway('auto')`);
const au = JSON.parse(await drag(0.05));
check("自动摆动：悬停不影响（不被鼠标带跑）；按住左键拖动时卡片跟着指针走；松手后回到自动摆动", au.hover >= -0.41 && au.hover <= -0.19 && au.dragging && au.during < -0.38 && au.released && au.after >= -0.41 && au.after <= -0.19, `悬停 ${au.hover.toFixed(2)}，拖动中 ${au.during.toFixed(2)}，松手后 ${au.after.toFixed(2)}`);
const share = JSON.parse(await c.eval(`JSON.stringify({ left: __aShare(-0.4), right: __aShare(0.4) })`));
check("拖到左 / 右端分别显示图片 A / 图片 B（双卡换图仍可用）", share.left > 0.9 && share.right < 0.1, `左 ${(share.left * 100).toFixed(0)}%，右 ${(share.right * 100).toFixed(0)}%`);

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
