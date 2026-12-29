// Run from repository root with Electron. Isolated, offline, only a transient no-op registration check in dev.
const { app, session, BrowserWindow, Tray } = require("electron");
const fs = require("node:fs");
const { resolve, join } = require("node:path");
const os = require("node:os");
const cp = require("node:child_process");
const { monitorEventLoopDelay } = require("node:perf_hooks");
const { setTimeout: wait } = require("node:timers/promises");
const label = process.env.PERF_LABEL || "soak";
if (!/^\w+$/.test(label)) throw Error("bad label");
const seconds = Number(process.env.PERF_SECONDS || 1800);
const start = Number(process.env.PERF_START || Date.now() - process.uptime() * 1000);
const elapsed = () => Math.round(Date.now() - start);
const dir = process.env.PERF_REUSE
  ? join(os.tmpdir(), process.env.PERF_REUSE)
  : fs.mkdtempSync(join(os.tmpdir(), "typeease-bench-"));
if (process.env.PERF_REUSE && !/^typeease-bench-[a-zA-Z0-9]{6}$/.test(process.env.PERF_REUSE))
  throw Error("invalid profile");
const log = (phase, data = {}) =>
  fs.appendFileSync(
    resolve("out", label + ".jsonl"),
    JSON.stringify({ phase, ms: elapsed(), ...data }) + "\n",
  );
app.setPath("userData", dir);
process.argv.push("--startup");
process.env.TYPEEASE_USER_DATA_DIR = dir;
process.env.TYPEEASE_AI_PROVIDER = "mock";
process.env.TYPEEASE_AGENT_PATH = resolve(
  "native/TypeEase.Agent/src/TypeEase.Agent/bin",
  process.env.PERF_BASE ? "Debug/net10.0-windows/win-x64" : "Perf",
  "TypeEase.Agent.exe",
);
if (!process.env.PERF_BASE) process.env.TYPEEASE_AGENT_PATH = resolve("resources/native/TypeEase.Agent.exe");
for (const k of ["TYPEEASE_VOICE_FIXTURE", "TYPEEASE_OPENAI_BASE_URL", "TYPEEASE_VOICE_DIAGNOSTICS"])
  delete process.env[k];
if (!process.env.PERF_DEV) delete process.env.ELECTRON_RENDERER_URL;
if (!process.env.PERF_REUSE)
  fs.writeFileSync(
    join(dir, "settings.json"),
    JSON.stringify({
      version: 5,
      selection: { enabled: false, hotkeyEnabled: false },
      voice: { enabled: false, shortcut: "", handsFreeShortcut: "" },
    }),
  );
log("entry", { pid: process.pid, profile: dir });
const menu = Tray.prototype.setContextMenu;
Tray.prototype.setContextMenu = function (...args) {
  const result = menu.apply(this, args);
  log("trayMenu");
  return result;
};
const delay = monitorEventLoopDelay({ resolution: 20 });
delay.enable();
let helper = 0,
  packets = 0,
  dash;
const spawn = cp.spawn;
cp.spawn = function (file, ...args) {
  const child = spawn(file, ...args);
  if (file === process.env.TYPEEASE_AGENT_PATH) {
    helper = child.pid;
    log("spawn", { helper });
    child.stdout.on("data", () => {
      if (!packets++) log("firstPacket");
    });
    child.once("exit", (code) => log("helperExit", { code }));
  }
  return child;
};
app.whenReady().then(() => {
  log("ready");
  if (process.env.PERF_DEV) {
    const { globalShortcut } = require("electron");
    for (const key of ["Control+Space", "Control+F9", "Control+Alt+Space"]) {
      const acquired = globalShortcut.register(key, () => {});
      log("registration", { key, acquired, active: globalShortcut.isRegistered(key) });
      if (acquired) globalShortcut.unregister(key);
    }
  }
  const s = session.defaultSession;
  s.setPermissionCheckHandler(() => false);
  s.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  s.webRequest.onBeforeRequest((d, cb) =>
    cb({
      cancel:
        !d.url.startsWith("file:") &&
        !(process.env.PERF_DEV && /^https?:\/\/(localhost|127\.0\.0\.1):/.test(d.url)),
    }),
  );
});
app.on("browser-window-created", (_, w) => {
  if (dash) return;
  dash = w;
  log("dashboardCreated");
  w.webContents.once("did-finish-load", async () => {
    log("loaded");
    for (let i = 0; i < 250; i++) {
      if (await w.webContents.executeJavaScript('!!document.querySelector("#root button")')) break;
      if (i === 249) throw Error("Dashboard unavailable");
      await wait(20);
    }
    log("interactive");
    await run();
  });
});
const sample = async (phase) => {
  const metrics = app
    .getAppMetrics()
    .map((m) => [m.pid, m.type, m.memory.workingSetSize, m.memory.privateBytes]);
  const ids = metrics.map((m) => m[0]).concat(helper || []);
  const counters = await new Promise((ok, fail) =>
    cp.execFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-Process -Id " +
          ids.join(",") +
          " -ErrorAction SilentlyContinue | Select-Object Id,PrivateMemorySize64,WorkingSet64,CPU,HandleCount | ConvertTo-Json -Compress",
      ],
      { windowsHide: true },
      (_, out) => (out ? ok(JSON.parse(out)) : fail(Error("process counters unavailable"))),
    ),
  );
  const io = process.resourceUsage();
  log(phase, {
    metrics,
    counters,
    packets,
    memory: process.memoryUsage(),
    resources: process.getActiveResourcesInfo(),
    listeners: app.eventNames().reduce((n, key) => n + app.listenerCount(key), 0),
    io: [io.fsRead, io.fsWrite],
    delay: delay.percentile(99) / 1e6,
    windows: BrowserWindow.getAllWindows().length,
  });
  delay.reset();
};
async function run() {
  await wait(seconds < 10 ? 650 : 2000);
  await sample("tray");
  if (process.env.PERF_CYCLES === "100") {
    const sections = [["general", "General"], ["language", "Language"], ["appearance", "Appearance"], ["privacy", "Privacy"]];
    for (let i = 0; i < 100; i++) {
      const [section, expected] = sections[i % sections.length];
      const open = performance.now();
      dash.showInactive();
      dash.webContents.send("app:navigate", { screen: "settings", section });
      let selected;
      for (let attempt = 0; attempt < 80; attempt++) {
        await wait(25);
        selected = await dash.webContents.executeJavaScript(
          `document.querySelector('nav[aria-label="Settings sections"] [aria-current="page"] span')?.textContent`,
        );
        if (selected === expected) break;
      }
      if (selected !== expected || !dash.isVisible()) throw Error("Settings navigation failed on cycle " + i);
      log("section", { section, latency: performance.now() - open });
      await wait(100);
      dash.hide();
      await wait(100);
      if (dash.isVisible()) throw Error("Dashboard did not hide");
      if (i % 10 === 9) await sample("hidden");
    }
    log("quit");
    return app.quit();
  }
  const base = Date.now();
  let cycle = 0;
  do {
    if (seconds < 10 || cycle % 30 === 0) {
      const open = performance.now();
      dash.showInactive();
      dash.webContents.send("app:navigate", { screen: "settings", section: "general" });
      const painted = await Promise.race([
        // An occluded window can stop receiving frames. A main-process
        // Promise.race alone leaves the renderer callback queued until reveal.
        dash.webContents.executeJavaScript(`new Promise(resolve => {
          let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
              clearTimeout(timer);
              resolve(true);
            });
          });
          const timer = setTimeout(() => {
            cancelAnimationFrame(frame);
            resolve(false);
          }, 2000);
        })`),
        wait(2000, false, { ref: false }),
      ]);
      const latency = performance.now() - open;
      const visibility = await Promise.race([
        dash.webContents.executeJavaScript('document.querySelector("#root button") && document.visibilityState'),
        wait(1500, null, { ref: false }),
      ]);
      log(painted ? "paint" : "paintTimeout", {
        latency, visibility, responded: !!visibility, minimized: dash.isMinimized(),
      });
      await wait(550);
      await sample("dashboard");
      if (seconds < 10) {
        dash.minimize();
        await wait(300);
        dash.showInactive();
        await wait(200);
      }
      dash.hide();
    }
    if (seconds < 10) break;
    await wait(Math.max(0, base + ++cycle * 5000 - Date.now()));
    await sample("idle");
  } while (Date.now() - base < seconds * 1000);
  log("quit");
  app.quit();
}
app.on("quit", () => log("exit"));
setTimeout(
  () => {
    log("timeout");
    app.quit();
  },
  (seconds + 40) * 1000,
).unref();
if (!process.env.PERF_DEV)
  require(resolve(process.env.PERF_BASE ? "out/ibase/main/index.js" : "out/main/index.js"));
