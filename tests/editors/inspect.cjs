// Bundle react-fixture.js to out/react.js before launch. Focus only our isolated local window.
const { app, BrowserWindow } = require("electron");
const { mkdtempSync, writeFileSync, copyFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const surfaces = require("./surfaces.cjs");
const assert = require("node:assert/strict");
const root = mkdtempSync(join(tmpdir(), "typeease-inspect-"));
app.setPath("userData", root);
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("force-renderer-accessibility");
const sleep = ms => new Promise(r => setTimeout(r,ms));
const report = (...data) => require("node:fs").appendFileSync("out/editor-observations.txt", data.join(" ")+"\n");
writeFileSync("out/editor-observations.txt",require("node:path").basename(root)+"\n");
async function run() {
  await app.whenReady();
  const win = new BrowserWindow({show:false,width: 650, height: 340, webPreferences:{
    sandbox:true, contextIsolation:true, partition:"local-only", backgroundThrottling:false
  }});
  const wc = win.webContents;
  wc.session.setPermissionRequestHandler((_w,_p,cb)=>cb(false));
  wc.session.webRequest.onBeforeRequest((d,cb)=>cb({cancel:!d.url.startsWith("file:") && !d.url.startsWith("about:")}));
  wc.on("will-navigate",e=>e.preventDefault());
  wc.setWindowOpenHandler(()=>({action:"deny"}));
  copyFileSync("out/react.js",join(root,"react.js"));
  const probe = resolve("tests/editors/NativeProbe/bin/Debug/net10.0-windows/win-x64/TypeEase.Agent.Tests.exe");
  async function sample(name) {
    await sleep(350);
    const active = await wc.executeJavaScript("document.activeElement.tagName");
    const child = spawn(probe,[String(process.pid),"electron.exe"],{windowsHide:true,timeout:8000});
    const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]();
    try {
      const {value} = await lines.next();
      report(name,active,value);
      if(value === "outside-fixture") return;
      const result = JSON.parse(value);
      if (name === "password" || name === "readonly") {
        assert(!result.stable && !result.safe);
        assert.equal(result.status,name==="password"?"PasswordField":"ReadOnly");
      }
      const keyCode = {"react-start":"F8","single-start":"Tab","populated-start":"End",react:"F8",single:"Tab",populated:"Home"}[name];
      if (keyCode && result.stable) {
        for (const type of ["keyDown","keyUp"]) wc.sendInputEvent({type,keyCode});
        await sleep(300);
        child.stdin.write("check\n");
        const changed = (await lines.next()).value;
        report(name+"-changed",changed);
        assert.equal(changed,"veto");
      }
    } finally { child.stdin.end(); }
  }
  for (const [name,html] of Object.entries(surfaces)) {
    const file = join(root, name+".html");
    writeFileSync(file, `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; frame-src 'self' about:"><style>body{font:18px Segoe UI;padding:40px}div,input,textarea{font:inherit;width:90%;padding:14px;border:1px solid #888}</style><h3>Local editor · ${name}</h3>${html}<button>Next</button>`);
    await wc.loadFile(file);
    if (name === "empty") { win.show(); win.focus(); await sleep(500); report("foreground",win.isFocused()); }
    if (!win.isFocused()) win.focus();
    wc.focus();
    await sleep(180);
    // Only send events to this webContents. Inspect geometry without editing content.
    const point = await wc.executeJavaScript(`(()=>{
      const r=document.querySelector("textarea,input,[contenteditable],iframe").getBoundingClientRect();
      return {x:Math.round(r.x+80),y:Math.round(r.y+23)};
    })()`);
    for(const type of ["mouseMove","mouseDown","mouseUp"])
      wc.sendInputEvent({...point,type,button:"left",clickCount:1});
    if(name==="populated") for (const type of ["keyDown","keyUp"]) wc.sendInputEvent({type,keyCode:"End"});
    await sample(name);
    if (["populated","single","react","prompt","iframe"].includes(name)) {
      for (const type of ["keyDown","keyUp"]) wc.sendInputEvent({type,keyCode:"Home"});
      await sample(name+"-start");
    }
  }
  win.destroy();
}
run().then(()=>app.exit(0),e=>{report(e.message);app.exit(1)});
