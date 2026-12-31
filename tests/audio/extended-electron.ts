import { bindOverlayPointer } from "../../src/main/voice/overlay-pointer";
import { syntheticInput } from "./tone";
/** Offline only. No device, credentials or system clipboard. --edit uses a disposable Windows control. */
import { promisify } from "node:util";
import { spawn, execFile } from "node:child_process";
import { app, screen, BrowserWindow } from "electron";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS } from "../../src/shared/settings/settings";
import { PttController } from "../../src/main/voice/ptt-controller";
import { VoiceSession } from "../../src/main/voice/voice-session";
import { bindVoiceOverlay } from "../../src/main/voice/overlay-ipc";
import { FileTranscriber } from "../../src/main/voice/transcription";
import type { PttState } from "../../src/shared/voice-ptt";
const trace = process.argv.includes("--trace");
const rounds = Number(process.argv.find(s=>s.startsWith("--rounds="))?.split("=")[1] ?? 0);
const startToggle = process.argv.includes("--toggle");
const translateEdit = process.argv.includes("--translate-edit");
const smartEdit = translateEdit || process.argv.includes("--smart-edit");
const edit = smartEdit || process.argv.includes("--edit");
const realtime = process.argv.includes("--timing");
const profiling = process.argv.includes("--profile");
// Real-time sessions of the same length, one after another: --sessions=8 --seconds=300 --sample. For the memory trend.
const option = (name: string) => Number(process.argv.find(s=>s.startsWith("--"+name+"="))?.split("=")[1] ?? 0);
const sessions = option("sessions"), sessionSeconds = option("seconds") || 300;
const idleProbe=Number(process.argv.find(s=>s.startsWith("--idle="))?.split("=")[1]??0);
const stress = process.argv.includes("--stress");
const settle = process.argv.includes("--settle");
const measured = profiling || stress || settle || process.argv.includes("--sample");
const frameProbe = process.argv.includes("--frames");
const defaultLimit = process.argv.includes("--default-limit");
const limits = process.argv.includes("--limits");
const matrix = limits ? [300,600,900,300,600,900] : idleProbe && !rounds ? [2] : profiling ? [10,30,60,120,180,300,600,900] : stress ? [...Array(100).fill(2),...Array(10).fill(900),...Array(20).fill(2)] : edit ? [180,240,300,900,180,240,300,900] : process.argv.includes("--matrix") ? [10,30,60,119,120,121,180,240,300,600,900,10,30,60,119,120,121,180,240,300,600,900] : [];
const accelerated = process.argv.includes("--accelerated");
if (smartEdit) matrix.fill(10);
if (translateEdit) matrix[3] = matrix[7] = 180;
if (accelerated && matrix.length) throw new Error("Use --accelerated alone. Matrix runs supply their own audio.");
const long = accelerated || process.argv.includes("--long");
const cycles = defaultLimit ? 2 : realtime ? 1 : process.argv.includes("--win32") ? 3 : process.argv.includes("--repeat") ? 20 : 5;
const log = (...args: unknown[]) => console.log(JSON.stringify(args));
app.setPath("userData", mkdtempSync(join(tmpdir(), "typeease-offline-review-")));
console.log("fixture", app.getPath("userData").split("typeease-offline-review-").pop());
app.commandLine.appendSwitch("disable-background-networking");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function check() {
  await app.whenReady();
  const win = new BrowserWindow({
    width: 300,
    height: 72,
    frame: false,
    show: false, focusable:false, alwaysOnTop:true, skipTaskbar:true,resizable:false,
    transparent: true,
    webPreferences: {
      offscreen: false,
      partition: "offline-review",
      backgroundThrottling: false,
      preload: resolve("out/preload/voice.js"),
      sandbox: true,
      contextIsolation: true,
    },
  });
  if(process.argv.includes("--win32")){
    const {x,y}=screen.getPrimaryDisplay().workArea;
    win.setPosition(x+40,y+80);
  }
  // For long runs: keep the test overlay out of the way of whoever uses the PC.
  if (process.argv.includes("--unseen")) win.setOpacity(0);
  const wc = win.webContents;
  let duration = 0, peak = 0;
  const memory = () => {
    const processes=app.getAppMetrics();
    const total=processes.reduce((n,p)=>n+(p.memory.privateBytes??0),0);
    peak=Math.max(peak,total);
    const renderer=processes.find(p=>p.pid===wc.getOSProcessId())!;
    return {total,peak,working:renderer.memory.workingSetSize,renderer:renderer.memory.privateBytes,
      cpu:processes.reduce((n,p)=>n+p.cpu.percentCPUUsage,0),processes:processes.length};
  };
  const sample = async (tag:string) => {
    if(!measured)return;
    const values=memory();
    const heap=await wc.debugger.sendCommand("Runtime.getHeapUsage");
    const dom=await wc.debugger.sendCommand("Memory.getDOMCounters");
    log("sample",duration,tag,elapsed(),values,heap,dom,process.memoryUsage(),process.getActiveResourcesInfo().sort());
  };
  let point={x:0,y:0};
  bindOverlayPointer(win,()=>point);

  wc.session.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  wc.session.setPermissionCheckHandler(() => false);
  wc.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^https?:/.test(d.url) }));
  const url = pathToFileURL(resolve("out/renderer/voice/index.html")).href;

  const prefs = structuredClone(DEFAULT_SETTINGS);
  assert.equal(prefs.voice.minutes, 2);
  Object.assign(prefs.voice, { minutes: defaultLimit ? 2 : 15, autoInsert: edit, enabled: true, handsFreeShortcut: "Control+F9" });
  if(measured || smartEdit)prefs.voice.mode="improve";
  if (translateEdit) Object.assign(prefs.voice,{mode:"original",language:"hi",output:"en"});
  const greeting = translateEdit ? "Hey bro, how are you? What have you been up to lately?" : "Hello, kaise hain aap?";
  const hindi = ["हेलो भाई, क्या हाल चाल है?", "क्या कर रहे हो आजकल?", "कल सुबह दस बजे मीटिंग है।"];
  let scenario = 0, formats = 0, writes = 0;
  let start = performance.now(),
    listening = 0,
    stop = 0,
    tracks = 0,
    calls = 0,
    frames = 0,
    bytes = 0;
  let locked = false,
    held = true;
  const elapsed = () => Math.round(performance.now() - start);
  const rect = { x: 0, y: 0, width: 800, height: 600 };
  const session: VoiceSession = new VoiceSession(
    () => prefs,
    new FileTranscriber(
      () => "fixture",
      async (_url, init) => {
        // Explicit retries keep the recovery UI visible and busy.
        if (long && calls >= 15) {
          assert.equal(host.state.phase, "review");
          assert(host.state.recovery?.busy);
        } else assert.equal(host.state.phase, "transcribing");
        assert(tracks > 0);
        const audio = (init!.body as FormData).get("file") as Blob;
        assert.equal(audio.type, defaultLimit ? "audio/webm" : "audio/wav");
        if (!calls) log("first-request", elapsed());
        const call = ++calls; // Two requests run at once, so the shared counter can move while this one waits.
        if(measured){
          if(calls===1)await sample("transcribing");
          await wait(20);
          log("response",elapsed());
        }
        if (long && [4, 11].includes(call)) return Response.json({ incomplete: true });
        return Response.json({ text: translateEdit ? (duration === 180 ? hindi[calls-1] : hindi.slice(0,2).join(" ")) : smartEdit ? (scenario === 3 ? greeting.slice(0,-1) : greeting) : "Blue seven " + calls });
      },
    ),
    {
      id: "mock",
      supportsVariations: false,
      async *generate(request) {
        if (smartEdit) {
          formats++;
          log("smart-fixture",scenario,elapsed());
          if (translateEdit) {
            assert.equal(request.outputLanguage, "en");
            assert.equal(request.voiceTransform, "original");
            assert.equal(request.text.replace(/\s+/gu," "), hindi.slice(0,duration===180 ? 3 : 2).join(" "));
            yield {type:"done", text:duration === 180 ? greeting + " The meeting is tomorrow at ten in the morning." : greeting};
            return;
          }
          if (!scenario) throw Error("Offline formatter unavailable");
          yield {type:"done",text:scenario === 2 ? "" : greeting};
          return;
        }
        if (!measured) throw Error("Unexpected formatting");
        log("format-start",elapsed());
        await sample("format");
        await wait(20);
        log("format-end",elapsed());
        yield {type:"done",text:request.text};
      },
    },
    async () => false,
  );
  let fixture: ReturnType<typeof spawn> | undefined;
  let done: Promise<string> | undefined;
  const host: PttController = new PttController(
    session,
    {
      voiceGesture: async (_key, id, seal, lock) => {
        if (lock !== undefined) {
          locked = true;
          held = false;
        }
        return seal ? "sealed" : !id ? (held ? "held" : "released") : locked ? "latched" : "held";
      },
      beginVoice: async (_id, _key, insert, _diag, _hf, minutes) => {
        assert.equal(minutes, defaultLimit ? undefined : limits ? duration / 60 : 15);
        assert.equal(insert, edit);
        if (edit) {
          const child = spawn(resolve("tests/editors/NativeProbe/bin/Debug/net10.0-windows/win-x64/TypeEase.Agent.Tests.exe"), ["edit"], {windowsHide:true});
          fixture = child;
          let output = "";
          child.stdout.on("data", chunk => { output += chunk; });
          done = new Promise<string>(resolve => child.once("close", code => resolve(code === 0 ? output : "failed")));
          await new Promise<void>((resolve,reject) => {
            const timer = setTimeout(() => { child.stdin.end(); reject(Error("Edit fixture timeout")); }, 5000);
            child.once("close", () => { clearTimeout(timer); reject(Error("Edit fixture unavailable")); });
            child.stdout.once("data", () => { clearTimeout(timer); resolve(); });
            child.once("error", reject);
          });
          assert.equal(output.trim(), "ready");
        }
        return { ok: true, rect, insertable: edit, reason: "test" };
      },
      cancelVoice: async () => {fixture?.stdin?.end();},
      insertVoice: async (_session, text) => {
        const insertionStart=performance.now();
        assert(edit && fixture && done);
        if (smartEdit) {
          assert.equal(++writes,1);
          assert.equal(text,translateEdit && duration===180 ? greeting + " The meeting is tomorrow at ten in the morning." : greeting);
        } else assert.equal((text.match(/Blue seven/g) ?? []).length, calls);
        fixture.stdin!.end(JSON.stringify(text)+"\n");
        const result = (await done).trim().split(/\r?\n/).pop()!;
        log("edit",result,performance.now()-insertionStart);
        assert(result.startsWith("verified "));
        return {inserted:true,reason:"inserted"};
      },
      copyText: async () => false,
    },
    () => prefs,
    () => true,
    {
      show: () => {
        win.showInactive();if(host.state.phase!=="review")win.setBounds({...win.getBounds(),width:300,height:72});log("show", elapsed());
        return true;
      },
      hide: () => {win.hide();log("hide",elapsed());},
      send: (s: PttState) => {
        log(s.phase, elapsed(), s.message);
        if (s.phase === "listening" && !listening) listening = elapsed();
        if (s.phase === "stopping") stop = elapsed();
        if (s.phase === "review" && !rounds) {win.setFocusable(!process.argv.includes("--unseen"));win.setSize(456, 300);}
        wc.send("voice-ptt:state", s);
      },
    }, undefined, trace ? (step,code) => log("controller",elapsed(),step,code) : undefined,
  );
  const report = host.report.bind(host);
  const markers=new Map<number,number>();
  host.report = async (e) => {
    if(trace) log("event",elapsed(),e.type,e.type==="error"?e.reason:null);
    if (e.type === "tracks-ended") {
      tracks = elapsed();
      log("tracks", tracks);
    }
    if (e.type === "segment") {
      if (!bytes) log("first-file", elapsed());
      if(matrix.length){
        const data=e.file.audio;
        const wav=new DataView(data.buffer,data.byteOffset,data.byteLength);
        const offset=e.file.sequence*960000;
        for(let k=0;k<(data.byteLength-44)/2;k++) {
          const expected=markers.get(offset+k) ?? 0;
          if(wav.getInt16(44+2*k,true)!==expected) throw Error("PCM mismatch at "+(offset+k));
        }
      }
      if(realtime){
        const view=new DataView(e.file.audio.buffer,e.file.audio.byteOffset);
        let hits=0;
        for(let k=44;k<view.byteLength;k+=2) if(view.getInt16(k,true)>8000){
          if(!hits++) log("pulse",bytes/2-22*e.file.sequence+(k-44)/2);
        }
        log("segment",e.file.sequence,(view.byteLength-44)/2,hits);
      }
      if(accelerated){
        const data=e.file.audio;
        for(const index of [0,7200000,14399999]){
          const local:number=index-e.file.sequence*960000;
          if(local>=0 && local<960000) {assert(new DataView(data.buffer,data.byteOffset).getInt16(44+local*2,true)>10000);log("marker",index);}
        }
      }
      bytes += e.file.byteLength;
    }
    if (e.type === "finalized") {
      frames = e.stopFrame;
      log("final", elapsed(), frames, bytes);
    }
    return report(e);
  };
  bindVoiceOverlay(win, url, host, () => false);
  await win.loadURL(url);
  const run = (s: string) => wc.executeJavaScript(s);
  const click = async (name: string) => {
    const pos=await run(`(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.textContent.trim()===${JSON.stringify(name)}||x.getAttribute("aria-label")===${JSON.stringify(name)}));if(!b) return null;b.scrollIntoView({block:"nearest"});const r=b.getBoundingClientRect(); const x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return b.contains(document.elementFromPoint(x,y))?{x,y}:null})()`);
    assert(pos,name);
    if (process.argv.includes("--win32") && host.state.phase==="listening"){
      point={x:win.getContentBounds().x+pos.x,y:win.getContentBounds().y+pos.y};
      const scale=screen.getDisplayMatching(win.getBounds()).scaleFactor;
      log("pointer",name,scale);const args=[win.getNativeWindowHandle().readUInt32LE(),Math.round(pos.x*scale),Math.round(pos.y*scale),process.pid];
      log(name,(await promisify(execFile)("powershell.exe",["-NoProfile","-File","tests/audio/window-click.ps1",...args.map(String)],{timeout:8000,windowsHide:true})).stdout);
    } else {
      for(const type of ["mouseMove","mouseDown","mouseUp"] as const) wc.sendInputEvent({...pos,type,button:"left",clickCount:1});
    }
    await wait(250);
  };
  const shot = async (name: string) => {
    if (process.argv.includes("--unseen")) return;
    wc.invalidate();
    await wait(120);
    writeFileSync(
      resolve("out/" + (trace ? "j2-" : "15I-") + (accelerated ? "accelerated-" : "") + name + ".png"),
      (await win.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG(),
    );
  };
  await wait(400);
  if(measured)wc.debugger.attach();
  const share = process.argv.includes("--shared-tone");
  if (share) {
    assert(rounds > 0 && !matrix.length && !realtime);
    await run("window.sharedTone=true");
  }
  await run(syntheticInput);
  if(trace) {
    wc.on("console-message",(details)=>{
      if(details.message.startsWith("probe:"))log("renderer",elapsed(),details.message);
    });
    await run(`(()=>{
      window.audit=[];
      const stamp = code => {
        const record = "probe:"+code+":"+Math.round(performance.now());
        if(audit.length>=32)audit.shift();
        audit.push(record);
        console.log(record);
      };
      const AC=AudioContext, AW=AudioWorkletNode, get=navigator.mediaDevices.getUserMedia;
      window.AudioContext=class extends AC{
        constructor(opts){
          super(opts);stamp("context");
          this.addEventListener("statechange",()=>stamp("state-"+this.state));
        }
      };
      window.AudioWorkletNode=class extends AW{
        constructor(...args){
          super(...args);stamp("worklet");
          this.addEventListener("processorerror",e=>stamp("processor-error"));
          this.port.addEventListener("message",e=>{if(e.data.type!=="level")stamp(e.data.type==="fault"?JSON.stringify(e.data):e.data.type)});
        }
      };
      navigator.mediaDevices.getUserMedia=async()=>{
        stamp("generated-input-request");const s=await get();stamp("generated-input-granted");
        const [t]=s.getAudioTracks(), halt=t.stop.bind(t);
        t.stop=()=>{
          stamp("halt-lines-"+(new Error().stack.match(/:[0-9]+:[0-9]+/g)||[]).join(","));
          halt();
        };
        for(const kind of ["mute","unmute","ended"])t.addEventListener(kind,()=>stamp(kind));
        return s
      };
    })()`);
  }
  if (frameProbe) await run(`(()=>{
    let last=0;
    window.gaps=[];
    const tick=t=>{
      if(document.visibilityState==="visible" && document.querySelector("time")){
        if(last)gaps.push(t-last);
        last=t;
      }else last=0;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  })()`);
  if(realtime) await run(`(()=>{
    const AC=AudioContext;
    window.AudioContext=class extends AC {constructor(options){super(options);window.capture=this}}
    navigator.mediaDevices.getUserMedia=async()=>{
      const ac=window.source=new AC({sampleRate:16000,sinkId:{type:"none"}});
      const tone=ac.createBufferSource(),dest=ac.createMediaStreamDestination();
      tone.buffer=ac.createBuffer(1,245*16000,16000);
      const data=tone.buffer.getChannelData(0);
      data.fill(.01);
      for(const t of [1,120,238])data.fill(.65,t*16000,t*16000+1600);
      tone.connect(dest);tone.start();await ac.resume();statusData.live++;
      const track=dest.stream.getAudioTracks()[0],end=track.stop.bind(track);
      track.stop=()=>{statusData.clock=[capture.currentTime,source.currentTime];end();tone.stop();ac.close();statusData.live--};
      return dest.stream;
    }
  })()`);
  // The primed event can reach the renderer before the offline clock has
  // suspended at frame 512. Connecting then can consume a block before the
  // fixture's time origin, disconnecting the finite buffer before Stop.
  if(matrix.length || accelerated) await run(`(()=>{
    window.AudioWorkletNode=class extends AudioWorkletNode {
      constructor(c,...args){
        super(c,...args);
        this.port.addEventListener("message",event=>{
          if(event.data.type!=="primed")return;
          event.stopImmediatePropagation();
          c.priming.then(()=>{
            if(c.currentTime!==512/16000)throw Error("Incorrect offline start frame");
            this.port.onmessage?.(event);
          });
        });
      }
    };
  })()`);
  // Render exactly 900 seconds through the bundled worklet without wall-clock scheduling.
  // The input fixture still owns a synthetic MediaStream for track cleanup assertions.
  if(matrix.length) await run(`(()=>{
  window.AudioContext = class extends OfflineAudioContext {
    constructor(){super(1,(window.duration+1)*16000,16000)}
    async suspend(){}
    async resume(){
      this.priming=super.suspend(512/16000);
      window.paused=false;
      // At the limit the worklet finishes without a Stop message to resume rendering.
      if(!window.testLimit && window.duration<900) super.suspend(window.duration+512/16000).then(()=>{
        window.paused=true;
        if(this.disposed) super.resume();
      });
      this.startRendering();
    }
    async close(){
      statusData.closes++;
      this.disposed=true;
      if(window.paused && this.state==="suspended") await super.resume();
    }
    set onstatechange(_fn){}
    createMediaStreamSource(){
      // Hold offline time until the renderer attaches the source. Markers
      // still begin at input frame zero and include the very last frame.
      this.priming.then(()=>super.resume());
      if(${process.argv.includes("--sparse")}) {
        // Generate the same isolated impulses without a 900-second Float32 copy.
        const mix=this.createGain();
        const silence=this.createConstantSource();
        silence.offset.value=0;
        silence.connect(mix);silence.start();
        for(const [index,value] of window.markers) {
          const pulse=this.createBufferSource();
          pulse.buffer=this.createBuffer(1,1,16000);
          pulse.buffer.getChannelData(0)[0]=value/32768;
          pulse.connect(mix);pulse.start((512+index)/16000);
        }
        return mix;
      }
      const o=this.createBufferSource();
      o.buffer=this.createBuffer(1,window.duration*16000,16000);
      const pcm=o.buffer.getChannelData(0);
      for(const [index,value] of window.markers) pcm[index]=value/32768;
      o.start();return o
    }
  };
  window.AudioWorkletNode=class extends AudioWorkletNode {
    constructor(c,...args){
      super(c,...args);
      const post=this.port.postMessage.bind(this.port);
      this.port.postMessage=m=>{post(m);if(m==="stop")OfflineAudioContext.prototype.resume.call(c)};
    }
  };
})()`);
  if (accelerated)
    await run(`(()=>{
    window.AudioContext = class extends OfflineAudioContext {
      constructor() { super(1, 14400512, 16000) }
      async suspend(){}
      async resume(){ this.priming=super.suspend(512/16000); this.startRendering() }
      async close(){ statusData.closes++ }
      set onstatechange(_fn){}
      createMediaStreamSource(){this.priming.then(()=>super.resume());const o=this.createBufferSource();o.buffer=this.createBuffer(1,14400000,16000);const a=o.buffer.getChannelData(0);for(const i of [0,7200000,14399999])a[i]=0.5;o.start();return o}
    }
  })()`);
  const metric = () => {
    const processes = app.getAppMetrics();
    log(
      "metrics",
      elapsed(),
      [process.pid, wc.getOSProcessId()].map((id) => {
        const p = processes.find((x) => x.pid === id)!;
        return [p.memory.workingSetSize, p.cpu.percentCPUUsage];
      }),
    );
  };
  const handles = async () => (await promisify(execFile)("powershell.exe", ["-NoProfile", "-Command",
    "Get-Process -Id " + app.getAppMetrics().map((p) => p.pid).join(",") + " | ForEach-Object { $_.HandleCount }"], { windowsHide: true }))
    .stdout.trim().split(/\s+/).reduce((sum, n) => sum + Number(n), 0);
  const until = async (phase: string, limit: number) => {
    const t = performance.now();
    while (host.state.phase !== phase) {
      if (host.state.phase === "error" || performance.now() - t > limit) throw Error("Expected " + phase);
      await wait(25);
    }
  };
  metric();
  if(idleProbe){
    const idleStart=Date.now();
    await wait(idleProbe*1000);
    log("idle-elapsed",Date.now()-idleStart);
  }
  let failures = 0;
  for (let i = 0; i < (matrix.length || (rounds || sessions || (long ? 1 : cycles))); i++) {
    start = performance.now();
    duration=matrix[i] ?? 0;
    scenario=i%4;
    formats=writes=0;
    if (limits) {
      prefs.voice.minutes = ([5, 10, 15] as const)[i % 3];
      await run("window.testLimit=true");
    }
    peak=0;
    if(measured && duration===900 && (profiling || i===100))await wc.debugger.sendCommand("HeapProfiler.startSampling",{samplingInterval:65536});
    await sample("before");
    const sampler=measured?setInterval(memory,50):undefined;
    listening = stop = tracks = bytes = frames = calls = 0;
    locked = sessions ? true : rounds ? (i%2===0 ? startToggle : !startToggle) : stress ? i%2===1 : matrix.length ? i>=matrix.length/2 : i>0 || accelerated;
    if(matrix.length){
      markers.clear();
      const end=matrix[i]*16000;
      const mark=(k:number)=>markers.set(k,1024+markers.size);
      for(const k of [0,1,1599,1600,end/2,end-32000,end-8000,end-1600,end-1]) mark(k);
      for(let k=960000;k<end;k+=960000){mark(k-1);mark(k);mark(k+1)}
      await run("window.duration="+matrix[i]+";window.markers="+JSON.stringify([...markers]));
    }
    log("begin",i+1,locked?"toggle":"hold");
    held = true;
    win.setFocusable(false);win.setBounds({...win.getBounds(),width:300,height:72});
    await host.begin(i+1,locked);
    if(rounds){
      const mode=locked?"toggle":"hold";
      try{
        await until("listening", 10000);
        await wait(410);
        assert.equal(host.state.phase,"listening");
        const action=i%10;
        if(action===4 || action===5){
          await click("Cancel recording");
          assert.equal(session.isActive,false);
          assert.equal(calls,0);
        } else {
          if(!locked && action===2) {await click("Lock");assert(host.state.locked);}
          if(locked) await click("Stop");
          else {held=false;host.nativeEvent({session:host.state.session,phase:"released",reason:"released"});}
          await until("review",10000);
          assert.equal(calls,1);
          assert(frames>0);
        }
        const live=await run("statusData.live");
        assert.equal(live,0);
        log("trial",i,mode,"ok",listening,stop?tracks-stop:null,calls,live,frames);
      }catch{
        failures++;
        if(trace)log("origin",await run("window.audit"));
        log("trial",i,mode,"failed",listening,stop,tracks,calls,host.state.phase,await run("statusData.live"));
      }
      host.cancel();
      held=false;
      clearInterval(sampler);
      await sample("clean");
      await wait(300);
      continue;
    }
    if (sessions) {
      await until("listening", 15000);
      await wait(sessionSeconds * 500);
      await sample("during");
      await wait(Math.max(0, sessionSeconds * 1000 + listening - elapsed()));
      await click("Stop");
      await until("review", 15000);
      log("session", i + 1, elapsed(), calls, bytes, await handles());
    } else if (defaultLimit) {
      await until("listening", 15000);
      await until("review", 135000);
      assert.match(host.state.message ?? "", /limit reached/i);
      assert.equal(calls, 1);
      log("default-limit", stop - listening, tracks - stop);
    } else if(realtime){
      await until("listening",15000);
      for(let t=0;t<=240;t+=30){
        await wait(Math.max(0,t*1000+listening-elapsed()));
        log("clock",elapsed()-listening,await run("[capture.currentTime,source.currentTime,document.visibilityState]"));
        metric();
      }
      held=false;
      host.nativeEvent({session:host.state.session,phase:"released",reason:"primary-released"});
      await until("review",15000);
      log("elapsed",stop-listening,frames/16,calls);
    } else if(matrix.length){
      await until("listening",15000);
      if(measured)await sample("during");
      if(stress && i>=110){
        host.cancel();
        held=false;
        await wait(300);
        assert.equal(session.isActive,false);
        assert.equal(await run("statusData.live"),0);
        assert.equal(calls,0);
        clearInterval(sampler);
        await sample("cancel-clean");
        continue;
      }
      if(smartEdit && locked) { held=false; await wait(160); }
      if((stress && i<50 && !locked) || (smartEdit && i===2)){
        await click("Lock");
        assert(host.state.locked);
        log("converted",i);
      }
      if(!limits && matrix[i]!==900){
      while(!(await run("window.paused"))){assert(elapsed()<30000);await wait(25);}
      assert.equal(calls,0);
      log("stop-request",elapsed());
      if(smartEdit && locked && scenario%2===0) { held=true; await host.begin(100+i,true); }
      else if(locked) await click("Stop");
      else {held=false;host.nativeEvent({session:host.state.session,phase:"released",reason:"released"});}
      }
      const automatic = edit && matrix[i] !== 900;
      await until(automatic ? "completed" : "review",30000);
      if (limits) assert.match(host.state.message ?? "", /limit reached/i);
      if (automatic) assert.equal(host.state.message,"Inserted");
      if (smartEdit) { assert.equal(formats,1); assert.equal(writes,1); }
      if (edit && !automatic) {
        assert.equal(host.state.phase,"review");
        fixture?.stdin?.end();
        assert.equal((await done)?.trim(), "ready");
      }
      assert.equal(frames,matrix[i]*16000);
      assert.equal(calls,Math.ceil(matrix[i]/60));
    } else if (accelerated) {
      await until("review", 60000);
      assert.equal(frames, 14400000);
      assert.equal(bytes, 28800660);
    } else {
      await until("listening", 15000);
      await wait(600);
      if (!i) {await click("Lock"); assert(host.state.locked);}
      else {held=false;await wait(300);}
      if(i===1){
        await shot("listening");
        await click("Cancel recording");
        await wait(500);
        assert.equal(await run("statusData.live"),0);
        assert.equal(session.isActive,false);
        assert.equal(calls,0);
        continue;
      }
      if (long) {
        for (const s of [
          30, 60, 120, 150, 180, 240, 300, 360, 420, 480, 540, 600, 660, 720, 780, 840, 895, 899,
        ]) {
          await wait(Math.max(0, s * 1000 + listening - elapsed()));
          metric();
          log("clock", await run('document.querySelector("time")?.textContent'));
          if (s === 150 || s === 895) await shot("locked-" + s);
          assert.equal(calls, 0);
        }
      } else {
        log("stop-click", elapsed());
        await click("Stop");
      }
      await until("review", 15000);
    }
    await sample("review");
    clearInterval(sampler);
    metric();
    log("review", frames, bytes, tracks - stop, calls, host.state.recovery, await run("statusData"));
    if (long) {
      await shot("partial");
      assert.equal(calls, 15);
      assert.deepEqual(
        host.state.recovery?.gaps.map((g) => g.sequence),
        [3, 10],
      );
      await click("Retry missing sections");
      await click("Confirm retry");
      assert.equal(calls, 17);
      assert.equal(host.state.recovery?.gaps.length, 0);
      await shot("recovered");
    } else if(!matrix.length && !realtime && !sessions) assert.equal(calls, 1);
    if(!matrix.length && !defaultLimit && !sessions) await shot("ready");
    if(defaultLimit || sessions) host.cancel();
    else if(host.state.phase==="review") await click("Discard recording");
    else await wait(650);
    held=false;
    assert.equal(session.isActive, false);
    assert.equal(await run("statusData.live"), 0);
    await wait(300);
    await sample("clean");
    if(profiling){
      await wait(30000);
      await sample("idle30");
      await wait(30000);
      await sample("idle60");
    }
    if(measured && duration===900 && (profiling || i===100)){
      const {profile}=await wc.debugger.sendCommand("HeapProfiler.stopSampling");
      const sizes:Record<string,number>=Object.create(null);
      const visit=(n:typeof profile.head)=>{const key=n.callFrame.functionName;sizes[key]=(sizes[key]??0)+n.selfSize; n.children.forEach(visit);};
      visit(profile.head);
      log("allocations",Object.entries(sizes).sort((a,b)=>b[1]-a[1]).slice(0,10));
    }
  }
  if(frameProbe)log("frames",await run("gaps"));
  if (share) {
    await run("window.releaseTone()");
    log("contexts", await run("statusData"));
  }
  if(stress || settle){
    await wait(30000);
    await sample("settle30");
    await wait(30000);
    await sample("settle60");
    if(settle){ await wait(240000);await sample("settle300"); }
  }
  if(measured && !settle && !rounds){
    // Observe natural retention without forcing collection.
    await sample("diagnostic-only");
    if (stress) {
      // Only synthetic renderer data enters this in-memory snapshot. Keep aggregate counts.
      const chunks:string[]=[];
      wc.debugger.on("message",(_e,method,data)=>{
        if(method==="HeapProfiler.addHeapSnapshotChunk")chunks.push(data.chunk);
      });
      await wc.debugger.sendCommand("HeapProfiler.takeHeapSnapshot");
      const {nodes,strings,snapshot}=JSON.parse(chunks.join(""));
      chunks.length=0;
      const meta=snapshot.meta;
      const counts:Record<string,number>={};
      for(let i=0;i<nodes.length;i+=meta.node_fields.length){
        const name=strings[nodes[i+1]];
        if(meta.node_types[0][nodes[i]]==="object" && /^(ArrayBuffer|AudioBuffer|AudioWorkletNode|OfflineAudioContext|MediaStream|AudioContext|ExtendedRecorder|Float32Array|Uint8Array)$/.test(name))
          counts[name]=(counts[name]??0)+1;
      }
      log("snapshot",counts);
    }
    wc.debugger.detach();
  }
  if(settle || (measured && rounds))wc.debugger.detach();
  if(!rounds) await wait(3000);
  metric();
  assert.equal(failures,0,"Recording trials failed");
  log("completed");
  win.destroy();
}
void check().then(
  () => app.exit(0),
  (err) => {
    console.error(err);
    app.exit(1);
  },
);
