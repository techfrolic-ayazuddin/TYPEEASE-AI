import { app, BrowserWindow } from "electron";
import { writeFileSync, readFileSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { syntheticInput } from "./tone";
let requests = 0;
export async function mockSpeech(_url, init) {
  assert.equal(init.body.get("file").type, "audio/wav");
  requests++;
  return Response.json({ text: "Blue seven" });
}
export async function probe(win, helper, controller, settings) {
  const wc = win.webContents;
  const run = (code) => wc.executeJavaScript(code);
  const log = (...args) => console.log("VOICE_CHECK", ...args);
  const until = async (test, label) => {
    for (let i = 0; i < 80; i++) {
      if (await test()) return;
      await wait(100);
    }
    throw Error(label);
  };
  const watchdog = setTimeout(() => app.exit(1), 38000);
  try {
    const dir = app.getPath("userData");
    assert(basename(dir).startsWith("typeease-extended-") && dir === process.env.TYPEEASE_USER_DATA_DIR);
    await until(() => helper.status.state === "connected", "native");
    if(process.env.TYPEEASE_AGENT_PATH) assert.equal(helper.child.spawnfile,process.env.TYPEEASE_AGENT_PATH);
    log("helper connected", settings().voice.minutes);
    assert.equal(settings().voice.minutes, 2);
    await until(() => wc.getURL() && !wc.isLoading(), "main");
    const overlay = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().includes("/voice/index.html"),
    ).webContents;
    for (const page of [wc, overlay]) {
      page.session.setPermissionRequestHandler((_w, _p, cb) => cb(false));
      page.session.setPermissionCheckHandler(() => false);
    }
    await overlay.executeJavaScript(syntheticInput);
    await overlay.executeJavaScript(`window.AudioWorkletNode=class extends AudioWorkletNode {
      constructor(c,...a){super(c,...a);c.addEventListener("statechange",()=>(statusData.states??=[]).push(c.state));
        this.addEventListener("processorerror",()=>statusData.processor=true)}
    };void 0`);
    win.show();
    win.focus();
    await wait(1000);
    wc.send("voice:open");
    const select = "document.querySelector('select[aria-label=\"Maximum recording time\"]')";
    await until(() => run("!!" + select), "selector");
    assert.equal(await run(select + ".value"), "2");
    await run(
      "(()=>{const el=" +
        select +
        ';el.value="15";el.dispatchEvent(new Event("change",{bubbles:true}));el.scrollIntoView({block:"center"})})()',
    );
    await until(() => settings().voice.minutes === 15, "settings");
    await wait(750);
    assert.equal(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).voice.minutes, 15);
    const mode = 'document.querySelector(\'select[aria-label="Smart Formatting"]\')';
    await run("(()=>{const el="+mode+";el.focus();el.value='improve';el.dispatchEvent(new Event('change',{bubbles:true}));el.scrollIntoView({block:'center'})})()");
    await until(()=>settings().voice.mode==="improve","mode");
    const press = (keyCode) => {
      wc.sendInputEvent({type:"keyDown",keyCode});
      wc.sendInputEvent({type:"keyUp",keyCode});
    };
    press("Tab");
    await until(()=>run("document.activeElement.type==='checkbox' && document.activeElement.closest('label').textContent.includes('Spoken formatting commands')"),"tab");
    press("Space");
    await until(()=>settings().voice.spokenCommands,"commands");
    await until(()=>JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).voice.spokenCommands,"persist");
    const size = win.getSize();
    win.setSize(1000, 710);
    await wait(400);
    assert(await run("document.documentElement.scrollWidth<=innerWidth && "+mode+".getBoundingClientRect().right<=innerWidth"));
    log("keyboard and compact layout",await run("[innerWidth,innerHeight,devicePixelRatio]"));
    win.setSize(...size);
    await wait(400);
    await run(mode+".scrollIntoView({block:'center'})");
    for(const theme of ["light","dark","system"]){
      await run("window.electronAPI.settings.set({path:'appearance.theme',value:'"+theme+"'})");
      await wait(400);
      assert.equal(settings().appearance.theme,theme);
      assert(await run("document.documentElement.scrollWidth<=window.innerWidth"));
      writeFileSync(resolve("docs/future/15H.1-settings-"+theme+".png"), (await wc.capturePage()).toPNG());
    }
    await run("(()=>{const el="+mode+";el.value='original';el.dispatchEvent(new Event('change',{bubbles:true}))})()");
    await until(()=>settings().voice.mode==="original","original");
    log("settings saved", settings().voice.minutes);
    await run('[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Record").click()');
    await until(() => controller.state.phase === "listening", "listening");
    assert.equal(controller.state.minutes, 15);
    log("listening", controller.state.minutes);
    await wait(1500);
    assert.equal(requests, 0);
    assert.equal(controller.state.phase,"listening");
    await overlay.executeJavaScript(
      '[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Stop").click()',
    );
    await until(() => controller.state.phase === "review", "review");
    assert.equal(requests, 1);
    assert.equal(await overlay.executeJavaScript("statusData.live"), 0);
    log("review", requests);
    await overlay.executeJavaScript(
      '[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Discard recording").click()',
    );
    await until(() => controller.state.phase === "cancelled", "discard");
    log("PASS");
  } catch (e) {
    const target = BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes("/voice/index.html"));
    if(target) log("capture status", JSON.stringify(await target.webContents.executeJavaScript("window.statusData")));
    process.exitCode=1;
    log("FAIL", e.message, controller.state.phase, controller.state.message);
  } finally {
    clearTimeout(watchdog);
    app.quit();
  }
}
