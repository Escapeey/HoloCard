/* mobile.mjs — 手机布局与触控（无头 Chrome，390×844 触屏模拟）：单列、预览吸顶、无横向溢出、触摸倾斜、全屏预览、全息卡片与 3D 可用。
 * 前置: node test/with-browser.mjs test/mobile.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newTab, connect, sleep } from "./cdp.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "docs", "analysis", "shots");
const PORT = +process.env.PORT || 8767;
const CDP = +process.env.CDP_PORT || 9222;
const W = 390, H = 844;
let fail = 0;
const check = (name, cond, extra) => { console.log((cond ? "PASS " : "FAIL ") + name, extra || ""); if (!cond) fail++; };

const tab = await newTab("about:blank", CDP);
const c = connect(tab.webSocketDebuggerUrl);
await c.open;
await c.send("Page.enable"); await c.send("Runtime.enable"); await c.send("Log.enable");
await c.send("Network.enable"); await c.send("Network.setCacheDisabled", { cacheDisabled: true });
await c.send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 3, mobile: true });
await c.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

await c.send("Page.navigate", { url: `http://localhost:${PORT}/?preset=Claude&b=DeepSeek&mode=dual&effect=twin` });
await c.waitEvent("Page.loadEventFired");
await c.until(`!!(window.HoloApp && HoloApp.state.a && HoloApp.state.b && HoloApp.renderer.hasImages())`, 60000);
await sleep(600);

const layout = () => c.eval(`(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
  return JSON.stringify({
    vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth, scrollY: Math.round(scrollY),
    out: r(document.getElementById('output')), wrap: r(document.getElementById('canvasWrap')), controls: r(document.querySelector('.controls')),
    mode: HoloApp.state.mode, yaw: HoloApp.state.yaw, dragging: HoloApp.state.dragging,
    fs: document.getElementById('output').classList.contains('is-fullscreen'), exitShown: !document.getElementById('exitFullscreenBtn').hidden,
    canvas: [HoloApp.renderer.canvas.width, HoloApp.renderer.canvas.height],
  });
})()`);
const touch = (type, x, y) => c.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
const mean = () => c.eval(`(() => { const p = HoloApp.readPixels(); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i+1] + p[i+2]; return s / (p.length / 4 * 3); })()`);

let s = JSON.parse(await layout());
check("无横向溢出", s.scrollW <= s.vw, `scrollWidth ${s.scrollW} ≤ ${s.vw}`);
check("单列：预览在上、控件在下；预览区高度足够", s.out.top >= 0 && s.out.bottom <= s.controls.top + 1 && s.wrap.h >= 240 && s.wrap.w <= s.vw, `预览 ${s.out.top}–${s.out.bottom}，控件从 ${s.controls.top} 起，画布区 ${s.wrap.w}×${s.wrap.h}`);
check("画布按设备像素比渲染", s.canvas[0] >= s.wrap.w && s.canvas[0] <= s.wrap.w * 3, s.canvas.join("×"));
await c.eval(`window.scrollTo(0, 500)`);
await sleep(300);
s = JSON.parse(await layout());
check("预览吸顶：页面滚动后预览仍在视口顶部，控件从它下面滑过", s.scrollY > 300 && s.out.top === 0 && s.controls.top < s.out.bottom, `scrollY ${s.scrollY}，预览 top ${s.out.top}，控件 top ${s.controls.top}`);
const tail = await c.eval(`(() => { window.scrollTo(0, document.documentElement.scrollHeight); const b = document.getElementById('generateBtn').getBoundingClientRect(); return JSON.stringify({ bottom: Math.round(b.bottom), vh: innerHeight }); })()`);
await sleep(200);
const tl = JSON.parse(tail);
check("滚到底：最后一个按钮在视口内、没有被吸顶的预览挡住", tl.bottom <= tl.vh && tl.bottom > 0, JSON.stringify(tl));
await c.eval(`window.scrollTo(0, 0)`);
await sleep(200);

// 触摸拖动：「自动摆动」下锁定；「固定视角」下手指按住预览区拖动，卡片跟着走，松手后停在最后的位置
const y = Math.round(s.wrap.top + s.wrap.h / 2);
const sway = (v) => c.eval(`(() => { const e = document.getElementById('sway'); e.value = '${v}'; e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await touch("touchStart", 80, y);
await touch("touchMove", 330, y);
await sleep(900);
let t = JSON.parse(await layout());
check("自动摆动：手指拖动不起作用（锁定）", !t.dragging && Math.abs(t.yaw) <= 0.11, `yaw ${t.yaw.toFixed(2)}`);
await touch("touchEnd", 330, y);
await sway("fixed");
await sleep(600);
await touch("touchStart", 80, y);
await touch("touchMove", 200, y);
await touch("touchMove", 330, y);
await sleep(1000);
t = JSON.parse(await layout());
check("固定视角：手指按住预览区拖动，卡片跟着走", t.dragging && t.yaw > 0.3, `yaw ${t.yaw.toFixed(2)}`);
await touch("touchEnd", 330, y);
await sleep(1200);
t = JSON.parse(await layout());
check("松手后停在最后的位置（不回弹）", !t.dragging && t.yaw > 0.3, `yaw ${t.yaw.toFixed(2)}`);
await sway("auto");

// 全屏预览（无头环境里 Fullscreen API 会被拒绝 → 走 CSS 固定定位的退化路径）
await c.eval(`document.getElementById('fullscreenBtn').click()`);
await sleep(400);
s = JSON.parse(await layout());
check("全屏预览：输出区铺满视口、出现退出按钮", s.fs && s.exitShown && s.out.top === 0 && s.out.left === 0 && s.out.w === s.vw && s.out.bottom >= s.vh - 1, JSON.stringify(s.out));
const shotFs = await c.send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(path.join(OUT, "site_mobile_fullscreen.png"), Buffer.from(shotFs.data, "base64"));
await c.eval(`document.getElementById('exitFullscreenBtn').click()`);
await sleep(300);
s = JSON.parse(await layout());
check("退出全屏：恢复单列布局", !s.fs && !s.exitShown && s.out.w <= s.vw, JSON.stringify(s.out));

// 全息卡片：载入预装模型
await c.eval(`document.querySelector('#modeToggle [data-mode=model]').click()`);
await sleep(300);
await c.eval(`document.querySelector('#modelPresets .preset[data-model="model-sample"]').click()`);
await c.until(`!!(HoloApp.state.model.built && HoloApp.renderer.model)`, 60000);
await sleep(500);
s = JSON.parse(await layout());
const m = await mean();
check("全息卡片：预装模型载入、渲染非黑、布局不溢出", s.mode === "model" && s.scrollW <= s.vw && m > 5, `mean ${m.toFixed(1)}，scrollWidth ${s.scrollW}`);
const shot = await c.send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(path.join(OUT, "site_mobile.png"), Buffer.from(shot.data, "base64"));

// 3D：触摸旋转
await c.eval(`HoloApp.setViewMode('3d')`);
await sleep(800);
const az = () => c.eval(`Math.atan2(HoloApp.viewer.camera.position.x, HoloApp.viewer.camera.position.z)`);
const a0 = await az();
const y3 = Math.round(s.wrap.top + s.wrap.h / 2);
await touch("touchStart", 120, y3);
await touch("touchMove", 200, y3);
await touch("touchMove", 280, y3);
await touch("touchEnd", 280, y3);
await sleep(500);
const a1 = await az();
const m3 = await c.eval(`(() => { const p = HoloApp.viewer.renderer.readPixels(); let x = 0; for (let i = 0; i < p.length; i += 4) x += p[i] + p[i+1] + p[i+2]; return x / (p.length / 4 * 3); })()`);
check("3D 视图：单指拖动旋转、渲染非黑", Math.abs(a1 - a0) > 0.05 && m3 > 5, `方位角 ${a0.toFixed(2)} → ${a1.toFixed(2)}，mean ${m3.toFixed(1)}`);

const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 3).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
