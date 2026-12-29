/**
 * B04 and B05 (independent QA): a finished recording must survive a failed transcription or a window switch in every
 * duration, stay in main-process memory for a bounded time, and only ever move again after an explicit choice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AIProvider } from "../../src/main/ai/types";
import { PttController } from "../../src/main/voice/ptt-controller";
import { SpeechError } from "../../src/main/voice/speech-policy";
import { FileTranscriber, type Transcriber } from "../../src/main/voice/transcription";
import { VoiceSession } from "../../src/main/voice/voice-session";
import { PcmCapture } from "../../src/renderer/main/voice/pcm-capture";
import { rate } from "../../src/shared/capture-policy";
import { SettingsSchema } from "../../src/shared/settings/settings";
import { voiceStartErrors } from "../../src/shared/voice";
import type { VoiceGesture } from "../../src/shared/voice-ptt";

const FIVE_MINUTES = 300_000;
const clipBytes = () => {
  const audio = new Uint8Array(256).fill(7);
  audio.set([0x1a, 0x45, 0xdf, 0xa3]);
  return audio;
};
const provider = (generate?: AIProvider["generate"]): AIProvider => ({
  id: "test",
  supportsVariations: true,
  generate:
    generate ??
    async function* () {
      yield { type: "done", text: "Formatted words" };
    },
});
beforeEach(() =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] }),
);
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

function panel() {
  const prefs = SettingsSchema.parse({ voice: { enabled: true } });
  const transcribe = vi.fn<Transcriber["transcribe"]>(async () => "Spoken words");
  const copy = vi.fn(async () => true);
  const voice = new VoiceSession(() => prefs, { transcribe }, provider(), copy);
  const { session } = voice.arm();
  const audio = clipBytes();
  return { prefs, transcribe, copy, voice, session, audio, clip: { session, audio, duration: 83_000 } };
}
const wiped = (audio: Uint8Array) => audio.every((n) => n === 0);

describe("kept clip in the voice panel (2-minute mode)", () => {
  it.each([
    ["network", new SpeechError("network", "Cannot reach the transcription provider."), true],
    ["provider", new SpeechError("provider", "Transcription provider is unavailable."), true],
    ["unreadable answer", new Error("Transcription returned an invalid response."), true],
    ["empty answer", new SpeechError("empty", "Transcription returned no usable text."), true],
    ["rejected key", new SpeechError("authentication", "The transcription key was rejected."), false],
    ["missing key", new SpeechError("credentials", "Save this key first."), false],
    ["rejected model", new SpeechError("rejected", "Transcription model or audio was rejected."), false],
  ])("keeps the recording after a %s failure and sends it again only on Retry", async (_name, error, uncertain) => {
    const f = panel();
    f.transcribe.mockRejectedValueOnce(error);
    const failed = await f.voice.transcribe(f.clip);
    expect(failed).toMatchObject({ ok: false, error: error.message });
    expect(!failed.ok && failed.recovery).toMatchObject({ session: f.session, seconds: 83, held: false, uncertain });
    expect(wiped(f.audio)).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f.transcribe).toHaveBeenCalledTimes(1);
    if (uncertain) {
      expect((await f.voice.retry(f.session, false)).ok).toBe(false);
      expect(f.transcribe).toHaveBeenCalledTimes(1);
    }
    expect(await f.voice.retry(f.session, uncertain)).toEqual({ ok: true, text: "Spoken words" });
    expect(f.transcribe).toHaveBeenCalledTimes(2);
    expect(wiped(f.audio)).toBe(true);
    expect(f.voice.recovery).toBeUndefined();
    expect(await f.voice.copy("original")).toBe(true);
  });
  it("sends the same bytes again", async () => {
    const f = panel();
    const sent: string[] = [];
    f.transcribe.mockImplementation(async (audio) => {
      sent.push(Buffer.from(audio).toString("hex"));
      if (sent.length === 1) throw new SpeechError("network", "Offline");
      return "Spoken words";
    });
    await f.voice.transcribe(f.clip);
    await f.voice.retry(f.session, true);
    expect(sent[0]).toBe(Buffer.from(clipBytes()).toString("hex"));
    expect(sent[1]).toBe(sent[0]);
  });
  it("uses a corrected provider and model for an explicit Retry", async () => {
    const f = panel();
    f.transcribe.mockRejectedValueOnce(new SpeechError("rejected", "Model rejected"));
    await f.voice.transcribe(f.clip);
    f.prefs.voice.provider = "groq";
    f.prefs.voice.model = "whisper-large-v3-turbo";
    await f.voice.retry(f.session, false);
    expect(f.transcribe.mock.calls[1][1]).toMatchObject({ provider: "groq", model: "whisper-large-v3-turbo" });
  });
  it("waits out a rate limit before Retry unlocks", async () => {
    const f = panel();
    f.transcribe.mockRejectedValueOnce(new SpeechError("rate-limit", "Rate limit", 20));
    const failed = await f.voice.transcribe(f.clip);
    expect(!failed.ok && failed.recovery).toMatchObject({ waitSeconds: 20, uncertain: false });
    expect((await f.voice.retry(f.session, false)).ok).toBe(false);
    expect(f.transcribe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_001);
    expect((await f.voice.retry(f.session, false)).ok).toBe(true);
  });
  it("keeps the clip after a timeout, and a late answer cannot replace the retry", async () => {
    const f = panel();
    let late!: (text: string) => void;
    f.transcribe.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
    const pending = f.voice.transcribe(f.clip);
    await vi.advanceTimersByTimeAsync(60_001);
    const failed = await pending;
    expect(!failed.ok && failed.recovery).toMatchObject({ uncertain: true });
    let answer!: (text: string) => void;
    f.transcribe.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const retry = f.voice.retry(f.session, true);
    late("Late text");
    await vi.advanceTimersByTimeAsync(0);
    answer("Second answer");
    expect(await retry).toEqual({ ok: true, text: "Second answer" });
  });
  it("refuses parallel retries, so one click makes one request", async () => {
    const f = panel();
    f.transcribe.mockRejectedValueOnce(new SpeechError("network", "Offline"));
    await f.voice.transcribe(f.clip);
    const [first, second] = await Promise.all([f.voice.retry(f.session, true), f.voice.retry(f.session, true)]);
    expect([first.ok, second.ok]).toEqual([true, false]);
    expect(f.transcribe).toHaveBeenCalledTimes(2);
  });
  it("wipes the clip after five minutes, and repeated failures do not extend that", async () => {
    const f = panel();
    f.transcribe.mockRejectedValue(new SpeechError("network", "Offline"));
    await f.voice.transcribe(f.clip);
    const { expiresAt } = f.voice.recovery!;
    expect(expiresAt - Date.now()).toBe(FIVE_MINUTES);
    await vi.advanceTimersByTimeAsync(200_000);
    await f.voice.retry(f.session, true);
    expect(f.voice.recovery?.expiresAt).toBe(expiresAt);
    await vi.advanceTimersByTimeAsync(100_001);
    expect(f.voice.recovery).toBeUndefined();
    expect(wiped(f.audio)).toBe(true);
    expect((await f.voice.retry(f.session, true)).ok).toBe(false);
    expect(f.transcribe).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    expect(() => f.voice.arm()).not.toThrow();
  });
  it.each(["cancel", "suspend"] as const)("wipes the clip at once on %s", async (action) => {
    const f = panel();
    f.transcribe.mockRejectedValueOnce(new SpeechError("network", "Offline"));
    await f.voice.transcribe(f.clip);
    f.voice[action]();
    expect(wiped(f.audio)).toBe(true);
    expect(f.voice.recovery).toBeUndefined();
    expect((await f.voice.retry(f.session, true)).ok).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("does not replace a kept recording with a new one silently", async () => {
    const f = panel();
    f.transcribe.mockRejectedValueOnce(new SpeechError("network", "Offline"));
    await f.voice.transcribe(f.clip);
    expect(() => f.voice.arm()).toThrow("Retry or discard");
    expect(f.voice.recovery).toBeDefined();
    expect(f.voice.isActive).toBe(false);
  });
  it("does not keep audio that no provider can read", async () => {
    const f = panel();
    const key = vi.fn(() => "fixture-key");
    const send = vi.fn<typeof fetch>();
    const voice = new VoiceSession(() => f.prefs, new FileTranscriber(key, send), provider(), f.copy);
    const { session } = voice.arm();
    const audio = new Uint8Array(256).fill(1);
    const failed = await voice.transcribe({ session, audio, duration: 1000 });
    expect(failed).toMatchObject({ ok: false, error: expect.stringContaining("could not be used") });
    expect(voice.recovery).toBeUndefined();
    expect(wiped(audio)).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("window switch while recording in the voice panel", () => {
  it("keeps the captured part without sending it, then transcribes on request", async () => {
    const f = panel();
    f.voice.interrupt();
    expect(f.voice.permissionArmed()).toBe(false);
    const held = await f.voice.transcribe(f.clip);
    expect(held).toMatchObject({ ok: false, recovery: { held: true, uncertain: false, seconds: 83 } });
    expect(f.transcribe).not.toHaveBeenCalled();
    expect(wiped(f.audio)).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(f.transcribe).not.toHaveBeenCalled();
    expect(await f.voice.retry(f.session, false)).toEqual({ ok: true, text: "Spoken words" });
    expect(wiped(f.audio)).toBe(true);
  });
  it("lets a transcription the user already asked for finish", async () => {
    const f = panel();
    let answer!: (text: string) => void;
    f.transcribe.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const pending = f.voice.transcribe(f.clip);
    f.voice.interrupt();
    answer("Spoken words");
    expect(await pending).toEqual({ ok: true, text: "Spoken words" });
    expect(f.transcribe).toHaveBeenCalledTimes(1);
  });
  it("refuses a clip that arrives after the hand-over window", async () => {
    const f = panel();
    f.voice.interrupt();
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await f.voice.transcribe(f.clip)).ok).toBe(false);
    expect(f.voice.recovery).toBeUndefined();
    expect(wiped(f.audio)).toBe(true);
  });
  it("still discards on lock or sleep, before or after the clip arrives", async () => {
    const before = panel();
    before.voice.interrupt();
    before.voice.suspend();
    expect((await before.voice.transcribe(before.clip)).ok).toBe(false);
    expect(before.voice.recovery).toBeUndefined();
    expect(wiped(before.audio)).toBe(true);
    const after = panel();
    after.voice.interrupt();
    await after.voice.transcribe(after.clip);
    after.voice.suspend();
    expect(after.voice.recovery).toBeUndefined();
    expect(wiped(after.audio)).toBe(true);
  });
});

function overlay(minutes: 2 | 5 | 10 | 15 = 2, ai = provider()) {
  const prefs = SettingsSchema.parse({ voice: { enabled: true, minutes, autoInsert: true } });
  const transcribe = vi.fn<Transcriber["transcribe"]>(async () => "Spoken words");
  const send = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ text: "Spoken words" })));
  const transcriber = minutes === 2 ? { transcribe } : new FileTranscriber(() => "fixture-key", send);
  const native = {
    voiceGesture: vi.fn(
      async (_s: string, _id?: string, finish?: boolean): Promise<VoiceGesture> =>
        finish ? "sealed" : "held",
    ),
    beginVoice: vi.fn(async () => ({
      ok: true,
      reason: "",
      insertable: true,
      rect: { x: 0, y: 0, width: 1200, height: 900 },
    })),
    cancelVoice: vi.fn(async () => undefined),
    insertVoice: vi.fn(async () => ({ inserted: true, reason: "inserted" })),
    copyText: vi.fn(async () => true),
  };
  const view = { send: vi.fn(), show: vi.fn(), hide: vi.fn() };
  const voice = new VoiceSession(() => prefs, transcriber, ai, native.copyText);
  const ptt = new PttController(voice, native, () => prefs, () => false, view);
  const audio = clipBytes();
  const listen = async () => {
    const pending = ptt.begin();
    await vi.advanceTimersByTimeAsync(301);
    await pending;
    await ptt.report({ type: "stream-ready", session: ptt.state.session });
    await ptt.report({ type: "listening", session: ptt.state.session });
    expect(ptt.state.phase).toBe("listening");
    return ptt.state.session;
  };
  const release = () => ptt.nativeEvent({ session: ptt.state.session, phase: "released", reason: "primary-released" });
  /** Hand the finished recording over, the way the overlay renderer does. */
  const deliver = async (seconds = 83) => {
    const session = ptt.state.session;
    if (minutes === 2) return ptt.report({ type: "audio", session, audio, duration: seconds * 1000 });
    const capture = new PcmCapture(session, minutes * 60);
    const block = new Float32Array(rate).fill(0.1);
    for (let i = 0; i < seconds; i++) capture.write(i * rate, block);
    for (const file of capture.stop()) await ptt.report({ type: "segment", session, file });
    return ptt.report({ type: "finalized", session, stopFrame: seconds * rate });
  };
  const requests = () => (minutes === 2 ? transcribe.mock.calls.length : send.mock.calls.length);
  const failOnce = () =>
    minutes === 2
      ? transcribe.mockRejectedValueOnce(new SpeechError("network", "Cannot reach the transcription provider."))
      : send.mockRejectedValue(new TypeError("fetch failed"));
  const recovered = () => {
    if (minutes !== 2) send.mockImplementation(async () => new Response(JSON.stringify({ text: "Spoken words" })));
  };
  const recover = (action: "retry" | "discard", confirmCharge = true) => {
    const id = { session: ptt.state.session, revision: ptt.state.recovery!.revision };
    return ptt.recover(action === "retry" ? { ...id, action, confirmCharge } : { ...id, action });
  };
  return { prefs, native, view, voice, ptt, audio, transcribe, send, listen, release, deliver, requests, failOnce, recovered, recover };
}

describe.each([2, 5, 10, 15] as const)("push-to-talk recovery with a %i-minute limit", (minutes) => {
  it("keeps the recording when transcription fails and never inserts the recovered text", async () => {
    const f = overlay(minutes);
    f.failOnce();
    await f.listen();
    await vi.advanceTimersByTimeAsync(83_000);
    f.release();
    await f.deliver();
    expect(f.ptt.state).toMatchObject({ phase: "review", recovery: { busy: false } });
    expect(f.ptt.state.recovery!.gaps.length).toBeGreaterThan(0);
    expect(f.ptt.state.recovery!.gaps.every((gap) => gap.eligible)).toBe(true);
    expect(f.ptt.state.recovery!.expiresAt! - Date.now()).toBe(FIVE_MINUTES);
    const before = f.requests();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f.requests()).toBe(before);
    expect(await f.recover("retry", false)).toBe(false);
    expect(f.requests()).toBe(before);
    f.recovered();
    expect(await f.recover("retry")).toBe(true);
    expect(f.requests()).toBeGreaterThan(before);
    expect(f.ptt.state.phase).toBe("review");
    expect(f.ptt.reveal()?.original).toContain("Spoken words");
    expect(f.native.insertVoice).not.toHaveBeenCalled();
    expect(await f.ptt.copy()).toBe(true);
  });
  it.each(["foreground-changed", "native-focus-changed", "editor-focus-unverified"])(
    "stops on %s, sends nothing, and offers the captured part for review",
    async (reason) => {
      const f = overlay(minutes);
      const session = await f.listen();
      await vi.advanceTimersByTimeAsync(83_000);
      f.ptt.nativeEvent({ session, phase: "cancelled", reason });
      expect(f.ptt.state.phase).toBe("stopping");
      await f.deliver();
      expect(f.ptt.state).toMatchObject({ phase: "review", recovery: { held: true, busy: false } });
      expect(f.ptt.state.message).toContain("Recording stopped");
      expect(f.requests()).toBe(0);
      expect(await f.recover("retry", false)).toBe(true);
      expect(f.requests()).toBeGreaterThan(0);
      expect(f.ptt.reveal()?.original).toContain("Spoken words");
      expect(f.native.insertVoice).not.toHaveBeenCalled();
      expect(f.native.copyText).not.toHaveBeenCalled();
    },
  );
  it.each(["app-policy", "password-field", "target-unavailable", "extra-key-down", "hands-free-discard"])(
    "still discards on %s",
    async (reason) => {
      const f = overlay(minutes);
      const session = await f.listen();
      await vi.advanceTimersByTimeAsync(5_000);
      f.ptt.nativeEvent({ session, phase: "cancelled", reason });
      expect(["error", "cancelled"]).toContain(f.ptt.state.phase);
      await f.deliver(5);
      expect(f.requests()).toBe(0);
      expect(f.ptt.state.recovery).toBeUndefined();
    },
  );
  it.each(["lock", "sleep", "shutdown"] as const)("wipes a kept recording on %s", async (reason) => {
    const f = overlay(minutes);
    const session = await f.listen();
    await vi.advanceTimersByTimeAsync(83_000);
    f.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed" });
    await f.deliver();
    expect(f.ptt.state.recovery?.held).toBe(true);
    f.ptt.pause(reason);
    expect(f.ptt.state.recovery).toBeUndefined();
    if (minutes === 2) expect(wiped(f.audio)).toBe(true);
    expect(f.requests()).toBe(0);
  });
  it("discards on request, and expires after five minutes", async () => {
    const f = overlay(minutes);
    for (const end of ["discard", "expiry"]) {
      const session = await f.listen();
      await vi.advanceTimersByTimeAsync(83_000);
      f.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed" });
      await f.deliver();
      if (end === "discard") expect(await f.recover("discard")).toBe(true);
      else {
        await vi.advanceTimersByTimeAsync(FIVE_MINUTES + 1);
        expect(f.ptt.state).toMatchObject({ phase: "error", message: expect.stringContaining("recording and its text were deleted") });
      }
      expect(f.ptt.state.recovery).toBeUndefined();
      expect(f.voice.recovery).toBeUndefined();
      f.native.voiceGesture.mockResolvedValueOnce("released");
      await vi.advanceTimersByTimeAsync(40);
    }
    expect(f.requests()).toBe(0);
    await f.listen();
  });
  it("finishes a transcription that is already running, without inserting it elsewhere", async () => {
    const f = overlay(minutes);
    const session = await f.listen();
    await vi.advanceTimersByTimeAsync(83_000);
    f.release();
    const pending = f.deliver();
    f.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed" });
    await pending;
    expect(f.ptt.state.phase).toBe("review");
    expect(f.ptt.reveal()?.original).toContain("Spoken words");
    expect(f.native.insertVoice).not.toHaveBeenCalled();
  });
});

describe("2-minute push-to-talk details", () => {
  it("discards capture when the helper is lost, but keeps text that is already being processed", async () => {
    const capture = overlay();
    await capture.listen();
    capture.ptt.helperDisconnected();
    await capture.deliver();
    expect(capture.ptt.state).toMatchObject({ phase: "error", recovery: undefined });
    expect(wiped(capture.audio)).toBe(true);
    expect(capture.requests()).toBe(0);
    const processing = overlay();
    await processing.listen();
    processing.release();
    const pending = processing.deliver();
    processing.ptt.helperDisconnected();
    await pending;
    expect(processing.ptt.state).toMatchObject({ phase: "review", text: "Spoken words" });
    expect(processing.native.insertVoice).not.toHaveBeenCalled();
  });
  it("formats recovered text, and keeps the original when formatting fails", async () => {
    let fail = true;
    const f = overlay(
      2,
      provider(async function* () {
        if (fail) throw new Error("Provider offline");
        yield { type: "done", text: "Formatted words" };
      }),
    );
    f.prefs.voice.mode = "professional";
    f.failOnce();
    await f.listen();
    f.release();
    await f.deliver();
    expect(await f.recover("retry")).toBe(true);
    expect(f.ptt.state).toMatchObject({ phase: "review", recovery: { format: true, gaps: [] } });
    expect(f.ptt.reveal()?.original).toBe("Spoken words");
    fail = false;
    const { session, recovery } = f.ptt.state;
    expect(await f.ptt.recover({ session, revision: recovery!.revision, action: "format", confirmCharge: true })).toBe(true);
    expect(f.ptt.reveal()).toEqual({ original: "Spoken words", result: "Formatted words" });
    expect(f.transcribe).toHaveBeenCalledTimes(2);
    expect(f.native.insertVoice).not.toHaveBeenCalled();
  });
  it("cancels a running retry and keeps the recording", async () => {
    const f = overlay();
    f.failOnce();
    await f.listen();
    f.release();
    await f.deliver();
    f.transcribe.mockImplementationOnce(() => new Promise(() => undefined));
    const retry = f.recover("retry");
    await vi.advanceTimersByTimeAsync(0);
    expect(f.ptt.state.recovery?.busy).toBe(true);
    const { session, recovery } = f.ptt.state;
    expect(await f.ptt.recover({ session, revision: recovery!.revision, action: "abort" })).toBe(true);
    await retry;
    expect(f.ptt.state).toMatchObject({ phase: "review", recovery: { busy: false, gaps: [{ eligible: true, unknown: true }] } });
    expect(await f.recover("retry")).toBe(true);
    expect(f.ptt.reveal()?.original).toBe("Spoken words");
  });
  it.each(["event", "reply"])("finishes a stopped hands-free recording when the editor goes away before the native seal (%s)", async (first) => {
    const f = overlay();
    f.prefs.voice.handsFreeShortcut = "Control+F9";
    f.native.voiceGesture.mockImplementation(async (_shortcut, id) => (id ? "latched" : "held"));
    await f.ptt.begin(1, true);
    const { session } = f.ptt.state;
    await f.ptt.report({ type: "stream-ready", session });
    await f.ptt.report({ type: "listening", session });
    f.native.voiceGesture.mockImplementationOnce(async () => {
      await Promise.resolve(); // The helper reports from another process, after Stop was accepted.
      if (first === "reply") return "foreground-changed";
      f.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed" });
      return "released";
    });
    await f.ptt.stop(session);
    await f.deliver();
    expect(f.ptt.state).toMatchObject({ phase: "review", text: "Spoken words" });
    expect(f.native.insertVoice).not.toHaveBeenCalled();
  });
  it("ends in one error when the interrupted recorder never delivers", async () => {
    const f = overlay();
    const session = await f.listen();
    f.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed" });
    f.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed" });
    await vi.advanceTimersByTimeAsync(3_001);
    expect(f.ptt.state.phase).toBe("error");
    expect(f.voice.recovery).toBeUndefined();
    expect(f.voice.isActive).toBe(false);
  });
});

describe("extended recording started from the voice panel", () => {
  it("keeps the captured part when the window loses focus", async () => {
    const f = overlay(5);
    await f.ptt.manual({ x: 0, y: 0, width: 900, height: 700 });
    const { session } = f.ptt.state;
    await f.ptt.report({ type: "stream-ready", session });
    await f.ptt.report({ type: "listening", session });
    await vi.advanceTimersByTimeAsync(83_000);
    f.ptt.manualBlur();
    expect(f.ptt.state.phase).toBe("stopping");
    await f.deliver();
    expect(f.ptt.state).toMatchObject({ phase: "review", recovery: { held: true } });
    expect(f.requests()).toBe(0);
    expect(await f.recover("retry", false)).toBe(true);
    expect(f.ptt.reveal()?.original).toContain("Spoken words");
  });
  it("names the open dictation card instead of blaming the microphone (B17)", async () => {
    const f = overlay(5);
    f.failOnce();
    await f.listen();
    await vi.advanceTimersByTimeAsync(5_000);
    f.release();
    await f.deliver(5);
    f.view.show.mockClear();
    const error = await f.ptt.manual({ x: 0, y: 0, width: 900, height: 700 }).catch((reason: unknown) => reason);
    expect(voiceStartErrors).toContain((error as Error).message);
    expect((error as Error).message).toBe("Copy or discard the finished dictation first.");
    expect(f.view.show).toHaveBeenCalledOnce();
    expect(f.ptt.state.recovery).toBeDefined();
  });
  it("cancels when nothing has been recorded yet", async () => {
    const f = overlay(5);
    await f.ptt.manual({ x: 0, y: 0, width: 900, height: 700 });
    f.ptt.manualBlur();
    expect(f.ptt.state.phase).toBe("cancelled");
  });
});
