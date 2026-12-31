// Run with Electron after npm run build. Exercise two evaluations of the voice entry
// while idle, like a development module refresh. No shortcut, recorder or provider.
const { app, BrowserWindow, ipcMain, session } = require("electron");
const { mkdtempSync, writeFileSync, mkdirSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const baseline = process.argv.includes("--baseline");
const output = resolve("docs/future/2e");
mkdirSync(output, {recursive:true});
app.setPath("userData", mkdtempSync(join(tmpdir(), "typeease-remount-")));
app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_, __, answer) => answer(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.webRequest.onBeforeRequest((details, answer) =>
    answer({cancel: !details.url.startsWith("file:")}));
  const w = new BrowserWindow({width:360,height:166,frame:false,show:false,transparent:true,
    webPreferences:{preload:resolve("out/preload/voice.js"), sandbox:true, contextIsolation:true, backgroundThrottling:false}});
  const wc = w.webContents;
  const state = {session:randomUUID(), phase:"idle", theme:"dark", message:"", text:"", reduceMotion:true};
  ipcMain.handle("voice-ptt:state", () => state);
  let closes = 0;
  ipcMain.handle("voice-ptt:cancel", () => ++closes);
  await w.loadFile(resolve("out/renderer/voice/index.html"));
  await wait(250);
  await wc.executeJavaScript('import(document.querySelector("script[type=module]").src+"?refresh=1").then(()=>true)');
  await wait(250);
  const send = () => wc.send("voice-ptt:state", state);
  state.phase = "error";
  state.message = baseline
    ? "TypeEase could not confirm which text field you are using. Click inside it, then hold your shortcut again."
    : "We couldn’t tell which window is active. Click in a text field and use your shortcut again.";
  send();
  await wait(450);
  const count = () => wc.executeJavaScript('document.querySelectorAll(".voice-pill").length');
  const cards = await count();
  console.log({cards});
  writeFileSync(join(output, baseline ? "before.png" : "after.png"), (await wc.capturePage()).toPNG());
  assert.equal(cards, baseline ? 2 : 1);
  for (let i=1;i<50;i++) send();
  await wait(200);
  assert.equal(await count(), cards);
  await wc.executeJavaScript('document.querySelector(".voice-close").click()');
  await wait(100);
  assert.equal(closes,1);
  state.phase="cancelled";
  send();
  await wait(200);
  assert.equal(await count(),0);
  if (!baseline) {
    state.session = randomUUID();
    state.phase = "error";
    state.message = "Microphone access is unavailable. Check your microphone settings.";
    send();
    await wait(150);
    assert.equal(await count(), 1);
    assert.equal(await wc.executeJavaScript('document.body.innerText.includes("Microphone access")'), true);
  }
  console.log("Dismissed");
  app.exit(0);
}).catch(err=>{console.error(err);app.exit(1)});
