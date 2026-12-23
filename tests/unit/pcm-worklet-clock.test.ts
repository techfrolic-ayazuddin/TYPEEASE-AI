import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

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
    stop: () => worklet.port.onmessage({ data: "stop" }),
    disconnect: () => worklet.process([]),
  };
}

it("preserves every block when the worklet clock repeats once and catches up", async () => {
  const { messages, block, stop } = await capture();
  for (let n = 0; n < 28; n++) block(n === 1 || n === 23 ? n - 1 : n, n);
  stop();
  expect(messages.at(-1)).toEqual({ type: "final", frames: 28 * 128 });
  const bytes = messages.find((m) => m.type === "file")!.file!.audio;
  const pcm = new Int16Array(bytes.buffer, 44);
  expect(pcm.every((v, i) => v === Math.floor(i / 128))).toBe(true);
});

it.each([0, 1, 3])("rejects an unresolved or skipped clock at tick %i", async (tick) => {
  const { messages, block } = await capture();
  block(0);
  block(0, 1);
  expect(() => block(tick)).toThrow();
  expect(messages.some((m) => m.type === "file")).toBe(false);
});

it("still rejects a forward gap, invalid samples and lost input", async () => {
  for (const fault of ["gap", "invalid", "disconnect"]) {
    const { block, disconnect } = await capture();
    block(0);
    expect(() => (fault === "gap" ? block(2) : fault === "invalid" ? block(0, NaN) : disconnect())).toThrow();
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
