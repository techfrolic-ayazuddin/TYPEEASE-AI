import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

/** Blocks of steady input required before Listening is announced (64 ms). */
const settled = 8;

async function capture() {
  const messages: { type: string; file?: { audio: Uint8Array }; frames?: number }[] = [];
  class Processor {
    port = {
      onmessage: vi.fn<(event: { data: string }) => void>() as (event: { data: string }) => void,
      postMessage: (message: (typeof messages)[number]) => messages.push(message),
    };
  }
  type Worklet = Processor & { process(inputs: Float32Array[][]): boolean };
  let Constructor!: new (options: { processorOptions: { session: string; seconds: number } }) => Worklet;
  vi.resetModules();
  vi.stubGlobal("sampleRate", 16000);
  vi.stubGlobal("AudioWorkletProcessor", Processor);
  vi.stubGlobal("registerProcessor", (_: string, processor: typeof Constructor) => {
    Constructor = processor;
  });
  await import("../../src/renderer/voice/pcm-worklet");
  const worklet = new Constructor({
    processorOptions: { session: "12345678-1234-4234-8234-123456789abc", seconds: 30 },
  });
  const block = (tick: number, sample = tick) => {
    vi.stubGlobal("currentFrame", 512 + 128 * tick);
    return worklet.process([[new Float32Array(128).fill(sample / 32768)]]);
  };
  return {
    messages,
    block,
    port: worklet.port,
    stop: () => worklet.port.onmessage({ data: "stop" }),
    idle: (tick: number) => {
      vi.stubGlobal("currentFrame", tick * 128);
      return worklet.process([]);
    },
    disconnect: () => worklet.process([]),
  };
}

it("starts at a fresh frame origin on a reused clock and detaches after cancel", async () => {
  const { block, port, messages } = await capture();
  for (let i = 0; i < settled + 1; i++) block(i + 150000, 5);
  expect(messages.some((m) => m.type === "ready")).toBe(true);
  port.onmessage({ data: "cancel" });
  expect(port.onmessage).toBeNull();
  expect(messages.at(-1)).toEqual({ type: "cancelled" });
  expect(block(150010)).toBe(false);
  expect(messages.some((m) => m.type === "file")).toBe(false);
});

it("preserves every block when the worklet clock repeats once and catches up", async () => {
  const { messages, block, stop } = await capture();
  for (let n = 0; n < 28; n++) block(n === 1 || n === 23 ? n - 1 : n, n);
  stop();
  expect(messages.at(-1)).toEqual({ type: "final", frames: 28 * 128 });
  const bytes = messages.find((m) => m.type === "file")!.file!.audio;
  const pcm = new Int16Array(bytes.buffer, 44);
  expect(pcm.every((v, i) => v === Math.floor(i / 128))).toBe(true);
});

/** Same worklet after Listening was announced. Tick 0 is the next block. */
async function listening() {
  const all = await capture();
  for (let tick = 0; tick < settled; tick++) all.block(tick);
  expect(all.messages.filter((m) => m.type === "ready")).toHaveLength(1);
  return { ...all, block: (tick: number, sample = tick) => all.block(settled + tick, sample) };
}

it.each([0, 1, 3])("rejects an unresolved or skipped clock at tick %i", async (tick) => {
  const { messages, block } = await listening();
  block(0);
  block(0, 1);
  expect(() => block(tick)).toThrow();
  expect(messages.some((m) => m.type === "file")).toBe(false);
});

it("still rejects a forward gap, invalid samples and lost input", async () => {
  for (const fault of ["gap", "invalid", "disconnect"]) {
    const { block, disconnect, messages } = await listening();
    block(0);
    expect(() => (fault === "gap" ? block(2) : fault === "invalid" ? block(0, NaN) : disconnect())).toThrow();
    expect(messages.at(-1)).toEqual({
      type: "fault",
      step: fault === "disconnect" ? "input" : fault === "invalid" ? "pcm" : "gap",
      size: fault === "disconnect" ? 0 : 128,
      frames: (settled + 1) * 128,
      delta: fault === "gap" ? 128 : -128,
      pending: false,
      locations: expect.arrayContaining([expect.stringMatching(/^:\d+:\d+$/)]),
    });
    expect(block(1)).toBe(false);
  }
});

it.each([27, 3750])("never flushes unverified audio on Stop or duration at %i blocks", async (length) => {
  const { messages, block, stop } = await capture();
  for (let n = 0; n < length - 1; n++) block(n);
  block(length - 2, length - 1);
  stop();
  expect(messages.filter((m) => m.type !== "ready" && m.type !== "level")).toEqual([
    { type: "discontinuity" },
  ]);
});

it("waits for two stable clock steps before attaching input after a startup jump", async () => {
  const { idle, messages, block, stop } = await capture();
  for (const tick of [0, 2, 3]) idle(tick);
  expect(messages).toEqual([]);
  idle(4);
  idle(5);
  expect(messages).toEqual([{ type: "primed" }]);
  for (let tick = 2; tick < 30; tick++) block(tick);
  stop();
  expect(messages.filter((m) => m.type === "ready")).toHaveLength(1);
  expect(messages.at(-1)).toEqual({ type: "final", frames: 28 * 128 });
  const bytes = messages.find((m) => m.type === "file")!.file!.audio;
  expect(new Int16Array(bytes.buffer, 44).every((v, i) => v === Math.floor(i / 128) + 2)).toBe(true);
});

// J2: every traced real-time interruption came 8 to 18 ms after Listening, when attaching the source moved the clock.
it.each([1, 2, 5, 7])("does not announce Listening until input is steady after a jump at block %i", async (at) => {
  const { idle, messages, block, stop } = await capture();
  for (let tick = 0; tick < 3; tick++) idle(tick);
  for (let n = 0; n < at; n++) block(n);
  // The recorded failure: the second 128-frame input arrived at offset 256.
  for (let n = 0; n < settled - 1; n++) block(at + 1 + n);
  expect(messages.map((m) => m.type)).toEqual(["primed"]);
  for (let n = settled - 1; n < 40; n++) block(at + 1 + n);
  stop();
  expect(messages.filter((m) => m.type === "ready")).toEqual([{ type: "ready", restarts: 1 }]);
  expect(messages.at(-1)).toEqual({ type: "final", frames: 40 * 128 });
  const bytes = messages.find((m) => m.type === "file")!.file!.audio;
  expect(new Int16Array(bytes.buffer, 44).every((v, i) => v === Math.floor(i / 128) + at + 1)).toBe(true);
});

it("ends the recording when the same jump happens after Listening", async () => {
  const { messages, block } = await listening();
  expect(() => block(1)).toThrow();
  expect(messages.at(-1)).toMatchObject({ type: "fault", step: "gap", delta: 128 });
  expect(messages.some((m) => m.type === "file" || m.type === "final")).toBe(false);
});

it("fails instead of waiting for ever when the clock never settles", async () => {
  const { messages, block } = await capture();
  expect(() => {
    for (let n = 0; n < 1000; n++) block(n * 2);
  }).toThrow();
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({ type: "fault", step: "settle", frames: 0 });
});

it.each([1, 7])("sends nothing when stopped after %i blocks, before Listening", async (blocks) => {
  const { messages, block, stop } = await capture();
  for (let n = 0; n < blocks; n++) block(n);
  stop();
  expect(messages.map((m) => m.type)).toEqual(["end", "empty"]);
  expect(block(blocks)).toBe(false);
});
