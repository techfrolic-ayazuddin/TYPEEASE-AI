/** Offline only. No device, credential, editor or system clipboard integration. */
import { app, BrowserWindow, nativeTheme } from "electron";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { Session } from "node:inspector/promises";
import assert from "node:assert/strict";
import { OfflineSession } from "./session";
import { VoiceSettingsSchema } from "../../src/shared/voice";
import { segmentFrames } from "../../src/shared/capture-policy";
import { RecoveryOverlay } from "../../src/main/voice/recovery-overlay";
import { bindVoiceOverlay } from "../../src/main/voice/overlay-ipc";
import { FileTranscriber } from "../../src/main/voice/transcription";
import { assemble } from "../../src/main/voice/segment-results";
app.setPath("userData", mkdtempSync(join(tmpdir(), "typeease-offline-review-")));
app.commandLine.appendSwitch("disable-background-networking");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function check() {
  await app.whenReady();
  const win = new BrowserWindow({
    width: 456,
    height: 300,
    frame: false,
    show: false,
    transparent: true,
    webPreferences: {
      offscreen: true,
      partition: "offline-review",
      backgroundThrottling: false,
      preload: resolve("out/preload/voice.js"),
      sandbox: true,
      contextIsolation: true,
    },
  });
  const wc = win.webContents;
  wc.session.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  wc.session.setPermissionCheckHandler(() => false);
  wc.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^https?:/.test(d.url) }));
  const url = pathToFileURL(resolve("out/renderer/voice/index.html")).href;
  const host = new RecoveryOverlay((state) => wc.send("voice-ptt:state", state));
  bindVoiceOverlay(win, url, host, () => false);
  await win.loadURL(url);
  const run = (s: string) => wc.executeJavaScript(s);
  const click = async (label: string) => {
    const pos=await run(`(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.textContent.trim()||x.getAttribute("aria-label"))===${JSON.stringify(label)});if(!b)return null;b.scrollIntoView({block:"nearest"});const r=b.getBoundingClientRect(), x=Math.round(r.x+r.width/2), y=Math.round(r.y+r.height/2);return b.contains(document.elementFromPoint(x,y))?{x,y}:null})()`);
    assert(pos,label);
    for(const type of ["mouseMove","mouseDown","mouseUp"] as const)wc.sendInputEvent({...pos,type,button:"left",clickCount:1});
    await wait(200);
  };
  const names: string[] = [];
  const shot = async (name: string) => {
    wc.invalidate();
    await wait(120);
    const image = await win.capturePage(undefined, { stayHidden: true, stayAwake: true });
    assert(!image.isEmpty());
    const pixels = image.toBitmap();
    const solid = pixels.filter((_, i) => i % 4 === 0 && pixels[i + 3] > 200);
    assert(solid.length > pixels.length / 8, name);
    assert.equal(
      solid.filter((x) => x > 180).length > solid.length / 2,
      !nativeTheme.shouldUseDarkColors,
      name,
    );
    names.push(name);
    writeFileSync(resolve("docs/future/15F.2-" + name + ".png"), image.toPNG());
  };
  const memory = () =>
    [process.pid, wc.getOSProcessId()].map(
      (pid) => app.getAppMetrics().find((p) => p.pid === pid)?.memory.workingSetSize,
    );
  await wait(300);
  const baseline = memory();
  // Test-only injection in this hidden renderer. No production fixture entry point.
  host.report = async () => true;
  await run(`
    (()=>{
      window.stats={tracks:0,intervals:0,samples:0,offset:0,quiet:false};
      const t=stats;
      const now=performance.now.bind(performance);
      performance.now=()=>now()+t.offset;
      const interval=window.setInterval, clear=window.clearInterval, ids=new Set();
      window.setInterval=(...args)=>{const id=interval(...args);ids.add(id);t.intervals=ids.size;return id};
      window.clearInterval=id=>{ids.delete(id);t.intervals=ids.size;clear(id)};
      navigator.mediaDevices.getUserMedia=async()=>{
        t.tracks++;
        const track={enabled:true,readyState:"live",stop(){this.readyState="ended"; t.tracks--}};
        return {active:true,getTracks:()=>[track],getAudioTracks:()=>[track]};
      };
      window.MediaRecorder=class {
        static isTypeSupported(){return true}
        start(){this.state="recording";this.onstart()}
        stop(){this.state="inactive";this.ondataavailable?.({data:new Blob([new Uint8Array(128)])});this.onstop?.()}
      };
      window.AudioContext=class {
        async close(){}
        createMediaStreamSource(){return {connect(){}}}
        createAnalyser(){return {getFloatTimeDomainData(a){
          t.samples++;a.fill(t.quiet?0:.06+.055*Math.sin(t.samples*1.3))
        }}}
      };
    })()
  `);
  let session = "";
  let reduced = false;
  const send = (phase: string, message = "", handsFree = false, locked = false) =>
    wc.send("voice-ptt:state", {
      ...host.state,
      session,
      phase,
      message,
      handsFree,
      locked,
      reduceMotion: reduced,
      cancelledByUser: phase === "cancelled",
    });
  const size = (width = 300, height = 72, scale = 1) => {
    win.setContentSize(Math.ceil(width * scale), Math.ceil(height * scale));
    wc.setZoomFactor(scale);
  };
  const until = async (condition: string) => {
    for (let i = 0; i < 120; i++) {
      if (await run("Boolean(" + condition + ")")) return;
      await wait(8);
    }
    throw Error(condition + " " + (await run("JSON.stringify([document.body.innerText,stats])")));
  };
  const cpu = () => app.getAppMetrics().find((m) => m.pid === wc.getOSProcessId())?.cpu.percentCPUUsage;
  size();
  const prep: number[] = [],
    listening: number[] = [];
  const cycles = [];
  wc.debugger.attach();
  const inspector = new Session();
  inspector.connect();
  const resources = async () => {
    await wait(120);
    await inspector.post("HeapProfiler.collectGarbage");
    await wc.debugger.sendCommand("HeapProfiler.collectGarbage");
    return [
      await wc.debugger.sendCommand("Memory.getDOMCounters"),
      await wc.debugger.sendCommand("Runtime.getHeapUsage"),
      process.memoryUsage().heapUsed,
    ];
  };
  console.log("before", JSON.stringify(await resources()));
  for (let i = 0; i < 50; i++) {
    session = randomUUID();
    let then = performance.now();
    send("preparing");
    await until('document.querySelector("[data-phase=preparing]") && stats.intervals===1');
    prep.push(performance.now() - then);
    then = performance.now();
    send("listening");
    await until('document.querySelector(".voice-wave")');
    listening.push(performance.now() - then);
    await wait(110);
    send("idle");
    await until('!document.querySelector("main") && !stats.intervals && !stats.tracks');
    if ((i + 1) % 10 === 0) cycles.push([memory(), await resources()]);
  }
  inspector.disconnect();
  wc.debugger.detach();
  const summary = (a: number[]) => a.sort((x, y) => x - y).filter((_, i) => [24, 47, 49].includes(i));
  session = randomUUID();
  send("preparing");
  await until("stats.intervals===1");
  send("listening");
  cpu();
  const samples = await run("stats.samples");
  await wait(3000);
  const active = cpu();
  const ticks = (await run("stats.samples")) - samples;
  send("idle");
  await wait(2000);
  console.log(
    JSON.stringify({
      cycles,
      prep: summary(prep),
      listening: summary(listening),
      ticks,
      active,
      idle: cpu(),
      cleanup: await run("stats"),
      animations: await run("document.getAnimations().length"),
    }),
  );
  assert.equal(await run("document.getAnimations().length"), 0);
  for (const theme of ["light", "dark", "system"] as const) {
    nativeTheme.themeSource = theme;
    reduced = theme === "system";
    size();
    session = randomUUID();
    await run("stats.offset=0;stats.quiet=false");
    send("preparing");
    await wait(400);
    const snap = async (label: string) => {
      await wait(115);
      assert(
        await run('document.querySelector("main").scrollWidth<=document.querySelector("main").clientWidth+1'),
        label,
      );
      await shot(theme + "-" + label);
    };
    await snap("preparing");
    send("listening");
    await wait(950);
    await snap("listening");
    if (reduced) assert.equal(await run("document.getAnimations().length"), 0);
    send("listening", "", true, true);
    await snap("locked");
    assert.equal(await run("stats.tracks"), 1);
    send("idle");
    await until("!stats.tracks");
    session = randomUUID();
    send("preparing", "", true);
    await until("stats.intervals===1");
    send("listening", "", true);
    await wait(950);
    await snap("hands-free");
    await run("stats.quiet=true;stats.offset=6000");
    await until('document.body.innerText.includes("Quiet input")');
    await snap("quiet");
    await run("stats.offset=111000");
    await until('document.body.innerText.includes("s left")');
    await snap("limit");
    for (const [phase, message] of [
      ["stopping", "Stopping…"],
      ["transcribing", "Transcribing…"],
      ["improving", "Formatting…"],
      ["inserting", "Inserting…"],
      ["completed", "Inserted"],
      ["completed", "Copied"],
      ["cancelled", "Cancelled"],
    ]) {
      if (message === "Copied" || phase === "cancelled") {
        send("idle");
        await wait(80);
      }
      send(phase, message);
      await snap(phase === "completed" ? message : phase);
    }
    size(360, 166);
    for (const [label, message] of [
      ["error", "Microphone stream ended. Check the device and try again."],
      ["permission", "Microphone access denied. Check permission for TypeEase before retrying."],
      ["provider", "Transcription failed. Check your connection and try again."],
    ]) {
      send("error", message);
      await snap(label);
    }
    size(456, 300);
    send("review", "Automatic insertion unavailable. Review and copy your transcript.");
    await snap("fallback");
    send("idle");
    await wait(100);
  }
  nativeTheme.themeSource = "dark";
  reduced = false;
  session = randomUUID();
  await run("stats.offset=0;stats.quiet=false");
  send("preparing");
  await until("stats.intervals===1");
  send("listening");
  for (const dpi of [100, 125, 150, 175, 200])
    for (const scale of [90, 100, 110]) {
      size(300, 72, (dpi * scale) / 10000);
      await wait(260);
      assert(
        await run(
          'Array.from(document.querySelectorAll("main,button,.voice-status")).every(x=>x.scrollWidth<=x.clientWidth+1 && x.scrollHeight<=x.clientHeight+1)',
        ),
        "scale " + dpi + " " + scale,
      );
      await shot("scale-" + dpi + "-" + scale);
    }
  send("idle");
  await until("!stats.tracks");
  size();
  const id = randomUUID();
  const capture = new OfflineSession(id, 900, true, () => {});
  const block = new Float32Array(segmentFrames).fill(0.1);
  for (let i = 0; i < 15; i++) capture.feed(id, i * segmentFrames, block);
  const peak = capture.buffered;
  const captured = memory();
  const prefs = VoiceSettingsSchema.parse({ enabled: true, autoInsert: true });
  let copied = false;
  let calls = 0;
  let start = 0;
  let retryMs = 0;
  const adapter = new FileTranscriber(
    () => "fixture",
    async () => {
      calls++;
      if (calls === 8) {
        await wait(250);
        await shot("segments");
      }
      if (calls === 16) retryMs = performance.now() - start;
      return Response.json({
        text: [4, 11].includes(calls)
          ? ""
          : "Sample " + (calls === 16 ? 4 : calls === 17 ? 11 : calls) + " · आज की रिपोर्ट.",
      });
    },
  );
  const retry = host.recover.bind(host);
  host.recover = (a) => {
    start = performance.now();
    return retry(a);
  };
  assert.equal(
    await host.start(id, () => capture.claim(), prefs, adapter, {
      workers: 1,
      copyText: async (t) => (copied = t.includes("Missing audio transcript")),
    }),
    "partial",
  );
  const job = host["current"]!;
  const retained = job.retainedBytes;
  const review = job.read()!;
  const stateBytes = Buffer.byteLength(JSON.stringify({ review, segments: job.segments, view: job.view }));
  const before = performance.now();
  for (let i = 0; i < 100; i++)
    assemble(
      id,
      prefs,
      15,
      review.ordered,
      job.segments.map((s) => s.range),
    );
  const assemblyMs = (performance.now() - before) / 100;
  for (const theme of ["system", "light", "dark"] as const) {
    nativeTheme.themeSource = theme;
    win.setContentSize(theme === "system" ? 320 : 456, 300);
    wc.setZoomFactor(theme === "system" ? 1.15 : 1);
    host.state.theme = nativeTheme.shouldUseDarkColors ? "dark" : "light";
    host.state.reduceMotion = theme === "system";
    wc.send("voice-ptt:state", host.state);
    await wait(900);
    assert(
      await run(
        'document.querySelector(".voice-review").scrollWidth<=document.querySelector(".voice-review").clientWidth+1 && !document.body.innerText.includes("Sample")',
      ),
    );
    await shot(theme + "-partial");
  }
  await click("Reveal transcript");
  await click("Hide transcript");
  await click("Reveal transcript");
  assert(
    await run(
      'document.querySelector(".voice-text").scrollHeight>document.querySelector(".voice-text").clientHeight && document.body.innerText.includes("Sample 1")',
    ),
  );
  await run('document.querySelector(".voice-text").scrollTop=48');
  await wait(250);
  await shot("review");
  await run('window.dispatchEvent(new Event("blur"))');
  await wait(100);
  assert(await run('!document.body.innerText.includes("Sample")'));
  await click("Copy with gaps");
  assert(copied && calls === 15);
  await click("Retry failed segments");
  assert.equal(calls, 15);
  await run('document.querySelector(".voice-review").scrollTop=1000');
  await wait(300);
  await shot("billing");
  const partial = memory();
  await click("Confirm retry");
  assert.equal(job.read()?.status, "complete");
  assert.equal(Number(calls), 17);
  assert.equal(job.retainedBytes, 0);
  await click("Discard dictation");
  assert(!job.pending && !host.reveal());
  host.close();
  // Verify control hit testing and the command sent. Never touch the OS clipboard.
  const commands: string[] = [];
  host.state.session = randomUUID();
  host.copy = async original => { commands.push(original ? "original" : "result"); return true; };
  host.cancel = () => { commands.push("close"); };
  host.recover = async action => {
    commands.push(action.action === "retry" ? "section-" + action.sequence : action.action);
    return true;
  };
  const reviewState = {...host.state, phase:"review", processed:"Improved text", recovery:undefined};
  wc.send("voice-ptt:state",reviewState);
  await wait(250);
  await click("Copy original");
  await click("Copy result");
  await click("Close Voice Typing");
  const recovery = {revision:2,available:true,busy:false,format:false,waitSeconds:0,
    gaps:[{sequence:3,range:"03:00 - 04:00",eligible:true,unknown:false}]};
  wc.send("voice-ptt:state",{...reviewState,recovery});
  await wait(250);
  await run('(()=>{const s=document.querySelector("select");s.value="3";s.dispatchEvent(new Event("change",{bubbles:true}))})()');
  await wait(150);
  await click("Retry section");
  wc.send("voice-ptt:state",{...reviewState,recovery:{...recovery,busy:true}});
  await wait(250);
  await click("Cancel retry");
  assert.deepEqual(commands,["original","result","close","section-3","abort"]);
  console.log("pointer IPC", commands);
  console.log(
    JSON.stringify({
      baseline,
      captured,
      partial,
      end: memory(),
      peak,
      retained,
      stateBytes,
      assemblyMs,
      retryMs,
      calls,
    }),
  );
  const group = (title: string, items: string[]) =>
    "<h2>" +
    title +
    "</h2><section>" +
    items
      .map(
        (n) => '<figure><img alt="' + n + '" src="' + n + '.png"><figcaption>' + n + "</figcaption></figure>",
      )
      .join("") +
    "</section>";
  writeFileSync(
    resolve("docs/future/15F.2-GALLERY.html"),
    `<!doctype html><meta charset=utf-8><title>TypeEase · Voice review</title><style>body{font:16px system-ui;background:#e4e5ee;color:#222039;padding:2vw}section{display:flex;flex-wrap:wrap;gap:18px}figure{margin:0;padding:12px}img{max-width:100%}figcaption{font-size:13px}</style><h1>TypeEase AI · Voice overlay</h1><p>Offline Electron captures with synthetic media. System uses reduced motion. Physical monitors, microphone, shortcuts and editor focus remain unverified.</p>` +
      group("Previous review · Stage 15E", ["15E-dark", "15E-review", "15E-billing"]) +
      ["light", "dark", "system", "scale", "recovery"]
        .map((k) =>
          group(
            k === "scale" ? "Simulated display % and interface %" : k,
            names
              .filter((n) => (k === "recovery" ? !n.includes("-") : n.startsWith(k + "-")))
              .map((n) => "15F.2-" + n),
          ),
        )
        .join(""),
  );
  console.log(names.length + " screenshots");
  win.destroy();
}
setTimeout(() => app.exit(2), 150000);
check().then(
  () => app.exit(0),
  (err) => {
    console.error(err);
    app.exit(1);
  },
);
