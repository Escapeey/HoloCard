/* smoke.mjs — 冒烟：页面能加载、两张图就绪、两种效果都能渲染、无页面错误，并留一张截图。
 * 前置: node test/with-browser.mjs test/smoke.mjs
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
await c.send("Page.enable");
await c.send("Runtime.enable");
await c.send("Log.enable");
await c.send("Network.enable");
await c.send("Network.setCacheDisabled", { cacheDisabled: true }); // 静态服务器不发校验头，测试一律绕过缓存
await c.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

await c.send("Page.navigate", { url: `http://localhost:${PORT}/?preset=Claude&b=DeepSeek&effect=twin&fix=1&yaw=0.25&pitch=0.1&w=720&h=1080` });
await c.waitEvent("Page.loadEventFired");
try {
  await c.until(`!!(window.HoloApp && HoloApp.state.a && HoloApp.state.b && HoloApp.renderer && HoloApp.renderer.hasImages())`, 60000);
  await c.eval(`HoloApp.generate()`);
  const info = JSON.parse(await c.eval(`JSON.stringify({
    a: HoloApp.state.aLabel, b: HoloApp.state.bLabel, effect: HoloApp.state.effect,
    w: HoloApp.renderer.canvas.width, h: HoloApp.renderer.canvas.height,
    stats: document.getElementById('statImages').textContent,
    gl: (() => { const g = HoloApp.renderer.gl; const e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })()
  })`));
  console.log("info", JSON.stringify(info));
  check("slots loaded", info.a.includes("Claude") && info.b.includes("DeepSeek"), info.stats);
  check("canvas size fixed", info.w === 720 && info.h === 1080);
  const px = await c.eval(`(() => { const p = HoloApp.readPixels(); let s = 0; for (let i = 0; i < p.length; i += 4) s += p[i] + p[i+1] + p[i+2]; return s / (p.length / 4 * 3); })()`);
  check("render not black", px > 5, "mean=" + px.toFixed(1));
  const shot = await c.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(OUT, "smoke_twin.png"), Buffer.from(shot.data, "base64"));
} catch (e) {
  check("page boots", false, e.message);
  const diag = await c.eval(`JSON.stringify({
    holo: !!window.HoloApp, renderer: !!(window.HoloApp && HoloApp.renderer),
    webgl2: !!document.createElement('canvas').getContext('webgl2'),
    placeholder: document.getElementById('placeholder').textContent,
    a: !!(window.HoloApp && HoloApp.state.a), b: !!(window.HoloApp && HoloApp.state.b),
    scripts: performance.getEntriesByType('resource').map(r => r.name.split('/').slice(-2).join('/') + ':' + r.responseStatus)
  })`).catch((x) => "diag failed: " + x.message);
  console.log("diag", diag);
}
const errs = c.errors();
check("no page errors", errs.length === 0, errs.slice(0, 4).join(" | "));
c.close();
console.log(fail === 0 ? "ALL PASS" : `${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
