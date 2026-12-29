const { app, BrowserWindow, nativeTheme } = require("electron"),
  path = require("node:path"),
  fs = require("node:fs");
// Build the preload first: rolldown tests/electron/onboarding-fixture.js --platform node --external electron
//   --format cjs --file <out>/dist/pre.cjs
const root = path.join(__dirname, "../.."),
  out = path.resolve(process.env.TYPEEASE_QA_OUT || path.join(root, "out/onboarding-check")),
  saved = [],
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });
app.setPath("userData", fs.mkdtempSync(path.join(out, "profile-")));
app.disableHardwareAcceleration();
fs.writeFileSync(path.join(out, "progress.txt"), "starting");
const finish = (failure) => {
  fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ saved, failure }));
  app.exit(failure ? 1 : 0);
};
setTimeout(() => finish("timeout"), 185000);
app
  .whenReady()
  .then(async () => {
    const w = new BrowserWindow({
      show: false,
      width: 1100,
      height: 760,
      useContentSize: true,
      webPreferences: {
        preload: path.join(out, "dist", "pre.cjs"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        partition: "isolated",
      },
    });
    const wc = w.webContents,
      s = wc.session,
      js = (code) => wc.executeJavaScript(code);
    s.setPermissionCheckHandler(() => false);
    s.setPermissionRequestHandler((_, p, cb) => cb(false));
    s.webRequest.onBeforeRequest((d, cb) =>
      cb({ cancel: !d.url.startsWith("file:") && !d.url.startsWith("data:") }),
    );
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("preload-error", (_, p, e) => finish("preload " + e.message));
    nativeTheme.themeSource = "dark";

    const cdp = (method, opts) => wc.debugger.sendCommand(method, opts);

    const key = async (key, windowsVirtualKeyCode) => {
      for (const type of ["keyDown", "keyUp"])
        await cdp("Input.dispatchKeyEvent", {
          type,
          key,
          windowsVirtualKeyCode,
          ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}),
        });
      await wait(200);
    };
    const open = async (search = "") => {
      await w.loadFile(path.join(root, "out/renderer/main/index.html"), { search });
      if (!wc.debugger.isAttached()) wc.debugger.attach("1.3");
      await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
      await wait(690);
    };
    const act = async (code) => {
      await js(code);
      await wait(270);
    };
    const click = async (name) =>
      act(
        "Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()===" +
          JSON.stringify(name) +
          ").click()",
      );
    const shot = async (name) => {
      await js(
        "document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).forEach(a=>a.finish())",
      );
      await wc.capturePage();
      await wait(400);
      let img = await wc.capturePage();
      if (img.isEmpty()) throw Error("Empty capture");
      fs.writeFileSync(path.join(out, name + ".png"), img.toPNG());
    };
    const check = async (name, expr) => {
      if (!(await js(expr)))
        throw Error(
          name +
            " at " +
            (await js(
              "document.activeElement.tagName+\x27 \x27+document.activeElement.id+\x27 \x27+document.querySelector(\x27h1\x27)?.innerText",
            )),
        );
      saved.push(name);
      fs.writeFileSync(path.join(out, "progress.txt"), name);
    };

    const has = (label, str) => check(label, "document.body.innerText.includes(" + JSON.stringify(str) + ")");
    const btn = (name) =>
      "Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()===" +
      JSON.stringify(name) +
      ")";
    const reset = async () => {
      await js("localStorage.clear()");
      await open();
    };
    const clear = "fixture.events().length === 0";
    const step = (n) => "document.body.innerText.includes('" + n + " of 8')";
    const layout =
      "document.body.scrollWidth<=innerWidth+1 && Array.from(document.querySelectorAll('#main-content button')).every(b=>b.getBoundingClientRect().right<=innerWidth+1)";
    await open();
    for (const theme of ["light", "dark"]) {
      nativeTheme.themeSource = theme;
      await reset();
      const take = (name) => shot(theme + "-" + name);
      await check(theme + " fresh", "document.body.innerText.includes('1 of 3') && " + clear);
      await check(
        theme + " system",
        "matchMedia('(prefers-color-scheme:dark)').matches===" + String(theme === "dark"),
      );
      await take("welcome");
      await click("Try Offline Demo");
      await has(theme + " quick demo", "Yesterday, I sent the updated design to the client.");
      await check(theme + " quick demo offline", clear);
      await click("Detailed setup guide");
      await click("Back");
      await click("Skip setup");
      await take("fresh");
      await check(theme + " skip", clear + " && !fixture.settings().privacy.keepHistory");
      await open();
      await has(theme + " skip persists", "Open guide");
      await click("Try a sample");
      await click("Detailed setup guide");
      await click("Back");
      await act(btn("Get started") + ".focus()");
      await key("Enter", 13);
      await check(theme + " keyboard progression", step(2) + " && document.activeElement.id==='guide-title'");
      await key("Tab", 9);
      await check(theme + " focus order", "document.activeElement.innerText.trim()==='Fix Grammar'");
      await key("Enter", 13);
      await has(theme + " prepared example", "The files are ready for review.");
      await check(
        theme + " offline",
        clear + " && !localStorage.getItem('typeease-setup-v1').includes('files')",
      );
      await take("sample");
      await click("Continue");
      await take("privacy");
      await check(theme + " default off", clear + " && !fixture.settings().privacy.keepHistory");
      await act("document.querySelector('[role=switch]').click()");
      await check(
        theme + " consent",
        "fixture.settings().privacy.keepHistory && document.body.innerText.includes('Keep history for')",
      );
      await click("Resume later");
      await click("Resume guide");
      await check(theme + " keep choice", step(3) + " && fixture.settings().privacy.keepHistory");
      await click("Continue");
      await take("providers");
      await check(theme + " registry", "document.querySelector('select').options.length===12");
      await click("Continue");
      await open();
      await check(theme + " reload", step(5) + " && " + clear);
      await take("connection");
      await act(btn("Set up OpenAI") + ".focus()");
      await key("Enter", 13);
      await check(
        theme + " drawer without requests",
        clear + " && !!document.querySelector('[role=dialog] input[type=password]')",
      );
      await take("drawer");
      for (let i = 0; i < 9; i++) await key("Tab", 9);
      await check(
        theme + " drawer keyboard containment",
        "!!document.activeElement.closest('[role=dialog]')",
      );
      await key("Escape", 27);
      await wait(250);
      await check(theme + " restore", "document.activeElement.innerText.trim()==='Set up OpenAI'");
      await click("Continue");
      await take("exercise");
      await click("Skip exercise");
      await take("shortcuts");
      await click("Continue");
      await take("summary");
      await check(
        theme + " truthful summary",
        "['Skipped','Completed','Incomplete'].every(t=>document.body.innerText.includes(t)) && " + clear,
      );
      await click("Finish");
      await open();
      await click("Reopen guide");
      await check(theme + " finished reopen", "document.body.innerText.includes('1 of 3') && " + clear);
      await js("localStorage.clear()");
      await open("?returning");
      await check(
        theme + " returning",
        "!" + step(1) + " && document.body.innerText.includes('42') && " + clear,
      );
      await take("returning");
    }
    await reset();
    await click("Detailed setup guide");
    await click("Get started");
    await click("Continue");
    await click("Continue");
    await click("Continue");
    await click("Set up OpenAI");
    await act(
      "(()=>{const input=document.querySelector('input[type=password]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'fixture-only-value');input.dispatchEvent(new Event('input',{bubbles:true}))})()",
    );
    await click("Save key");
    await check(
      "save only",
      "fixture.events().join()==='save' && !JSON.stringify(localStorage).includes('fixture-only-value') && !document.querySelector('input[type=password]')",
    );
    await click("Test connection");
    await check(
      "explicit connection",
      "fixture.events().join()==='save,test' && document.body.innerText.includes('The model is checked with your first request')",
    );
    await click("Refresh models");
    await act("document.querySelector('[data-testid=model-list] button').click()");
    await check(
      "choose model",
      "fixture.events().join()==='save,test,models,select' && document.querySelector('[data-testid=selected-model]').innerText==='sample-model'",
    );
    await key("Escape", 27);
    await act("fixture.state({connection:'offline',message:null})");
    await has("offline feedback", "Offline.");
    await act("fixture.state({connection:'connected',verifiedModel:'sample-model'})");
    await has("verified feedback", "This model has already answered a request");
    await click("Continue");
    await click("Continue");
    for (const [width, height] of [
      [1100, 760],
      [1280, 800],
    ]) {
      w.setContentSize(width, height);
      for (const zoom of [0.9, 1, 1.1]) {
        wc.setZoomFactor(zoom);
        await wait(250);
        await check(
          "layout " + width + " " + zoom,
          layout +
            " && " +
            btn("Voice typing") +
            ".getBoundingClientRect().bottom <= document.getElementById('main-content').getBoundingClientRect().top+1",
        );
        await act(btn("Continue") + ".scrollIntoView({block:'center'})");
        await check(
          "footer " + width + " " + zoom,
          btn("Continue") + ".getBoundingClientRect().bottom<=innerHeight",
        );
      }
    }
    await click("Change shortcuts");
    await check(
      "shortcut settings",
      "!!document.querySelector('[aria-label=\"Enable voice typing shortcuts\"]')",
    );
    await click("Apps");
    await has("permission explanation", "Always off, for your safety");
    await check("one WhatsApp entry", "document.body.innerText.split('WhatsApp').length <= 2");
    await cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await reset();
    await check(
      "reduced motion",
      "matchMedia('(prefers-reduced-motion:reduce)').matches && parseFloat(getComputedStyle(" +
        btn("Get Started") +
        ").transitionDuration)<0.001",
    );
    await click("Detailed setup guide");
    await click("Get started");
    await click("Continue");
    await click("Continue");
    await act(
      "(()=>{const s=document.querySelector('select');s.value='custom';s.dispatchEvent(new Event('change',{bubbles:true}))})()",
    );
    await check("custom endpoint choice", "document.body.innerText.includes('server you trust') && " + clear);
    await click("Continue");
    await check("custom choice only", "document.body.innerText.includes('Check the address of your server') && " + clear);
    finish(null);
  })
  .catch((e) => finish(e.message));
