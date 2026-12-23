/** Offline only. No device, credential, editor or system clipboard integration. */
import { app, BrowserWindow, nativeTheme } from "electron";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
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
    assert(
      await run(
        `(()=>{const b=[...document.querySelectorAll("button")].find(x=>x.textContent.trim()===${JSON.stringify(label)});if(!b)return false;b.scrollIntoView({block:"nearest"});b.click();return true})()`,
      ),
      label,
    );
    await wait(200);
  };
  const shot = async (name: string) => {
    wc.invalidate();
    await wait(120);
    const image = await win.capturePage(undefined, { stayHidden: true, stayAwake: true });
    assert(!image.isEmpty());
    const pixels = image.toBitmap();
    const solid = pixels.filter((_, i) => i % 4 === 0 && pixels[i + 3] > 200);
    assert(solid.length > pixels.length / 8, name);
    assert.equal(solid.filter((x) => x > 180).length > solid.length / 2, name === "light", name);
    writeFileSync(resolve("docs/future/15E-" + name + ".png"), image.toPNG());
  };
  const memory = () =>
    [process.pid, wc.getOSProcessId()].map(
      (pid) => app.getAppMetrics().find((p) => p.pid === pid)?.memory.workingSetSize,
    );
  await wait(300);
  const baseline = memory();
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
    if (theme !== "system") await shot(theme);
  }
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
  win.destroy();
}
setTimeout(() => app.exit(2), 30000);
check().then(
  () => app.exit(0),
  (err) => {
    console.error(err);
    app.exit(1);
  },
);
