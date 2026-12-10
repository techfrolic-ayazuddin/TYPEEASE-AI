/** Isolated packaged UI QA. No clipboard, microphone, startup registration or network calls. */
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const root = process.cwd();
const dest = path.join(root, "docs/evidence/STAGE-12");
fs.mkdirSync(dest, { recursive: true });
const scale = process.env.TYPEEASE_QA_SCALE || "1";
if (!["1", "1.25", "1.5", "2"].includes(scale)) throw Error("Unsupported QA scale");
const port = 19672;
const env = { ...process.env, TYPEEASE_QA_STARTED: String(Date.now()) };
delete env.NODE_OPTIONS;
delete env.ELECTRON_RUN_AS_NODE;
const child = cp.spawn(
  process.env.TYPEEASE_QA_EXECUTABLE || path.join(root, "release/win-unpacked/TypeEase AI.exe"),
  [
    `--inspect-brk=127.0.0.1:${port}`,
    `--force-device-scale-factor=${scale}`,
    ...(env.TYPEEASE_QA_PROFILE ? ["--startup"] : []),
  ],
  { cwd: root, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
);
const log = fs.createWriteStream(path.join(dest, `runtime-${scale}.log`));
child.stdout.pipe(log);
child.stderr.pipe(log);
const exited = new Promise((resolve) => child.on("exit", resolve));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function setup() {
  const fs = require("node:fs"),
    path = require("node:path"),
    os = require("node:os"),
    assert = require("node:assert/strict");
  const { app, net, BrowserWindow, nativeTheme } = require("electron");
  const dest = path.resolve("docs/evidence/STAGE-12");
  const scale = process.env.TYPEEASE_QA_SCALE || "1";
  const profile = process.env.TYPEEASE_QA_PROFILE || fs.mkdtempSync(path.join(os.tmpdir(), "typeease12-qa-"));
  if (!path.basename(profile).startsWith("typeease12-qa-"))
    throw Error("Only isolated Stage 12 profiles allowed");
  app.setPath("userData", profile);
  process.env.TYPEEASE_USER_DATA_DIR = profile;
  if (!process.env.TYPEEASE_QA_PROFILE)
    fs.writeFileSync(
      path.join(profile, "settings.json"),
      JSON.stringify({
        version: 5,
        selection: { enabled: false, hotkeyEnabled: false },
        voice: { enabled: false },
        appearance: { theme: "dark", reduceMotion: true },
      }),
    );
  const report = {
    profile,
    packaged: app.isPackaged,
    scale,
    cases: [],
    errors: [],
    networkCalls: 0,
    startupWrites: 0,
  };
  net.fetch = async () => {
    report.networkCalls++;
    throw Error("QA network blocked");
  };
  app.setLoginItemSettings = () => {
    report.startupWrites++;
    throw Error("QA startup write blocked");
  };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const store = () => fs.writeFileSync(path.join(dest, `ui-${scale}.json`), JSON.stringify(report, null, 2));
  let running = false;
  const soakSeconds = Number(process.env.TYPEEASE_QA_SOAK_SECONDS || 0);
  const timeout = setTimeout(
    () => {
      report.errors.push("timeout");
      store();
      app.quit();
    },
    (120 + soakSeconds) * 1000,
  );
  app.on("browser-window-created", (_event, window) => {
    window.webContents.on("console-message", (_event, details) => {
      if (details.level === "error") report.errors.push(details.message);
    });
    window.webContents.on("preload-error", (_event, _path, error) => report.errors.push(String(error)));
    window.webContents.once("did-finish-load", () => {
      if (running || !window.webContents.getURL().includes("/main/")) return;
      running = true;
      report.mainLoadMs = Date.now() - Number(process.env.TYPEEASE_QA_STARTED);
      setTimeout(async () => {
        const js = (code) => window.webContents.executeJavaScript(code, true);
        const change = async (key, value) => {
          await js(`window.electronAPI.settings.set(${JSON.stringify({ path: key, value })})`);
          await wait(120);
        };
        const click = async (selector) => {
          await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
          await wait(130);
        };
        const textButton = async (text) => {
          await js(
            `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`,
          );
          await wait(150);
        };
        const input = async (label, value) => {
          await js(
            `(()=>{const input=document.querySelector(${JSON.stringify(`input[aria-label="${label}"]`)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`,
          );
          await wait(120);
        };
        const navigate = async (screen, section) => {
          window.webContents.send("app:navigate", { screen, section });
          await wait(250);
        };
        try {
          assert(app.isPackaged);
          if (process.env.TYPEEASE_QA_PROFILE) {
            assert(!window.isVisible());
            report.hiddenStartup = true;
            const saved = await js("window.electronAPI.settings.get()");
            assert.deepEqual(saved.apps.selectedApps, ["notepad.exe"]);
            assert(saved.apps.restrictToSelected);
            assert.equal(saved.apps.globalWritingMode, "friendly");
            report.persistence = true;
            if (process.env.TYPEEASE_QA_EXPECT_HISTORY) {
              const history = await js(
                "window.electronAPI.history.list({query:'Stage12PersistenceMarker',limit:10,offset:0})",
              );
              assert.equal(history.entries[0]?.result_text, "Stage12PersistenceMarker");
              report.historyPersistence = true;
            }
          }
          window.unmaximize();
          window.setSize(1200, 800);
          window.show();
          await navigate("settings", "apps");
          await change("apps.restrictToSelected", false);
          await change("apps.selectedApps", []);
          await input("Executable to allow", " NOTEPAD.EXE ");
          await textButton("Add app");
          assert.deepEqual((await js("window.electronAPI.settings.get()")).apps.selectedApps, [
            "notepad.exe",
          ]);
          await input("Executable to allow", "chrome.exe");
          await textButton("Add app");
          await input("Search selected applications", "chrome");
          assert(!(await js(`!!document.querySelector('button[aria-label="Remove notepad.exe"]')`)));
          await input("Search selected applications", "");
          await textButton("Clear selected apps");
          await textButton("Cancel");
          assert.equal((await js("window.electronAPI.settings.get()")).apps.selectedApps.length, 2);
          await textButton("Clear selected apps");
          await textButton("Confirm clear selected apps");
          assert.equal((await js("window.electronAPI.settings.get()")).apps.selectedApps.length, 0);
          await click('button[aria-label="Restrict to selected apps"]');
          assert((await js("window.electronAPI.settings.get()")).apps.restrictToSelected);
          assert((await js("window.electronAPI.apps.getRules()")).every((row) => row.mode === "disabled"));
          await input("Executable to allow", "notepad.exe");
          await textButton("Add app");
          report.selectedAppsUi = true;
          for (const theme of ["dark", "light", "system"]) {
            await change("appearance.theme", theme);
            if (theme === "system") {
              nativeTheme.themeSource = "light";
              await wait(150);
            }
            const selectedLabelContrast = await js(
              `(()=>{const label=document.querySelector('button[aria-label="Remove notepad.exe"]').previousElementSibling;const rgb=c=>c.match(/[\\d.]+/g).map(Number);let parent=label,bg;while(parent){const c=rgb(getComputedStyle(parent).backgroundColor);if(c.length===3||c[3]===1){bg=c;break}parent=parent.parentElement}if(!bg)throw Error('No opaque label background');const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4}).reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);const a=lum(rgb(getComputedStyle(label).color)),b=lum(bg);return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)})()`,
            );
            assert(selectedLabelContrast >= 4.5, `Selected app label contrast: ${selectedLabelContrast}`);
            const selector = 'button[aria-label="Global default writing mode"]';
            await js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);
            await click(selector);
            const geometry = await js(
              `(()=>{const m=document.querySelector('[role="menu"]'),r=m.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,focused:m.contains(document.activeElement),count:m.querySelectorAll('button').length,dpr:devicePixelRatio,theme:document.documentElement.getAttribute('data-theme')}})()`,
            );
            assert(
              geometry.left >= 0 &&
                geometry.top >= 0 &&
                geometry.right <= geometry.width + 1 &&
                geometry.bottom <= geometry.height + 1,
            );
            assert(geometry.focused && geometry.count === 9);
            await js(
              `document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'End',bubbles:true}));document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}))`,
            );
            fs.writeFileSync(
              path.join(dest, `apps-${theme}-${scale}.png`),
              (await window.webContents.capturePage()).toPNG(),
            );
            await js(
              `document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`,
            );
            await wait(80);
            assert(
              await js(`document.activeElement.getAttribute('aria-label')==='Global default writing mode'`),
            );
            report.cases.push({ theme, geometry, selectedLabelContrast });
          }
          window.setSize(900, 600);
          await wait(150);
          await js(
            `document.querySelector('button[aria-label="Global default writing mode"]').scrollIntoView({block:'center'})`,
          );
          await click('button[aria-label="Global default writing mode"]');
          report.minimumWindow = await js(
            `(()=>{const r=document.querySelector('[role="menu"]').getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight}})()`,
          );
          assert(
            report.minimumWindow.left >= 0 &&
              report.minimumWindow.right <= report.minimumWindow.width + 1 &&
              report.minimumWindow.bottom <= report.minimumWindow.height + 1,
          );
          await js(
            `document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`,
          );
          await change("apps.globalWritingMode", "friendly");
          window.setSize(1200, 800);
          for (const [screen, section] of [
            ["dashboard"],
            ["history"],
            ["settings", "ai"],
            ["settings", "writing-style"],
            ["settings", "shortcuts"],
            ["settings", "appearance"],
            ["settings", "about"],
          ]) {
            await navigate(screen, section);
            const dom = await js(
              `({text:document.body.innerText.length,overflow:document.documentElement.scrollWidth>innerWidth})`,
            );
            assert(dom.text > 30);
            report.cases.push({ screen, section, ...dom });
            if (section === "ai") {
              await textButton("Change provider");
              const menu = await js(
                "(()=>{const m=document.querySelector('[role=menu]'),r=m.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:innerWidth,height:innerHeight,focused:m.contains(document.activeElement)}})()",
              );
              assert(
                menu.left >= 0 &&
                  menu.top >= 0 &&
                  menu.right <= menu.width + 1 &&
                  menu.bottom <= menu.height + 1 &&
                  menu.focused,
              );
              report.providerMenu = menu;
              await js(
                "document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))",
              );
            }
            fs.writeFileSync(
              path.join(dest, `${screen}-${section || "main"}-${scale}.png`),
              (await window.webContents.capturePage()).toPNG(),
            );
          }
          assert.equal((await js("window.electronAPI.distribution.updateState()")).phase, "disabled");
          report.helper = await js("window.electronAPI.helper.getStatus()");
          assert.equal(report.helper.state, "connected");
          const popup = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/popup/"));
          assert(popup);
          const source = fs.readFileSync(path.resolve("src/shared/popup/types.ts"), "utf8");
          const literal = source.match(/export const INITIAL_POPUP_STATE: PopupState = (\{[\s\S]*?\n\});/)[1];
          const base = require("node:vm").runInNewContext("(" + literal + ")");
          const paint = [];
          popup.setBounds({ x: 100, y: 100, width: 420, height: 500 });
          popup.showInactive();
          report.popupURL = popup.webContents.getURL();
          report.popupDOM = await popup.webContents.executeJavaScript("document.body.innerText");
          store();
          for (let i = 0; i < 61; i++) {
            const marker = `Synthetic popup rendering sample ${i}`;
            const started = performance.now();
            popup.webContents.send("popup:state", {
              ...base,
              visible: true,
              phase: "result",
              sessionId: 1,
              original: "Synthetic source for rendering only.",
              output: marker,
              selectionValid: false,
              reduceMotion: true,
            });
            const rendered = await popup.webContents.executeJavaScript(
              `new Promise((resolve,reject)=>{let n=0;const frame=()=>{if(document.body.innerText.includes(${JSON.stringify(marker)}))requestAnimationFrame(()=>resolve(true));else if(n++<180)requestAnimationFrame(frame);else resolve({failure:document.body.innerText.slice(0,300)});};requestAnimationFrame(frame)})`,
            );
            assert.equal(rendered, true, JSON.stringify(rendered));
            paint.push(performance.now() - started);
          }
          report.popupPaint = {
            definition:
              "Main send through IPC to DOM marker plus next animation frame; excludes capture and selection policy/controller",
            coldMs: paint[0],
            warmMs: paint.slice(1),
            p95Ms: [...paint.slice(1)].sort((a, b) => a - b)[56],
          };
          fs.writeFileSync(
            path.join(dest, `popup-${scale}.png`),
            (await popup.webContents.capturePage()).toPNG(),
          );
          popup.hide();
          assert.equal(report.networkCalls, 0);
          assert.equal(report.startupWrites, 0);
          assert(fs.existsSync(path.join(profile, "typeease.db")));
          window.close();
          await wait(150);
          assert(!window.isVisible() && !window.isDestroyed());
          report.closeToTray = true;
          if (soakSeconds > 0) {
            await wait(5000);
            const manifest = () => {
              const metrics = app.getAppMetrics();
              fs.writeFileSync(
                path.join(dest, "isolated-pids.json"),
                JSON.stringify({
                  isolated: true,
                  profile,
                  pids: [...metrics.map((m) => m.pid), report.helper.pid].filter(Boolean),
                  metrics: metrics.map((m) => ({
                    pid: m.pid,
                    cpuSeconds: m.cpu.cumulativeCPUUsage,
                    creationTime: m.creationTime,
                  })),
                }),
              );
            };
            manifest();
            const refresh = setInterval(manifest, 1000);
            report.soakStarted = new Date().toISOString();
            store();
            await wait(soakSeconds * 1000);
            clearInterval(refresh);
            report.soakEnded = new Date().toISOString();
          }
          assert.equal(report.errors.length, 0);
          report.passed = true;
        } catch (error) {
          report.errors.push(String(error.stack));
        } finally {
          clearTimeout(timeout);
          store();
          app.quit();
        }
      }, 1300);
    });
  });
  app.on("will-quit", () => {
    report.gracefulQuit = true;
    store();
  });
}
(async () => {
  let target;
  for (let i = 0; i < 150; i++) {
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())[0];
      break;
    } catch {
      await wait(100);
    }
  }
  if (!target) throw Error("Packaged inspector unavailable");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  let id = 0,
    onPause;
  const pending = new Map(),
    paused = new Promise((r) => (onPause = r));
  ws.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(Error(JSON.stringify(m.error)));
      else p.resolve(m.result);
    } else if (m.method === "Debugger.paused") onPause(m.params);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  await send("Debugger.enable");
  await send("Runtime.runIfWaitingForDebugger");
  const pause = await paused;
  const result = await send("Debugger.evaluateOnCallFrame", {
    callFrameId: pause.callFrames[0].callFrameId,
    expression: `(${setup.toString()})()`,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
  await send("Debugger.resume");
  ws.close();
  const code = await exited;
  const report = JSON.parse(fs.readFileSync(path.join(dest, `ui-${scale}.json`), "utf8"));
  if (code === 0 && report.passed && !env.TYPEEASE_QA_PROFILE) {
    // Seed only the closed isolated DB, then verify through real IPC on the next launch.
    if (!path.basename(report.profile).startsWith("typeease12-qa-")) throw Error("Invalid seed profile");
    const SQL = await require("sql.js")();
    const dbPath = path.join(report.profile, "typeease.db");
    const db = new SQL.Database(fs.readFileSync(dbPath));
    db.run(
      "INSERT INTO history_entries (id,created_at,original_text,result_text,action) VALUES (?,?,?,?,?)",
      [
        "12121212-1212-4212-8212-121212121212",
        Date.now(),
        "Synthetic restart source",
        "Stage12PersistenceMarker",
        "copied",
      ],
    );
    fs.writeFileSync(dbPath, db.export());
    db.close();
    report.closedDatabaseFixtureSeeded = true;
    fs.writeFileSync(path.join(dest, `ui-${scale}.json`), JSON.stringify(report, null, 2));
  }
  console.log(
    JSON.stringify({ code, passed: report.passed, errors: report.errors, profile: report.profile, scale }),
  );
  if (code !== 0 || !report.passed) process.exitCode = 1;
})().catch((error) => {
  console.error(error);
  child.kill();
  process.exitCode = 1;
});
