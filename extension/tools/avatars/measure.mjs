// CHROME_BIN=/path/to/chrome-headless-shell node extension/tools/avatars/measure.mjs
// Use --check to check the setup without replacing recorded data or the demo.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const check = process.argv.includes("--check");
const rounds = check ? 1 : 6;
const period = check ? 500 : 2000;
const counts = check ? [1] : [0, 1, 10, 30, -30]; // negative counts reuse one face
const orders = [
  ["png", "step", "svg"], ["svg", "png", "step"], ["step", "svg", "png"],
  ["svg", "step", "png"], ["step", "png", "svg"], ["png", "svg", "step"],
];
const url = "data:text/html," + encodeURIComponent(
  '<!doctype html><meta charset="UTF-8"><style>body{margin:12px;background:#f7f7f7}main{display:grid;grid-template-columns:repeat(8,34px);gap:12px}</style><main></main>',
);
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("./compare.js", import.meta.url))],
  bundle: true, write: false, format: "iife", globalName: "lab", minify: true, target: "chrome120",
});

// Chromium's private debugging pipe carries zero-terminated JSON. No port or live user profile.
function connect(child) {
  const pending = new Map();
  let id = 0;
  let buffer = "";
  let loaded;
  child.stdio[4].setEncoding("utf8").on("data", (chunk) => {
    const packets = (buffer + chunk).split("\0");
    buffer = packets.pop();
    for (const packet of packets) {
      const message = JSON.parse(packet);
      if (message.method === "Page.loadEventFired") loaded?.();
      const task = pending.get(message.id);
      if (!task) continue;
      pending.delete(message.id);
      clearTimeout(task.timeout);
      if (message.error) task.reject(new Error(message.error.message));
      else task.resolve(message.result);
    }
  });
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Timeout waiting for " + method)), 15000);
      pending.set(++id, { resolve, reject, timeout });
      child.stdio[3].write(JSON.stringify({ id, sessionId, method, params }) + "\0");
    });
  }
  return {
    send,
    onLoad: () => new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Page did not load")), 15000);
      loaded = () => { clearTimeout(timeout); resolve(); };
    }),
  };
}

async function measure(child) {
  const { send, onLoad } = connect(child);
  const { product: version } = await send("Browser.getVersion");
  const { gpu } = await send("SystemInfo.getInfo");
  const engine = {
    version, renderer: gpu.auxAttributes.glRenderer,
    compositing: gpu.featureStatus.gpu_compositing, raster: gpu.featureStatus.rasterization,
  };
  const { targetInfos } = await send("Target.getTargets");
  const targetId = targetInfos.find((target) => target.type === "page").targetId;
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await page("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const stats = async () => Object.fromEntries((await page("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  await page("Page.enable");
  await page("Performance.enable", { timeDomain: "threadTicks" });
  const mount = async (kind, n) => {
    await Promise.all([onLoad(), page("Page.navigate", { url })]);
    await evaluate(outputFiles[0].text + '\nwindow.host=document.querySelector("main");void 0');
    return evaluate(`lab.scene(host,"${kind}",${Math.abs(n)},${n < 0})`);
  };
  const read = () => evaluate(`({
    active:document.getAnimations().filter(a=>a.playState==="running").length,
    time:document.getAnimations()[0]?.currentTime,visible:document.visibilityState,dpr:devicePixelRatio
  })`);
  const results = [];
  for (let round = 0; round < rounds; round++) {
    for (const n of round % 2 ? counts.slice().reverse() : counts) {
      for (const kind of n === 0 ? ["svg"] : orders[round]) {
        const cold = await mount(kind, n);
        await wait(450);
        const first = await read();
        const a = await stats();
        await wait(period);
        const z = await stats();
        const last = await read();
        const inactive = kind === "svg" ? first.active !== 3 * Math.abs(n) || last.time === first.time : z.RecalcStyleCount <= a.RecalcStyleCount;
        if (first.visible !== "visible" || last.visible !== "visible" || first.dpr !== 2 || (n && inactive)) {
          throw new Error("Invalid offscreen measurement " + JSON.stringify({ first, last }));
        }
        const seconds = z.Timestamp - a.Timestamp;
        const metric = (name) => +((z[name] - a[name]) * 1000 / seconds).toFixed(3);
        const sample = {
          round, n, kind, cold, seconds, main: metric("ThreadTime"), task: metric("TaskDuration"),
          renderer: metric("ProcessTime"), style: metric("RecalcStyleDuration"), layout: metric("LayoutDuration"),
          js: metric("ScriptDuration"), cycles: +((z.RecalcStyleCount - a.RecalcStyleCount) / seconds).toFixed(1),
        };
        console.log(JSON.stringify(sample));
        results.push(sample);
      }
    }
  }
  // Sampling computed styles wakes the main thread, so do this separately.
  const updates = {};
  for (const kind of orders[0]) {
    await mount(kind, 1);
    await wait(400);
    updates[kind] = await evaluate(`new Promise(resolve => {
      const el = host.firstElementChild.firstElementChild;
      const value = el.tagName === "SPAN" ? () => getComputedStyle(el).backgroundPositionX : () => getComputedStyle(el.firstElementChild).transform;
      let start, prev, frames = 0, changes = 0;
      function sample(t) {
        const v = value();
        if (start !== undefined) { frames++; if (prev !== v) changes++; }
        else start = t;
        prev = v;
        if (t - start >= 2000) resolve({ display: +(frames * 1000 / (t - start)).toFixed(1), changes: +(changes * 1000 / (t - start)).toFixed(1) });
        else requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    })`);
  }
  const system = [cpus()[0].model, version.split(".")[0].replace("HeadlessChrome/", "Chromium "), Math.round(updates.svg.display) + " Hz"].join(" · ");
  return { engine, rounds, period, results, updates, system };
}

if (!process.env.CHROME_BIN) throw new Error("Set CHROME_BIN to a chrome-headless-shell executable");
const profile = mkdtempSync(join(tmpdir(), "avatar-chrome-"));
const child = spawn(process.env.CHROME_BIN, [
  "--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
  "--user-data-dir=" + profile, "--window-size=720,540", "--force-device-scale-factor=2", "--enable-gpu", "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
try {
  await once(child, "spawn");
  const data = await measure(child);
  console.log(data.system, data.updates);
  if (!check) {
    const out = new URL("../../../state/avatar-lab/", import.meta.url);
    mkdirSync(out, { recursive: true });
    writeFileSync(new URL("results.json", out), JSON.stringify(data, null, 2));
    await import("./build.mjs");
  }
} finally {
  if (child.pid && child.exitCode === null && child.signalCode === null) {
    child.kill();
    await once(child, "exit");
  }
  rmSync(profile, { recursive: true, force: true });
}
