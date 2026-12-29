/// <reference types="vite/client" />
import { afterEach, expect, it, vi } from "vitest";
import { ExtendedRecorder } from "../src/renderer/voice/extended-recorder";
import { disposeIdleContext, takeIdleContext } from "../src/renderer/voice/idle-context";
import type { PttState } from "../src/shared/voice-ptt";

function prepare() {
  vi.useFakeTimers();
  const track = {
    enabled: true,
    readyState: "live",
    stop: vi.fn(),
    onended: null as null | (() => void),
    onmute: null as null | (() => void),
  };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const getUserMedia = vi.fn(async () => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  const close = vi.fn(async () => {});
  const disconnect = vi.fn();
  const sourceDisconnect = vi.fn();
  const port = {
    postMessage: vi.fn(),
    close: vi.fn(),
    onmessage: null as null | ((e: { data: unknown }) => void),
  };
  let failure: (() => void) | null = null;
  const addModule = vi.fn(async () => {});
  const construct = vi.fn();
  const contexts: { state: string; onstatechange?: () => void }[] = [];
  vi.stubGlobal(
    "AudioContext",
    class {
      state = "running";
      constructor() { contexts.push(this); }
      suspend = async () => { this.state = "suspended"; };
      resume = async () => { this.state = "running"; };
      audioWorklet = { addModule };
      close = close;
      createMediaStreamSource() {
        return { disconnect: sourceDisconnect, connect: (n: unknown) => n };
      }
    },
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
      constructor() { construct(); }
      port = port;
      disconnect = disconnect;
      connect() {}
      set onprocessorerror(value: (() => void) | null) {
        failure = value;
      }
    },
  );
  const report = vi.fn(async (_event: unknown) => true);
  const recorder = new ExtendedRecorder({ minutes: 15, session: "session" } as PttState, report, () => {});
  return { recorder, track, stream, getUserMedia, report, port, close, disconnect, sourceDisconnect, fail: () => failure?.(), contexts, addModule, construct };
}
afterEach(() => {
  disposeIdleContext();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each(["module", "node", "interrupt"] as const)("discards the context on %s failure", async (step) => {
  const t = prepare();
  if (step === "module") t.addModule.mockRejectedValueOnce(Error());
  if (step === "node") t.construct.mockImplementationOnce(() => { throw Error(); });
  await t.recorder.start();
  if (step === "interrupt") {
    t.contexts[0].state = "interrupted";
    t.contexts[0].onstatechange!();
  }
  expect(t.close).toHaveBeenCalledTimes(1);
  expect(t.track.stop).toHaveBeenCalledTimes(step === "module" ? 0 : 1);
  expect(t.report).toHaveBeenLastCalledWith(expect.objectContaining({ type: "error" }));
  expect(takeIdleContext()).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["final", "cancel", "timeout", "restart"] as const)("isolates the next processor after %s", async (mode) => {
  const t = prepare();
  await t.recorder.start();
  const old = t.port.onmessage!;
  old({ data: { type: "primed" } });
  old({ data: { type: "ready" } });
  if (mode === "final") {
    t.recorder.stop();
    old({ data: { type: "final", frames: 5120 } });
  } else {
    t.recorder.cancel();
    const late = new Uint8Array([42]);
    t.port.onmessage!({ data: { type: "file", file: { audio: late } } });
    expect(late[0]).toBe(0);
    if (mode === "cancel") t.port.onmessage!({ data: { type: "cancelled" } });
  }
  await vi.advanceTimersByTimeAsync(mode === "timeout" ? 501 : 0);
  expect(t.track.stop).toHaveBeenCalledTimes(1);
  expect(t.disconnect).toHaveBeenCalledTimes(1);
  const next = new ExtendedRecorder({ minutes: 15, session: "next" } as PttState, t.report, () => {});
  await next.start();
  const reuse = mode === "final" || mode === "cancel";
  expect(t.addModule).toHaveBeenCalledTimes(reuse ? 1 : 2);
  expect(t.getUserMedia).toHaveBeenCalledTimes(2);
  expect(t.construct).toHaveBeenCalledTimes(2);
  expect(t.port.close).toHaveBeenCalledTimes(1);
  expect(t.close).toHaveBeenCalledTimes(reuse ? 0 : 1);
  old({ data: { type: "ready" } });
  expect(t.report).toHaveBeenLastCalledWith({ session: "next", type: "stream-ready" });
  next.cancel();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["muted", "ended", "recording", "drain"] as const)(
  "stops the track and tears down once on %s",
  async (reason) => {
    const { recorder, track, report, port, close, disconnect, sourceDisconnect, fail } = prepare();
    await recorder.start();
    port.onmessage!({ data: { type: "primed" } });
    port.onmessage!({ data: { type: "ready" } });
    await vi.advanceTimersByTimeAsync(130000);
    if (reason === "muted") track.onmute!();
    if (reason === "ended") track.onended!();
    if (reason === "recording") fail();
    if (reason === "drain") {
      recorder.stop();
      recorder.stop();
      await vi.advanceTimersByTimeAsync(2001);
    }
    recorder.cancel();
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(track.onmute).toBeNull();
    expect(track.onended).toBeNull();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(sourceDisconnect).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(port.close).toHaveBeenCalledTimes(1);
    expect(port.onmessage).toBeNull();
    expect(report).toHaveBeenLastCalledWith({
      session: "session",
      type: "error",
      reason: reason === "drain" ? "recording" : reason,
      ...(reason === "drain" && { fault: "drain" }),
      ...(reason === "recording" && { fault: "processor" }),
    });
    expect(vi.getTimerCount()).toBe(0);
  },
);

it("stops a delayed permission result without arming a cancelled recorder", async () => {
  const { recorder, stream, getUserMedia, track, report, close } = prepare();
  let grant!: () => void;
  getUserMedia.mockImplementation(
    () =>
      new Promise((resolve) => {
        grant = () => resolve(stream);
      }),
  );
  const pending = recorder.start();
  await vi.advanceTimersByTimeAsync(1);
  recorder.cancel();
  grant();
  await pending;
  expect(close).toHaveBeenCalledTimes(1);
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(report).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("cannot attach input or report Listening on delayed clock messages after cancellation", async () => {
  const { recorder, track, port, report, sourceDisconnect } = prepare();
  await recorder.start();
  const deliver = port.onmessage!;
  deliver({ data: { type: "ready" } });
  recorder.cancel();
  deliver({ data: { type: "primed" } });
  deliver({ data: { type: "ready" } });
  expect(report.mock.calls.map(([event]) => (event as { type: string }).type)).toEqual([
    "stream-ready", "tracks-ended",
  ]);
  expect(sourceDisconnect).not.toHaveBeenCalled();
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("ends the session once when both fault and processorerror arrive", async () => {
  const { recorder, track, port, report, fail } = prepare();
  await recorder.start();
  port.onmessage!({ data: { type: "primed" } });
  port.onmessage!({ data: { type: "ready" } });
  port.onmessage!({ data: { type: "fault", step: "gap" } });
  fail();
  expect(report.mock.calls.map(([event]) => (event as { type: string }).type)).toEqual([
    "stream-ready", "listening", "tracks-ended", "error",
  ]);
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it.each([
  [{ type: "fault", step: "gap", size: 128, delta: 128, locations: [":1:2"] }, "gap"],
  [{ type: "fault", step: "settle" }, "settle"],
  [{ type: "fault", step: "C:/private/path" }, "processor"],
  [{ type: "discontinuity" }, "unconfirmed-clock"],
])("reports only the phase of a fault: %j", async (message, fault) => {
  const { recorder, port, report, track } = prepare();
  await recorder.start();
  port.onmessage!({ data: { type: "primed" } });
  port.onmessage!({ data: { type: "ready", restarts: 2 } });
  expect(report).toHaveBeenCalledWith({ type: "listening", session: "session", restarts: 2 });
  port.onmessage!({ data: message });
  expect(report).toHaveBeenLastCalledWith({ type: "error", session: "session", reason: "recording", fault });
  // An interrupted session never hands over audio and never keeps the microphone.
  recorder.stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(report.mock.calls.map(([event]) => (event as { type: string }).type)).toEqual([
    "stream-ready", "listening", "tracks-ended", "error",
  ]);
  expect(track.stop).toHaveBeenCalledTimes(1);
});

it("discards finished segments when a later fault arrives while they are being handed over", async () => {
  const { recorder, port, report } = prepare();
  await recorder.start();
  port.onmessage!({ data: { type: "primed" } });
  port.onmessage!({ data: { type: "ready", restarts: 0 } });
  recorder.stop();
  const audio = new Uint8Array(100).fill(7);
  port.onmessage!({ data: { type: "end", limit: false } });
  port.onmessage!({ data: { type: "file", file: { audio } } });
  port.onmessage!({ data: { type: "fault", step: "transfer" } });
  expect(audio.every((byte) => byte === 0)).toBe(true);
  expect(report.mock.calls.some(([event]) => ["segment", "finalized"].includes((event as { type: string }).type))).toBe(false);
});
