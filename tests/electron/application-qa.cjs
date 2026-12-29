// Run with Electron after npm run build. Use the built main, preload and React UI.
// Stub capture, OS integrations and delivery. Never register shortcuts or write to the clipboard.
const { app, BrowserWindow, session, globalShortcut } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const wait = require("node:timers/promises").setTimeout;
const base = path.resolve("out/main");
const dir = fs.mkdtempSync(path.resolve("out/j-profile-"));
console.log(path.basename(dir));
const shots = path.resolve(process.env.TYPEEASE_QA_OUT || "out/application-qa");
fs.mkdirSync(shots, { recursive: true });
app.setPath("userData", dir);
process.env.TYPEEASE_USER_DATA_DIR = dir;
process.env.TYPEEASE_AI_PROVIDER = "mock";
for (const name of [
  "ELECTRON_RENDERER_URL",
  "TYPEEASE_OPENAI_BASE_URL",
  "TYPEEASE_VOICE_FIXTURE",
  "TYPEEASE_VOICE_DIAGNOSTICS",
])
  delete process.env[name];
globalShortcut.register = () => false;
app.setLoginItemSettings = () => {
  throw Error("unexpected startup change");
};
app.whenReady().then(() => {
  const s = session.defaultSession;
  s.setPermissionCheckHandler(() => false);
  s.setPermissionRequestHandler((_w, _p, callback) => callback(false));
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith("file:") }));
});
const source = fs.readFileSync(path.join(base, "index.js"), "utf8");
assert.equal(source.split("supervisor.start();").length, 2);
const temp = path.join(base, "qa-" + process.pid + ".cjs");
fs.writeFileSync(
  temp,
  source.replace("supervisor.start();", "globalThis.audit={mainWindow,popup,getSettings,supervisor};"),
  { flag: "wx" },
);
try {
  require(temp);
} finally {
  fs.unlinkSync(temp);
}
let wc;
const run = (code) => wc.executeJavaScript(code);
const labels = () =>
  run(
    'Array.from(document.querySelectorAll("button"),b=>b.getAttribute("aria-label")||b.innerText).filter(Boolean)',
  );
const click = async (label) => {
  const ok = await run(
    '(()=>{const b=Array.from(document.querySelectorAll("button")).find(el=>[el.getAttribute("aria-label"),el.innerText.trim()].includes(' +
      JSON.stringify(label) +
      ")&&!el.disabled);if(!b)return false;b.click();return true})()",
  );
  if (!ok) throw Error("missing " + label + " " + JSON.stringify(await labels()));
  await wait(160);
};
const shot = async (label) => {
  await wait(180);
  fs.writeFileSync(path.join(shots, label + ".png"), (await wc.capturePage()).toPNG());
};
async function until(test) {
  for (let i = 0; i < 200; i++) {
    if (await test()) return;
    await wait(50);
  }
  throw Error("timeout " + globalThis.audit?.popup.current.phase);
}
const text = "i have completed homepage design yesterday please checking it and give me feedback";
async function check() {
  await until(() => globalThis.audit);
  const { mainWindow, popup, getSettings, supervisor } = globalThis.audit;
  supervisor.copyText = async (value) => {
    assert(value);
    console.log("copy stub");
    return true;
  };
  wc = mainWindow.webContents;
  await until(async () => !wc.isLoading() && (await labels()).length);
  await wait(700);
  console.log("fresh", getSettings().privacy.keepHistory, await labels());
  await shot("first");
  assert.equal(getSettings().privacy.keepHistory, false);
  await click("Try Offline Demo");
  assert(await run("document.body.innerText.includes('Yesterday, I sent the updated design to the client.')"));
  await click("Set Up Later");
  await wait(400);
  mainWindow.setSize(...mainWindow.getMinimumSize());
  await wait(350);
  console.log("viewport", mainWindow.getSize(), await labels());
  await shot("dashboard");
  const nav = async (prefix) => {
    const label = (await labels()).find((x) => x.startsWith(prefix));
    assert.ok(label, prefix);
    await click(label);
    await wait(240);
    console.log(prefix, await run("document.documentElement.scrollWidth-window.innerWidth"));
  };
  await nav("History");
  await shot("history");
  await nav("Settings");
  console.log("settings", await labels());
  await shot("settings");
  for (const page of [
    "Language",
    "AI",
    "Writing Style",
    "Shortcuts",
    "Apps",
    "Appearance",
    "Privacy",
    "Advanced",
    "About",
  ]) {
    await nav(page);
    assert.equal(await run("document.documentElement.scrollWidth-window.innerWidth"), 0);
    if (["AI", "Writing Style", "Privacy"].includes(page)) await shot(page.replace(" ", "-"));
  }
  await nav("Dashboard");
  await nav("Resume guide");
  await wait(300);
  console.log("reopened", await labels());
  assert((await labels()).includes("Set Up Later"));
  assert((await labels()).includes("Show original"));
  await click("Get Started");
  assert(await run("document.body.innerText.includes('2 of 3')"));
  await shot("connection");
  const open = async (value) => {
    popup.open(
      {
        captureId: 1,
        status: "ok",
        trigger: "button",
        text: value,
        textLength: value.length,
        method: "uia",
        app: {
          windowHandle: "0x10",
          processId: 1,
          processName: "notepad.exe",
          windowClass: "Notepad",
          appName: "Notepad",
        },
        rect: { x: 200, y: 200, width: 300, height: 20 },
        latencyMs: 5,
      },
      null,
    );
    await until(() =>
      BrowserWindow.getAllWindows().some(
        (w) => w.webContents.getURL().includes("/popup/") && !w.webContents.isLoading(),
      ),
    );
    wc = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes("/popup/")).webContents;
  };
  await open(text);
  await until(async () => (await labels()).includes("Fix Grammar"));
  await until(() => popup.current.phase === "result");
  console.log(popup.current.phase, popup.current.mode, await labels());
  await shot("popup");
  const result = async (mode, original = text) => {
    await until(() => ["error", "result"].includes(popup.current.phase));
    await wait(100);
    const s = popup.current;
    console.log("route", mode, s.mode, s.phase, s.outputLanguage, s.original === original);
    assert.equal(s.phase, "result");
    assert.equal(s.mode, mode);
    assert.equal(s.original, original);
  };
  await result("improve");
  await click("Copy");
  assert.equal(popup.current.copied, true);
  await click("Fix Grammar");
  await result("grammar");
  for (const [label, mode] of [
    ["Rewrite wording", "rewrite"],
    ["Simplify", "simplify"],
    ["Shorten", "shorten"],
    ["Expand", "expand"],
  ]) {
    await click("More actions");
    await click(label);
    await result(mode);
  }
  await click("Tone ▾");
  await click("Polite");
  await result("change-tone");
  await click("Output language: Same as input");
  console.log(
    "languages",
    await run('Array.from(document.querySelectorAll("[role=option]"),el=>el.innerText)'),
  );
  await run('document.querySelectorAll("[role=option]")[2].click()');
  await wait(200);
  await result("change-tone");
  assert.equal(popup.current.outputLanguage, "hi");
  assert(popup.current.warning);
  await shot("translation");
  await click("Hindi script ▾");
  await click("Roman Hindi → Devanagari");
  await result("transliterate");
  for (const [name, mode] of [
    ["Smart Reply", "smart-reply"],
    ["Summarize", "summarize"],
    ["Explain", "explain"],
  ]) {
    await click("More actions");
    await click(name);
    const choice = await run('document.querySelectorAll("button[role=menuitem]")[1]?.innerText');
    console.log("choice", choice);
    await click(choice);
    await result(mode);
  }
  await click("More actions");
  await click("Custom Instructions");
  await run(
    '(()=>{const el=document.querySelector("textarea");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(el,"Use shorter sentences.");el.dispatchEvent(new Event("input",{bubbles:true}))})()',
  );
  await wait(120);
  await click("Generate");
  await result("custom-instructions");
  await click("Close");
  await wait(500);
  await open("#mockerror please check this failed request again");
  await until(() => popup.current.phase === "error");
  await shot("error");
  console.log("error", await labels());
  await click("Retry");
  await until(() => popup.current.phase === "error");
  assert.equal(popup.current.original, "#mockerror please check this failed request again");
  const long = "API v2.1\nriya@example.test https://example.test/ नमस्ते 🙂 ".padEnd(4000, "X");
  for (const [value, phase, direction] of [
    ["", "too-short"],
    ["  \n ", "too-short"],
    ["123 ?!", "too-short"],
    // Short text waits for a choice, so a double-clicked word never starts a paid request.
    ["hello", "choose-action"],
    ["one two abcd e", "result", "ltr"],
    [long + "x", "too-long"],
    [long, "result", "ltr"],
    ["براہ کرم رپورٹ کل بھیج دیں۔", "result", "rtl"],
    ["يرجى إرسال التقرير غدا.", "result", "rtl"],
  ]) {
    await click("Close");
    await wait(350);
    await open(value);
    await until(() => popup.current.phase === phase);
    console.log("boundary", value.length, phase, direction);
    if (direction) {
      await result("improve", value);
      const layout = await run(
        '(()=>{const el=document.querySelector("[data-testid=popup-result]");return [getComputedStyle(el).direction,el.scrollWidth-el.clientWidth]})()',
      );
      assert.deepEqual(layout, [direction, 0]);
    }
  }
  console.log("finished");
}
setTimeout(() => app.exit(2), 90000).unref();
check().then(
  () => app.quit(),
  (e) => {
    console.error(e);
    app.exit(1);
  },
);
