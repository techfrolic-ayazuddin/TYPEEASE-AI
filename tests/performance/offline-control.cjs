// Isolate Chromium's offline renderer buffers from TypeEase, IPC and providers.
const { app, BrowserWindow } = require("electron");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
app.setPath("userData", mkdtempSync(join(tmpdir(), "typeease-audio-control-")));
async function main() {
  await app.whenReady();
  console.log(app.getPath("userData"));
  const view = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, backgroundThrottling: false },
  });
  const html = join(app.getPath("userData"), "blank.html");
  require("node:fs").writeFileSync(html, "<!doctype html><title>Offline control</title>");
  await view.loadFile(html);
  const wc = view.webContents;
  wc.debugger.attach();
  async function sample(phase) {
    const renderer = app.getAppMetrics().find((m) => m.pid === wc.getOSProcessId());
    console.log(
      JSON.stringify([phase, renderer.memory, await wc.debugger.sendCommand("Runtime.getHeapUsage")]),
    );
  }
  await sample("start");
  if (process.argv.includes("--clock")) {
    for (let i=1;i<=12;i++) {
      const result = await wc.executeJavaScript(`(async()=>{
        const n=14400000, ctx=new OfflineAudioContext(1,n,16000);
        const src=ctx.createBufferSource();
        src.buffer=ctx.createBuffer(1,n,16000);
        const pcm=src.buffer.getChannelData(0);
        for(let i=0;i<n;i++)pcm[i]=(i+1)/16777216;
        const url=URL.createObjectURL(new Blob(["registerProcessor('clock',class extends AudioWorkletProcessor{count=0; last=false; process(inputs,outputs){const a=inputs[0][0];outputs[0][0].set(a);if(this.last||currentFrame!==this.count)this.port.postMessage([this.count,currentFrame,Math.round(currentTime*16000),a[0]*16777216-1]);this.last=currentFrame!==this.count;this.count+=a.length;return true}})"],{type:"text/javascript"}));
        await ctx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        const node=new AudioWorkletNode(ctx,"clock"), diffs=[];
        node.port.onmessage=e=>diffs.push(e.data);
        src.connect(node).connect(ctx.destination);src.start();
        const data=(await ctx.startRendering()).getChannelData(0);
        let mismatch=0;
        for(let i=0;i<n;i++)if(data[i]*16777216!==i+1)mismatch++;
        await new Promise(resolve=>setTimeout(resolve,100));
        node.port.close();src.disconnect();node.disconnect();
        return [mismatch,diffs.length,diffs.slice(0,12)];
      })()`);
      console.log(JSON.stringify([i,...result]));
      if(result[0])throw Error("PCM mismatch");
    }
    view.destroy();
    return;
  }
  for (let i = 1; i <= 10; i++) {
    await wc.executeJavaScript(`(async()=>{
 const context = new OfflineAudioContext(1,901*16000,16000);
 const source=context.createBufferSource();
 source.buffer=context.createBuffer(1,900*16000,16000);
 source.buffer.getChannelData(0).fill(0.01);
 if(${process.argv.includes("--worklet")}){
 const url=URL.createObjectURL(new Blob(["registerProcessor('sink',class extends AudioWorkletProcessor{process(){return true}})"],{type:'text/javascript'}));
 await context.audioWorklet.addModule(url);
 URL.revokeObjectURL(url);
 const node = new AudioWorkletNode(context,"sink");
 source.connect(node).connect(context.destination);
 }else source.connect(context.destination);
 source.start();
 await context.startRendering();
 source.disconnect();
})()`);
    await wait(500);
    await sample(i);
  }
  await wait(30000);
  await sample("idle30");
  await wait(30000);
  await sample("idle60");
  if (process.argv.includes("--settle")) {
    await wait(240000);
    await sample("idle300");
  }
  wc.debugger.detach();
  view.destroy();
}
main().then(
  () => app.quit(),
  (e) => {
    console.error(e);
    app.exit(1);
  },
);
