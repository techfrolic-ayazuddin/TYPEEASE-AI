// Run with Electron after npm run build. Only the production renderers load.
const { app, BrowserWindow, nativeTheme } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(__dirname, "../..");
const out = path.resolve(process.env.TYPEEASE_QA_OUT || path.join(root, "out/review-check"));
fs.mkdirSync(out, { recursive: true });
app.setPath("userData", fs.mkdtempSync(path.join(out, "profile-")));
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
const passed = [];
function finish(failure) {
  fs.writeFileSync(path.join(out, "result.json"), JSON.stringify({ passed, failure }));
  app.exit(failure ? 1 : 0);
}
setTimeout(() => finish("timeout"), 30000);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
app.whenReady().then(async () => {
  for (const kind of ["voice", "popup"]) {
    const voice = kind === "voice";
    const win = new BrowserWindow({
      show: false, frame: false, transparent: true, width: voice ? 456 : 412, height: voice ? 300 : 452,
      webPreferences: {
        preload: path.join(__dirname, "review-preload.cjs"), partition: "review-check",
        sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      },
    });
    const wc = win.webContents;
    wc.session.setPermissionCheckHandler(() => false);
    wc.session.setPermissionRequestHandler((a,b,cb) => cb(false));
    wc.session.webRequest.onBeforeRequest((d,cb) => cb({ cancel: !d.url.startsWith("file:") }));
    const js = script => wc.executeJavaScript(script);
    const act = async script => { await js(script); await wait(100); };
    const check = async (label, condition) => {
      if (!await js(condition)) throw new Error(label);
      passed.push(label);
    };
    const shot = async name => {
      await wait(250);
      const image = await wc.capturePage();
      if (image.isEmpty()) throw new Error("empty capture");
      fs.writeFileSync(path.join(out, name + ".png"), image.toPNG());
    };
    const toggle = "document.querySelector('[aria-expanded]')";
    const hidden = "!document.body.innerHTML.includes('draft') && !document.querySelector('.voice-text')";
    for (const theme of ["light", "dark"]) {
      nativeTheme.themeSource = theme;
      await win.loadFile(path.join(root, "out/renderer", kind, "index.html"));
      await wait(350);
      if (!voice) {
        await act("fixture.popup({})");
        await check(theme+" review hint","document.body.innerText.includes('Apply replaces your selected text')");
        await shot(theme+"-writing");
        const press = value => act("Array.from(document.querySelectorAll('button')).find(el => el.innerText.trim() === "+JSON.stringify(value)+").click()");
        await press("Tone ▾");
        await press("Professional");
        await check(theme+" tone", "fixture.actions().some(a => a.mode === 'professional')");
        await press("Hindi script ▾");
        await press("Roman Hindi → Devanagari");
        await check(theme+" script", "fixture.actions().some(a => a.direction === 'hi-latin-to-deva')");
        await press("Hindi script ▾");
        await press("Hindi → Roman Hindi");
        await check(theme+" romanization", "fixture.actions().some(a => a.direction === 'hi-deva-to-latin')");
        await press("Actions ▾");
        await check(theme+" temporary instructions", "document.body.innerText.includes('Custom Instructions') && document.body.innerText.includes('Rewrite wording')");
        await press("Rewrite wording");
        await press("Translate");
        await check(theme+" translation choices","document.querySelectorAll('[role=option]').length > 1");
        await act("document.querySelectorAll('[role=option]')[1].click()");
        await check(theme+" language action", "fixture.actions().some(a => a.type === 'set-output-language' && a.language !== 'same')");
        await act("fixture.popup({selectionValid:false,applyStatus:'failed',applyMessage:'Write unconfirmed',applyAdvice:'The write could not be confirmed. Check the original editor and clipboard before copying or pasting.'})");
        await check(theme+" uncertain recovery", "document.body.innerText.includes('Check the original editor') && document.querySelector('button[aria-label^=Apply]').disabled && document.body.innerText.includes('Copy Instead')");
        await shot(theme+"-uncertain");
        await act("fixture.popup({phase:'too-short',original:'123',output:''})");
        await check(theme+" minimum","document.body.innerText.includes('Select at least one word')");
        continue;
      }
      await check(theme+" concealed",hidden+" && "+toggle+".getAttribute('aria-expanded')==='false'");
      const concealedAX = async label => {
        const {nodes} = await wc.debugger.sendCommand("Accessibility.getFullAXTree");
        if (JSON.stringify(nodes).includes("draft")) throw new Error("hidden AX");
        passed.push(theme+" concealed AX "+label);
      };
      await shot(theme+"-hidden");
      wc.debugger.attach("1.3");
      await concealedAX("initial");
      await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled",{enabled:true});
      const key = async (key,code,windowsVirtualKeyCode) => {
        for(const type of ["keyDown","keyUp"])
          await wc.debugger.sendCommand("Input.dispatchKeyEvent",{type,key,code,windowsVirtualKeyCode});
        await wait(120);
      };
      await key("Tab","Tab",9);
      await check(theme+" keyboard focus","document.activeElement==="+toggle+" && [...document.querySelectorAll('button')].every(b=>b.tabIndex===0 && !b.disabled)");
      await key(" ","Space",32);
      await check(theme+" both versions","document.querySelectorAll('.voice-text p').length===2 && document.querySelector('.voice-text').tabIndex===0");
      await shot(theme+"-review");
      await act("document.querySelector('.voice-text button').click()");
      await check(theme+" editable review","document.activeElement===document.querySelector('.voice-text textarea') && document.activeElement.value.length>0");
      await act("document.querySelector('.voice-text textarea').value='draft edit'; document.querySelectorAll('.voice-actions button')[1].click()");
      await check(theme+" discard edits","!document.querySelector('textarea') && document.querySelectorAll('.voice-text p').length===2 && !document.body.innerText.includes('draft edit')");
      await act(toggle+".click()");
      await check(theme+" hide",hidden);
      await act(toggle+".click()");
      await act("window.dispatchEvent(new Event('blur'))");
      await check(theme+" blur",hidden);
      await concealedAX("after blur");
      await act("fixture.delay(80); "+toggle+".click(); window.dispatchEvent(new Event('blur'))");
      await check(theme+" stale disclosure",hidden);
      await act("fixture.delay(0); "+toggle+".click()");
      await check(theme+" no auto Copy","fixture.copies().length===0 && localStorage.length===0 && sessionStorage.length===0");
      await act("document.querySelectorAll('.voice-actions button')[1].click(); document.querySelectorAll('.voice-actions button')[2].click()");
      await check(theme+" Copy routing","JSON.stringify(fixture.copies())==='[true,false]'");
      await act("fixture.voice({session:'next',processed:null,message:'Conversion failed. Review or copy the original.'})");
      await check(theme+" replacement",hidden+" && document.querySelectorAll('.voice-actions button').length===2");
      await act(toggle+".click()");
      await check(theme+" original alone","document.querySelectorAll('.voice-text p').length===1 && !document.body.innerHTML.includes('review the draft')");
      await act(toggle+".focus()");
      await key("Escape","Escape",27);
      wc.debugger.detach();
      await check(theme+" Escape",hidden+" && !document.querySelector('main')");
    }
    win.destroy();
  }
  finish(null);
}).catch(error => finish(error.message));
