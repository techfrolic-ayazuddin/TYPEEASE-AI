import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VoiceRecorder, microphoneError } from "../../src/renderer/main/voice/recorder";
import { MAX_VOICE_BYTES } from "../../src/shared/voice";

const recorders: FakeRecorder[] = [];
class FakeRecorder {
  static isTypeSupported = () => true;
  state = "inactive";
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  constructor() {
    recorders.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([new Uint8Array(128)]) });
    this.onstop?.();
  }
}
function fixture(sound = true) {
  const stop = vi.fn(),
    close = vi.fn(async () => {});
  const track = { stop, onended: null as (() => void) | null };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const getUserMedia = vi.fn(async () => stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal(
    "AudioContext",
    class {
      close = close;
      createAnalyser() {
        return {
          fftSize: 256,
          getFloatTimeDomainData: (samples: Float32Array) => samples.fill(sound ? 0.1 : 0),
        };
      }
      createMediaStreamSource() {
        return { connect: vi.fn() };
      }
    },
  );
  const tick = vi.fn(),
    error = vi.fn(),
    recorder = new VoiceRecorder(tick, error);
  return { recorder, tick, error, stop, close, getUserMedia, stream, track };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe("bounded microphone recorder lifecycle", () => {
  it("ignores events queued by an earlier recorder after a new hold starts", async () => {
    const f = fixture();
    await f.recorder.start("");
    const earlier = recorders[recorders.length - 1];
    const late = [earlier.onstop!, earlier.onerror!, f.track.onended!];
    await f.recorder.start("");
    for (const callback of late) callback();
    await vi.advanceTimersByTimeAsync(500);
    expect((await f.recorder.stop()).duration).toBe(500);
    expect(f.error).not.toHaveBeenCalled();
  });
  it("does not request permission at construction and releases everything after Stop", async () => {
    const f = fixture();
    expect(f.getUserMedia).not.toHaveBeenCalled();
    await f.recorder.start("chosen");
    expect(f.getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: "chosen" } }, video: false });
    await vi.advanceTimersByTimeAsync(500);
    const clip = await f.recorder.stop();
    expect(clip.duration).toBe(500);
    expect(clip.audio.length).toBe(128);
    expect(f.tick).toHaveBeenCalled();
    expect(f.stop).toHaveBeenCalledTimes(1);
    expect(f.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("releases a stream granted after cancellation without starting recording", async () => {
    const f = fixture();
    let grant!: (s: typeof f.stream) => void;
    f.getUserMedia.mockImplementation(
      () =>
        new Promise((r) => {
          grant = r;
        }),
    );
    const starting = f.recorder.start("");
    f.recorder.cancel();
    grant(f.stream);
    await expect(starting).rejects.toThrow("cancelled");
    expect(f.stop).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects silence and clears microphone resources", async () => {
    const f = fixture(false);
    await f.recorder.start("");
    await vi.advanceTimersByTimeAsync(500);
    await expect(f.recorder.stop()).rejects.toThrow("No speech");
    expect(f.stop).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects a cancelled pending audio read and clears the late buffer", async () => {
    const f = fixture();
    let finish!: (buffer: ArrayBuffer) => void;
    const read = vi.spyOn(Blob.prototype, "arrayBuffer").mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    try {
      await f.recorder.start("");
      await vi.advanceTimersByTimeAsync(500);
      const stopped = f.recorder.stop();
      const rejection = expect(stopped).rejects.toThrow("cancelled");
      f.recorder.cancel();
      const buffer = new Uint8Array([1, 2, 3]).buffer;
      finish(buffer);
      await rejection;
      expect(new Uint8Array(buffer)).toEqual(new Uint8Array(3));
      expect(f.stop).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      read.mockRestore();
    }
  });
  it.each(["disconnect", "recorder error", "size", "duration"])(
    "cleans up on %s and reports a visible error",
    async (cause) => {
      const f = fixture();
      await f.recorder.start("");
      if (cause === "disconnect") f.track.onended!();
      else if (cause === "recorder error") recorders[recorders.length - 1].onerror!();
      else if (cause === "size")
        recorders[recorders.length - 1].ondataavailable!({
          data: new Blob([new Uint8Array(MAX_VOICE_BYTES + 1)]),
        });
      else await vi.advanceTimersByTimeAsync(120000);
      expect(f.error).toHaveBeenCalledTimes(1);
      expect(f.stop).toHaveBeenCalledTimes(1);
      expect(f.close).toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    },
  );
  it("handles denied permission without allocating resources", async () => {
    const f = fixture();
    f.getUserMedia.mockRejectedValue(new DOMException("private device detail", "NotAllowedError"));
    await expect(f.recorder.start("")).rejects.toThrow();
    expect(f.close).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each([
    "NotAllowedError",
    "NotFoundError",
    "NotReadableError",
    "OverconstrainedError",
    "AbortError",
    "UnknownError",
  ])("maps %s without exposing raw device details", (name) => {
    expect(microphoneError(new DOMException("PRIVATE DEVICE", name))).not.toContain("PRIVATE");
  });
});
