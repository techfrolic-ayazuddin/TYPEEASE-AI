/** Synthetic PCM and independent clocks. No device, provider or clipboard required. */
import { performance as timer } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { OfflineSession } from "../audio/session";
import { PcmCapture } from "../../src/renderer/main/voice/pcm-capture";
import { validateSegments } from "../../src/shared/audio-segments";
import {
  offlinePolicy,
  segmentFrames as cut,
  segmentBytes,
  rate,
  liveCapture,
} from "../../src/shared/capture-policy";
import { VoiceAudioSchema } from "../../src/shared/voice";
import { validateWebm } from "../../src/main/voice/transcription";

const id = crypto.randomUUID();
const one = new Float32Array(rate).fill(0.25);
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe.each([true, false])("offline Hands-free=%s", (handsFree) => {
  it.each([30, 60, 120, 300, 600, 900])("retains %is of real sample data with fake time", { timeout: 30000 }, (seconds) => {
    const detach = vi.fn();
    const s = new OfflineSession(id, seconds, handsFree, detach);
    for (let i = 0; i < seconds; i++) {
      expect(s.feed(id, i * rate, one)).toBe(rate);
      expect(s.buffered).toBeLessThanOrEqual(offlinePolicy(seconds).bytes);
      vi.advanceTimersByTime(1000);
    }
    expect(s.reason).toBe("duration");
    expect(s.read()).toHaveLength(Math.ceil(seconds / 60));
    expect(s.buffered).toBe(offlinePolicy(seconds).bytes);
    expect(detach).toHaveBeenCalledOnce();
    s.cancel();
    expect(s.buffered).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("ends on independent deadline even without further frames", () => {
    const detach = vi.fn();
    const s = new OfflineSession(id, 900, handsFree, detach);
    s.feed(id, 0, one);
    vi.advanceTimersByTime(900000);
    expect(detach).toHaveBeenCalledOnce();
    expect(s.feed(id, rate, one)).toBe(0);
    s.cancel();
  });
  it("ignores stale Stop, releases exactly once, discards outstanding data", () => {
    const detach = vi.fn();
    const s = new OfflineSession(id, 300, handsFree, detach);
    expect(s.feed("old", 0, one)).toBe(0);
    s.feed(id, 0, one);
    expect(() => s.read()).toThrow();
    s.stop("old");
    s.release(id);
    if (handsFree) {
      expect(detach).not.toHaveBeenCalled();
      s.stop(id);
    }
    s.stop(id);
    const a = s.read()[0].audio;
    expect(detach).toHaveBeenCalledOnce();
    s.cancel();
    s.cancel();
    expect(a.every((x) => x === 0)).toBe(true);
    expect(() => s.read()).toThrow();
    expect(s.feed(id, rate, one)).toBe(0);
  });
});

it.each([-1, 0, 1, 129])("cuts at boundary %+i frames", (delta) => {
  const sink = new PcmCapture(id, 120);
  const frames = cut + delta;
  const x = new Float32Array(frames);
  x[cut - 2] = -0.5;
  x[cut - 1] = 0.75;
  x[cut] = -0.25;
  sink.write(0, x);
  const files = validateSegments(id, 120, frames, sink.stop());
  expect(files.length).toBe(delta > 0 ? 2 : 1);
  for (let i = cut - 3; i < frames; i++)
    expect(new DataView(files[Math.floor(i / cut)].audio.buffer).getInt16(44 + 2 * (i % cut), true)).toBe(
      x[i] * 32768,
    );
  expect(sink.stop()).toHaveLength(files.length);
  sink.cancel();
});
it("stops on saturation, preserves all admitted silence and signals unconsumed frames", () => {
  const trace = vi.fn(),
    detach = vi.fn();
  const s = new OfflineSession(id, 900, true, detach, trace, 2);
  expect(s.feed(id, 0, new Float32Array(2 * cut + 12))).toBe(2 * cut);
  expect(s.reason).toBe("capacity");
  expect(detach).toHaveBeenCalledOnce();
  expect(s.buffered).toBe(2 * segmentBytes);
  expect(s.read()).toHaveLength(2);
  expect(trace).toHaveBeenCalledWith("capture-limit", "capacity", { session: id });
  s.cancel();
});
it.each([-1, 1])("rejects offset errors and clears partial buffers %i", (delta) => {
  const detach = vi.fn();
  const s = new OfflineSession(id, 120, true, detach);
  s.feed(id, 0, new Float32Array(cut + 5));
  expect(() => s.feed(id, cut + 5 + delta, one)).toThrow();
  expect(s.buffered).toBe(0);
  expect(detach).toHaveBeenCalledOnce();
});
it("rejects malformed contracts, missing tails, reorder and mixed sessions", () => {
  const sink = new PcmCapture(id, 300);
  sink.write(0, new Float32Array(cut + 300));
  const [a, b] = sink.stop();
  for (const bad of [
    [],
    [a],
    [b, a],
    [a, a],
    [a, b, b],
    ...[
      { version: 2 },
      { mime: "audio/webm" },
      { session: crypto.randomUUID() },
      { sequence: 0 },
      { id: a.id },
      { audio: new Uint8Array() },
      { byteLength: segmentBytes + 1 },
      { endFrame: cut + 301 },
      { durationMs: 20 },
      { finalized: false },
      { secret: "x" },
      { audio: new Uint8Array(segmentBytes + 1) },
      { audio: new Uint8Array(800).subarray(0, b.byteLength) },
    ].map((patch) => [a, { ...b, ...patch }]),
  ])
    expect(() => validateSegments(id, 300, cut + 300, bad)).toThrow();
  for (let i = 0; i < 44; i++) {
    b.audio[i] ^= 1;
    expect(() => validateSegments(id, 300, cut + 300, [a, b])).toThrow();
    b.audio[i] ^= 1;
  }
  expect(() => validateWebm(a.audio)).toThrow();
  expect(VoiceAudioSchema.safeParse(a).success).toBe(false);
  expect(
    VoiceAudioSchema.safeParse({ session: id, duration: 300, audio: new Uint8Array(liveCapture.bytes + 1) })
      .success,
  ).toBe(false);
  sink.cancel();
});
it("pins independent native safety ceilings to the live profile", () => {
  const cs = readFileSync("native/TypeEase.Agent/src/TypeEase.Agent/Voice/VoiceHold.cs", "utf8").replaceAll(
    "_",
    "",
  );
  expect(cs).toContain("RecordingMs = " + liveCapture.durationMs + ";");
  expect(cs).toContain("age >= RecordingMs + " + (liveCapture.setupMs + liveCapture.handoffMs + 2000));
  expect(cs).toContain("minutes == 2 ? age >= RecordingMs");
  expect(cs).toContain("age >= minutes * 60000L + 25000");
  expect(cs).toContain("minutes is not (5 or 10 or 15)");
  expect(cs).toContain("age - stop >= " + (liveCapture.processingMs + 5000));
  expect(() => offlinePolicy(901)).toThrow();
  expect(() => offlinePolicy(30, 16)).toThrow();
  expect(() => new PcmCapture("bad", 30)).toThrow();
});
it("honors repeated Stop during sealing without admitting the next frame", () => {
  const sink = new PcmCapture(id, 120, undefined, () => {
    sink.stop();
    sink.stop();
  });
  expect(sink.write(0, new Float32Array(cut + 1))).toBe(cut);
  expect(sink.reason).toBe("stop");
  expect(validateSegments(id, 120, cut, sink.stop())).toHaveLength(1);
  expect(sink.write(cut, one)).toBe(0);
  sink.cancel();
  expect(sink.bufferedBytes).toBe(0);
});

it("does not resume after cancellation from a segment observer", () => {
  const sink = new PcmCapture(id, 120, undefined, () => sink.cancel());
  expect(sink.write(0, new Float32Array(cut + 2))).toBe(cut);
  expect(sink.bufferedBytes).toBe(0);
  expect(sink.stop()).toHaveLength(0);
});

it("measures bounded finalization without retaining audio in the observer", { timeout: 30000 }, () => {
  const times: number[] = [];
  const sink = new PcmCapture(
    id,
    900,
    15,
    (row) => {
      expect(row).not.toHaveProperty("audio");
      times.push(row.finalizedUs);
    },
    () => timer.now(),
  );
  for (let i = 0; i < 899; i++) sink.write(i * rate, one);
  sink.stop();
  expect(times).toHaveLength(15);
  expect(sink.peakBytes).toBeLessThanOrEqual(16 * segmentBytes);
  console.info(
    "Offline seal microseconds, full then partial",
    times.slice(0, -1).join(","),
    times[14],
    "peak bytes",
    sink.peakBytes,
  );
  sink.cancel();
  expect(sink.bufferedBytes).toBe(0);
});
