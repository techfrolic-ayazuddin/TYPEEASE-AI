/// <reference types="vite/client" />
import { afterEach, expect, it, vi } from "vitest";
import { ExtendedRecorder } from "../src/renderer/voice/extended-recorder";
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
  vi.stubGlobal(
    "AudioContext",
    class {
      suspend = async () => {};
      resume = async () => {};
      audioWorklet = { addModule: async () => {} };
      close = close;
      createMediaStreamSource() {
        return { disconnect: sourceDisconnect, connect: (n: unknown) => n };
      }
    },
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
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
  return { recorder, track, stream, getUserMedia, report, port, close, disconnect, sourceDisconnect, fail: () => failure?.() };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each(["muted", "ended", "recording", "drain"] as const)(
  "stops the track and tears down once on %s",
  async (reason) => {
    const { recorder, track, report, port, close, disconnect, sourceDisconnect, fail } = prepare();
    await recorder.start();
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
