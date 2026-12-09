/* cdp.mjs — 极简 Chrome DevTools Protocol 客户端（Node ≥ 22：内置 WebSocket / fetch，无第三方依赖）。 */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function newTab(url, port = 9222) {
  const res = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
  return res.json();
}

export function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  const waiters = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
    }
    if (msg.method) {
      events.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i].method === msg.method) { waiters[i].resolve(msg); waiters.splice(i, 1); }
      }
    }
  };
  const open = new Promise((r) => (ws.onopen = r));
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++id;
    pending.set(i, { resolve, reject });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  return {
    open, send, events,
    waitEvent(method, timeout = 20000) {
      const hit = events.find((e) => e.method === method);
      if (hit) return Promise.resolve(hit);
      return new Promise((res, rej) => { const w = { method, resolve: res }; waiters.push(w); setTimeout(() => rej(new Error("timeout " + method)), timeout); });
    },
    /** 在页面里求值；表达式可返回 Promise。 */
    async eval(expression, awaitPromise = true) {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise });
      if (r.exceptionDetails) throw new Error("eval: " + (r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)).slice(0, 600));
      return r.result.value;
    },
    /** 轮询直到表达式为真（等的是状态而不是时长）。 */
    async until(expression, timeout = 30000, step = 150) {
      const t0 = Date.now();
      for (;;) {
        const v = await this.eval(expression);
        if (v) return v;
        if (Date.now() - t0 > timeout) throw new Error("until timeout: " + expression);
        await sleep(step);
      }
    },
    /** 收集页面错误（异常 / console.error / 日志错误）。 */
    errors() {
      return events.filter((e) =>
        e.method === "Runtime.exceptionThrown" ||
        (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") ||
        (e.method === "Log.entryAdded" && e.params.entry.level === "error")
      ).map((e) => e.method === "Runtime.exceptionThrown" ? (e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text)
        : e.method === "Log.entryAdded" ? e.params.entry.text : e.params.args.map((a) => a.value ?? a.description).join(" "));
    },
    close: () => ws.close(),
  };
}
