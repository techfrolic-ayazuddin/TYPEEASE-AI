/** Chromium decoder and sample oracle for in-memory recordings. */
import { validateSegments } from "../../src/shared/audio-segments";
import { rate } from "../../src/shared/capture-policy";
import type { Segment } from "../../src/renderer/main/voice/pcm-capture";

async function check(seconds: number, tail = 0) {
  const stopFrame = rate * seconds + tail;
  const session = crypto.randomUUID();
  const ctx = new OfflineAudioContext(1, stopFrame, rate);
  await ctx.audioWorklet.addModule("./worklet.js");
  const node = new AudioWorkletNode(ctx, "fixture", { processorOptions: { session, seconds, stopFrame } });
  const signal = ctx.createBuffer(1, 10007, rate);
  const samples = signal.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = (((i * 7919) % 30001) - 15000) / 32768;
  const input = ctx.createBufferSource();
  input.buffer = signal;
  input.loop = true;
  input.connect(node).connect(ctx.destination);
  const files: Segment[] = [];
  const completed = new Promise<{ peak: number; reason: string }>((resolve, reject) => {
    node.onprocessorerror = () => reject(new Error("Processor failure"));
    node.port.onmessage = ({ data }) => (data.reason ? resolve(data) : files.push(data));
  });
  input.start();
  const t = performance.now();
  const [result] = await Promise.all([completed, ctx.startRendering()]);
  const renderMs = Math.round(performance.now() - t);
  node.port.close();
  const verified = validateSegments(session, seconds, stopFrame, files);
  let cursor = 0,
    bytes = 0;
  for (const file of verified) {
    bytes += file.byteLength;
    const raw = new DataView(file.audio.buffer);
    for (let i = 0; i < file.endFrame - file.startFrame; i++) {
      if (raw.getInt16(44 + i * 2, true) !== ((((cursor + i) % 10007) * 7919) % 30001) - 15000)
        throw new Error("Wrong PCM sample");
    }
    const audio = await ctx.decodeAudioData(file.audio.buffer as ArrayBuffer);
    if (
      audio.numberOfChannels !== 1 ||
      audio.sampleRate !== rate ||
      audio.length !== file.endFrame - file.startFrame
    )
      throw new Error("Invalid decode");
    const pcm = audio.getChannelData(0);
    for (let i = 0; i < pcm.length; i++, cursor++) {
      const index = cursor % samples.length;
      const code = ((index * 7919) % 30001) - 15000;
      if (Math.round(pcm[i] * (code > 0 ? 32767 : 32768)) !== code)
        throw new Error("Decoded sample mismatch at frame " + cursor);
    }
    pcm.fill(0);
  }
  if (cursor !== stopFrame || result.reason !== (tail ? "stop" : "duration")) throw new Error("Incomplete");
  return { seconds, tail, bytes, files: files.length, cursor, renderMs, ...result };
}
async function run() {
  for (const s of [30, 60, 120, 300, 600, 900]) console.info("verified", JSON.stringify(await check(s)));
  console.info("verified", JSON.stringify(await check(120, -157)));
  document.title = "passed";
}
void run().catch((e) => {
  console.error(String(e));
  document.title = "failed";
});
