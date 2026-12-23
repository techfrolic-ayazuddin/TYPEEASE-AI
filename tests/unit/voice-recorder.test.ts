import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VoiceRecorder, microphoneError } from "../../src/renderer/main/voice/recorder";
import { MAX_VOICE_BYTES } from "../../src/shared/voice";

const recorders: FakeRecorder[] = [];
class FakeRecorder {
  static isTypeSupported = () => true;
  state = "inactive";
  onstart: (() => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  constructor() {
    recorders.push(this);
  }
  start() {
    this.state = "recording";
    this.onstart?.();
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([new Uint8Array(128)]) });
    this.onstop?.();
  }
}
function fixture(sound: boolean | number = true, limit?: (reason: "duration" | "size") => void) {
  const stop = vi.fn(),
    close = vi.fn(async () => {});
  const track = { stop, readyState: "live", enabled: true, muted: false, onmute: null as (() => void) | null, onended: null as (() => void) | null };
  const stream = { active: true, getTracks: () => [track], getAudioTracks: () => [track] };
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
          getFloatTimeDomainData: (samples: Float32Array) => samples.fill(typeof sound === "number" ? sound : sound ? 0.1 : 0),
        };
      }
      createMediaStreamSource() {
        return { connect: vi.fn() };
      }
    },
  );
  const tick = vi.fn(),
    error = vi.fn(),
    ended = vi.fn(),
    recorder = new VoiceRecorder(tick, error, limit, ended);
  return { ended, recorder, tick, error, stop, close, getUserMedia, stream, track };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe("bounded microphone recorder lifecycle", () => {
  it.each(["muted", "ended", "disabled", "inactive", "missing"])("rejects a %s stream before starting", async reason => {
    const f = fixture();
    if (reason === "muted") f.track.muted = true;
    if (reason === "ended") f.track.readyState = "ended";
    if (reason === "disabled") f.track.enabled = false;
    if (reason === "inactive") f.stream.active = false;
    if (reason === "missing") f.stream.getAudioTracks = () => [];
    const count = recorders.length;
    await expect(f.recorder.start("")).rejects.toThrow();
    expect(recorders).toHaveLength(count);
    expect(f.stop).toHaveBeenCalledTimes(1);
  });
  it("does not signal readiness until onstart and a live recording state", async () => {
    const f = fixture();
    const ready = vi.fn();
    const spy = vi.spyOn(FakeRecorder.prototype, "start").mockImplementationOnce(() => {});
    try {
      const started = f.recorder.start("", async () => true).then(ready);
      await vi.advanceTimersByTimeAsync(350);
      expect(ready).not.toHaveBeenCalled();
      const current = recorders[recorders.length - 1];
      current.state = "recording";
      current.onstart!();
      await started;
      expect(ready).toHaveBeenCalledTimes(1);
      f.track.onmute!();
      expect(f.error).toHaveBeenCalledTimes(1);
      expect(f.stop).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally { spy.mockRestore(); }
  });
  it.each(["cancel", "inactive", "muted", "ended", "timeout"])("invalidates delayed recorder start on %s", async reason => {
    const f = fixture();
    const spy = vi.spyOn(FakeRecorder.prototype, "start").mockImplementationOnce(() => {});
    try {
      const rejected = expect(f.recorder.start("")).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(20);
      const current = recorders[recorders.length - 1];
      const late = current.onstart!;
      if (reason === "cancel") f.recorder.cancel();
      if (reason === "timeout") await vi.advanceTimersByTimeAsync(12000);
      if (reason === "muted") f.track.muted = true;
      if (reason === "ended") f.track.onended!();
      if (reason !== "inactive") current.state = "recording";
      late();
      await rejected;
      expect(f.stop).toHaveBeenCalledTimes(1);
      expect(f.close).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally { spy.mockRestore(); }
  });
  it.each(["denied", "cancelled", "failed"])("never starts after stream authorization is %s", async reason => {
    const f = fixture();
    const spy = vi.spyOn(FakeRecorder.prototype, "start");
    try {
      let resolve!: (allowed: boolean) => void;
      const pending = f.recorder.start("", () => new Promise(done => { resolve = done; }));
      await vi.advanceTimersByTimeAsync(100);
      if (reason === "cancelled") f.recorder.cancel();
      if (reason === "failed") f.track.readyState = "ended";
      resolve(reason !== "denied");
      await expect(pending).rejects.toThrow();
      expect(spy).not.toHaveBeenCalled();
      expect(f.stop).toHaveBeenCalledTimes(1);
      expect(f.close).toHaveBeenCalledTimes(1);
    } finally { spy.mockRestore(); }
  });
  it("releases resources when the device fails at recorder startup", async () => {
    const f = fixture();
    const spy = vi.spyOn(FakeRecorder.prototype, "start").mockImplementationOnce(() => { throw new Error("device"); });
    try {
      await expect(f.recorder.start("")).rejects.toThrow("device");
      expect(f.stop).toHaveBeenCalledTimes(1);
      expect(f.close).toHaveBeenCalledTimes(1);
    } finally { spy.mockRestore(); }
  });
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
  it("preserves quiet nonzero input below the visual floor", async () => {
    const f = fixture(0.0005);
    await f.recorder.start("");
    await vi.advanceTimersByTimeAsync(5000);
    await expect(f.recorder.stop()).resolves.toMatchObject({ duration: 5000 });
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
  it.each(["duration", "size"])("keeps a finalized clip at the ordinary %s boundary", async cause => {
    const limit = vi.fn();
    const f = fixture(true, limit);
    await f.recorder.start("");
    await vi.advanceTimersByTimeAsync(cause === "duration" ? 120000 : 500);
    if (cause === "size") recorders.at(-1)!.ondataavailable!({
      data: new Blob([new Uint8Array(MAX_VOICE_BYTES - 65536)]),
    });
    expect(f.stop).toHaveBeenCalledOnce();
    expect(limit).toHaveBeenCalledWith(cause);
    expect(f.error).not.toHaveBeenCalled();
    const clip = await f.recorder.stop();
    expect(clip.audio.length).toBeGreaterThanOrEqual(128);
    expect(clip.audio.length).toBeLessThanOrEqual(MAX_VOICE_BYTES);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("acknowledges track shutdown once even if final encoder output never arrives", async () => {
    const f = fixture();
    f.stop.mockImplementation(() => { f.track.readyState = "ended"; });
    await f.recorder.start("");
    recorders[recorders.length - 1].stop = () => undefined;
    const clip = f.recorder.stop();
    expect(f.ended).toHaveBeenCalledOnce();
    f.recorder.cancel();
    f.recorder.cancel();
    await expect(clip).rejects.toThrow();
    expect(f.ended).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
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
  it.each(["throws", "no final event", "cancel"])("releases the microphone if encoder shutdown %s", async cause => {
    const f = fixture();
    await f.recorder.start("");
    const encoder = recorders[recorders.length - 1];
    encoder.stop = () => { if (cause !== "no final event") throw new Error("encoder"); };
    if (cause === "cancel") f.recorder.cancel();
    else {
      const rejected = expect(f.recorder.stop()).rejects.toThrow();
      expect(f.stop).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2100);
      await rejected;
    }
    expect(f.stop).toHaveBeenCalledTimes(1);
    expect(f.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("excludes delayed encoder drain from recording time",async()=>{
    const f=fixture();
    await f.recorder.start("");
    await vi.advanceTimersByTimeAsync(700);
    const current=recorders[recorders.length-1];
    current.stop=()=>{setTimeout(()=>FakeRecorder.prototype.stop.call(current),1200)};
    const clip=f.recorder.stop();
    expect(f.stop).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1200);
    expect((await clip).duration).toBe(700);
  });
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
