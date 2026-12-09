/* with-browser.mjs — 一键起「静态服务器 + 无头 Chrome（SwiftShader WebGL）」并运行指定测试脚本。
 * 用法: node test/with-browser.mjs test/capture_truth.mjs [更多测试…]
 * 环境变量: PORT（默认 8766）、CDP_PORT（默认 9222）
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newTab, connect } from "./cdp.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +process.env.PORT || 8767;
const CDP = +process.env.CDP_PORT || 9222;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  const candidates = [
    process.env.CHROME,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean);
  const hit = candidates.find((p) => fs.existsSync(p));
  if (!hit) throw new Error("找不到 Chrome/Edge，可用环境变量 CHROME 指定可执行文件路径");
  return hit;
}

async function waitFor(url, timeout = 20000) {
  const t0 = Date.now();
  for (;;) {
    try { const r = await fetch(url); if (r.ok) return; } catch (e) { /* 还没起来 */ }
    if (Date.now() - t0 > timeout) throw new Error("等待超时: " + url);
    await sleep(200);
  }
}

const tests = process.argv.slice(2);
if (!tests.length) { console.error("用法: node test/with-browser.mjs <test.mjs> [...]"); process.exit(2); }

const profile = path.join(ROOT, ".chrome-test");
fs.mkdirSync(profile, { recursive: true });
const server = spawn(process.execPath, [path.join(ROOT, "tools", "serve.mjs"), String(PORT)], { stdio: "ignore" });
// 图形后端：默认用浏览器自带设置；需要软件渲染时由使用者显式指定 GL_FLAGS（例如 "--use-gl=angle --use-angle=swiftshader"）
const GL_FLAGS = (process.env.GL_FLAGS || "").split(" ").filter(Boolean);
const browser = spawn(findChrome(), [
  "--headless=new", `--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`,
  "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--window-size=1440,900",
  ...GL_FLAGS,
  "about:blank",
], { stdio: "ignore" });

let code = 1;
try {
  await waitFor(`http://127.0.0.1:${PORT}/`);
  // 端口若被别的工程占用（比如另一个本地服务），页面身份对不上就直接报错，避免测到别人的站
  const home = await (await fetch(`http://127.0.0.1:${PORT}/`)).text();
  if (!home.includes("HoloCard")) throw new Error(`端口 ${PORT} 上不是 HoloCard（被其他服务占用）；请换一个端口：PORT=xxxx node test/with-browser.mjs …`);
  await waitFor(`http://127.0.0.1:${CDP}/json/version`);
  // 逐像素对照只在真实 GPU 上有意义：GPU 进程崩溃几次后 Chrome 会把这个 profile 降级成软件渲染（SwiftShader），
  // 浮点结果不同、探针会莫名其妙超差 —— 这里先探一下，是软件渲染就直接报错，不让它悄悄污染测试结果。
  {
    const tab = await newTab("about:blank", CDP);
    const c = connect(tab.webSocketDebuggerUrl);
    await c.open;
    await c.send("Runtime.enable");
    const gl = await c.eval(`(() => { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return 'no webgl2'; const e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; })()`);
    c.close();
    console.log("WebGL:", gl);
    if (/swiftshader|llvmpipe|software/i.test(gl)) throw new Error(`测试浏览器在用软件渲染（${gl}）。删掉 ${profile} 后重试，让 Chrome 重新启用真实 GPU。`);
  }
  for (const t of tests) {
    console.log(`\n=== ${t} ===`);
    code = await new Promise((resolve) => {
      const child = spawn(process.execPath, [path.resolve(t)], { stdio: "inherit", env: { ...process.env, PORT: String(PORT), CDP_PORT: String(CDP) } });
      child.on("exit", (c) => resolve(c ?? 1));
    });
    if (code !== 0) break;
  }
} catch (e) {
  console.error(e.message);
  code = 1;
} finally {
  browser.kill();
  server.kill();
  await sleep(300);
}
process.exit(code);
