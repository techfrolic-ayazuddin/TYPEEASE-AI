import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsSchema, applySettingsUpdate } from "../../src/shared/settings/settings";
import { PttController } from "../../src/main/voice/ptt-controller";
import { VoiceSession } from "../../src/main/voice/voice-session";
import { PttEventSchema } from "../../src/shared/voice-ptt";
import type { VoiceDiagnosticTrace } from "../../src/main/voice/hold-diagnostics";
import type { AIProvider, GenerateRequest } from "../../src/main/ai/types";
import type { Transcriber } from "../../src/main/voice/transcription";

function fixture(answer = "Improved words", beforeBegin?: () => Promise<unknown>, trace?: VoiceDiagnosticTrace, delay?: () => Promise<void>) {
  const prefs = SettingsSchema.parse({ voice: { enabled: true } });
  const requests: GenerateRequest[] = [];
  const ai: AIProvider = {
    id: "test",
    supportsVariations: true,
    async *generate(request) {
      requests.push(request);
      if (delay) await delay();
      yield { type: "done", text: answer };
    },
  };
  const transcribe = vi.fn<Transcriber["transcribe"]>(async () => "Spoken words");
  const native = {
    voiceGesture: vi.fn(async (_shortcut: string, _session?: string, _finish?: boolean): Promise<"sealed" | "held" | "latched" | "released" | "partial" | "unknown"> => "held"),
    beginVoice: vi.fn(async () => ({
      ok: true,
      reason: "",
      insertable: true,
      rect: { x: -1920, y: 0, width: 1200, height: 900 },
    })),
    cancelVoice: vi.fn(async () => undefined),
    insertVoice: vi.fn(async () => ({ inserted: true, reason: "inserted" })),
    copyText: vi.fn(async () => true),
  };
  const view = { send: vi.fn(), show: vi.fn(), hide: vi.fn() };
  const voice = new VoiceSession(() => prefs, { transcribe }, ai, native.copyText);
  const ptt = new PttController(
    voice,
    native,
    () => prefs,
    () => false,
    view,
    beforeBegin,
    trace,
  );
  const start = async () => {
    const pending = ptt.begin();
    await vi.advanceTimersByTimeAsync(301);
    await pending;
  };
  const allUp = async () => {
    native.voiceGesture.mockResolvedValueOnce("released");
    await vi.advanceTimersByTimeAsync(32);
  };
  const listen = async () => {
    await start();
    await ptt.report({ type: "stream-ready", session: ptt.state.session });
    await ptt.report({ type: "listening", session: ptt.state.session });
  };
  const release = () => ptt.nativeEvent({ session: ptt.state.session, phase: "released", reason: "" });
  const audio = () => ({
    type: "audio" as const,
    session: ptt.state.session,
    audio: new Uint8Array(128).fill(1),
    duration: 1000,
  });
  return { prefs, requests, transcribe, native, view, voice, ptt, start, listen, release, audio, allUp };
}
beforeEach(() =>
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"],
  }),
);
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
describe("background voice lifecycle", () => {
  it("shows one target failure until release and ignores late errors after dismissal", async () => {
    const f = fixture();
    f.native.beginVoice.mockResolvedValueOnce({
      ok: false, reason: "target-changed", insertable: false, rect: { x: 0, y: 0, width: 1, height: 1 },
    });
    await f.start();
    const session = f.ptt.state.session;
    expect(f.ptt.state.message).toContain("which window is active");
    f.ptt.cancel(true, "duplicate");
    f.ptt.cancel(false, "", "overlay-cancel");
    f.ptt.cancel(true, "late");
    for (let i = 0; i < 50; i++) await f.ptt.begin(i + 2);
    expect(f.ptt.state.phase).toBe("cancelled");
    expect(f.view.send.mock.calls.filter(([s]) => s.phase === "error")).toHaveLength(1);
    expect(f.native.beginVoice).toHaveBeenCalledTimes(1);
    await f.allUp();
    await f.start();
    expect(f.ptt.state.session).not.toBe(session);
    await f.ptt.report({ type: "error", session: f.ptt.state.session, reason: "permission" });
    expect(f.ptt.state.message).toContain("Microphone access");
    expect(f.view.send.mock.calls.filter(([s]) => s.phase === "error")).toHaveLength(2);
  });

  it.each(["microphone-empty", "foreground-changed", "overlay-hidden", "released-before-listening"])(
    "retains only the first cancellation reason %s when cleanup and stale events follow",
    async (reason) => {
      const trace = vi.fn();
      const f = fixture(undefined, undefined, trace);
      if (reason === "released-before-listening") await f.start();
      else await f.listen();
      const session = f.ptt.state.session;
      if (reason === "microphone-empty") {
        f.release();
        await f.ptt.report({ type: "error", session, reason: "empty" });
      } else if (reason === "overlay-hidden") f.ptt.cancel(false, "", "overlay-hidden");
      else if (reason === "foreground-changed") f.ptt.nativeEvent({ session, phase: "cancelled", reason });
      else f.release();
      f.ptt.cancel();
      f.ptt.nativeEvent({ session, phase: "cancelled", reason: "session-timeout" });
      await f.ptt.report(f.audio());
      expect(trace.mock.calls.filter(([step]) => step === "session-cancelled")).toEqual([
        ["session-cancelled", reason, expect.objectContaining({ session })],
      ]);
      expect(f.transcribe).not.toHaveBeenCalled();
    },
  );
  it.each(["primary-released", "modifier-released"])("stops on %s but requires all keys up for another hold", async reason => {
    const f = fixture();
    await f.start();
    f.native.voiceGesture.mockResolvedValue("partial");
    f.ptt.nativeEvent({ session: f.ptt.state.session, phase: "released", reason });
    await vi.advanceTimersByTimeAsync(40);
    f.native.voiceGesture.mockResolvedValue("held");
    await f.start();
    expect(f.native.beginVoice).toHaveBeenCalledTimes(1);
    await f.allUp();
    await f.start();
    expect(f.native.beginVoice).toHaveBeenCalledTimes(2);
    expect(f.ptt.state.phase).toBe("preparing");
  });
  it.each(["unknown", "released", "partial"] as const)("rejects an initially %s chord without arming", async state => {
    const f = fixture();
    f.native.voiceGesture.mockResolvedValueOnce(state);
    await f.start();
    expect(f.native.beginVoice).not.toHaveBeenCalled();
    expect(f.voice.permissionArmed()).toBe(false);
  });
  it("handles rapid independent holds and retains the first failure per hold", async () => {
    const f = fixture();
    for (let count = 1; count <= 3; count++) {
      await f.listen();
      const session = f.ptt.state.session;
      await f.ptt.begin();
      f.ptt.nativeEvent({ session, phase: "cancelled", reason: "extra-key-down" });
      f.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed" });
      await f.ptt.report({ type: "error", reason: "device", session });
      await f.ptt.begin();
      expect(f.ptt.state.message).toContain("only with keys you press yourself");
      expect(f.native.beginVoice).toHaveBeenCalledTimes(count);
      expect(f.view.send.mock.calls.filter(([s]) => s.phase === "error")).toHaveLength(count);
      await f.allUp();
    }
    expect(f.transcribe).not.toHaveBeenCalled();
    expect(f.native.insertVoice).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("retains the original chord across shortcut change, disconnect, uncertainty and reconnect", async () => {
    const f = fixture();
    await f.start();
    f.ptt.helperDisconnected();
    f.prefs.voice.shortcut = "Control+F9";
    f.ptt.cancel();
    f.native.voiceGesture.mockRejectedValueOnce(new Error()).mockResolvedValueOnce("unknown");
    await vi.advanceTimersByTimeAsync(270);
    await f.ptt.begin();
    expect(f.native.voiceGesture).toHaveBeenLastCalledWith("Control+Space");
    expect(f.native.beginVoice).toHaveBeenCalledTimes(1);
    f.native.voiceGesture.mockResolvedValueOnce("released");
    await vi.advanceTimersByTimeAsync(250);
    await f.start();
    expect(f.native.beginVoice).toHaveBeenLastCalledWith(expect.any(String), "Control+F9", false);
  });
  it("ignores stale all-up replies across lock and sleep, then stops polling on shutdown", async () => {
    const f = fixture();
    await f.start();
    let done!: (result: "released") => void;
    f.native.voiceGesture.mockImplementationOnce(() => new Promise(resolve => { done = resolve; }));
    f.ptt.cancel();
    await vi.advanceTimersByTimeAsync(1);
    f.ptt.pause("sleep");
    f.ptt.pause("lock");
    done("released");
    f.ptt.resume("sleep");
    await f.start();
    f.ptt.resume("lock");
    await f.start();
    expect(f.native.beginVoice).toHaveBeenCalledTimes(1);
    await f.allUp();
    await f.start();
    expect(f.native.beginVoice).toHaveBeenCalledTimes(2);
    f.ptt.pause("shutdown");
    await f.start();
    expect(f.ptt.state.phase).toBe("cancelled");
    expect(vi.getTimerCount()).toBe(0);
  });
  it("requires one stream grant before Listening and rejects duplicate readiness", async () => {
    const f = fixture();
    await f.start();
    const session = f.ptt.state.session;
    expect(await f.ptt.report({ type: "listening", session })).toBe(false);
    expect(await f.ptt.report({ type: "stream-ready", session })).toBe(true);
    expect(await f.ptt.report({ type: "stream-ready", session })).toBe(false);
    expect(f.ptt.state.phase).toBe("preparing");
    expect(await f.ptt.report({ type: "listening", session })).toBe(true);
    expect(await f.ptt.report({ type: "listening", session })).toBe(false);
  });
  it.each(["stream-ready", "listening"] as const)("refuses %s on an invalidated hold before the native notification", async type => {
    const f = fixture();
    await f.start();
    const session = f.ptt.state.session;
    if (type === "listening") await f.ptt.report({ type: "stream-ready", session });
    f.native.voiceGesture.mockResolvedValueOnce("released");
    expect(await f.ptt.report({ type, session })).toBe(false);
    expect(f.ptt.state.phase).toBe("cancelled");
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it("cannot grant a delayed readiness check after foreground loss", async () => {
    const f = fixture();
    await f.start();
    const session = f.ptt.state.session;
    const pending = f.ptt.report({ type: "stream-ready", session });
    f.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed" });
    expect(await pending).toBe(false);
    expect(f.ptt.state.phase).toBe("error");
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it("keeps one session and one permission error across callbacks on a sustained hold", async () => {
    const f = fixture();
    await f.start();
    const session = f.ptt.state.session;
    for (let i = 0; i < 3; i++) {
      await f.ptt.report({ session: f.ptt.state.session, type: "error", reason: "permission" });
      await f.start();
    }
    expect(f.native.beginVoice).toHaveBeenCalledTimes(1);
    expect(f.ptt.state.session).toBe(session);
    expect(f.view.send.mock.calls.filter(([s]) => s.phase === "error")).toHaveLength(1);
  });

  it.each(["modifier-released", "primary-released"])("cancels %s during validation before threshold", async reason => {
    const trace = vi.fn();
    const f = fixture(undefined, undefined, trace);
    f.native.beginVoice.mockResolvedValueOnce({
      ok: false, reason, insertable: false, rect: { x: 0, y: 0, width: 1, height: 1 },
    });
    await f.ptt.begin(1);
    expect(f.ptt.state.phase).toBe("cancelled");
    expect(f.view.show).not.toHaveBeenCalled();
    expect(trace.mock.calls.some(([step]) => step === "hold-threshold")).toBe(false);
  });
  it("keeps the native cancellation reason and timing on the original session", async () => {
    const trace = vi.fn();
    const f = fixture(undefined, undefined, trace);
    await f.start();
    const session = f.ptt.state.session;
    f.ptt.nativeEvent({ session, phase: "cancelled", reason: "foreground-changed", nativeMs: 371 });
    expect(trace).toHaveBeenCalledWith("native-cancelled", "foreground-changed", expect.objectContaining({ session, nativeMs: 371 }));
    expect(trace).toHaveBeenCalledWith("failed", "foreground-changed", expect.objectContaining({ session }));
    await f.ptt.report({ type: "listening", session });
    expect(f.ptt.state.phase).toBe("error");
  });
  it("aborts before microphone setup when showing the overlay takes focus", async () => {
    const trace = vi.fn();
    const f = fixture(undefined, undefined, trace);
    f.view.show.mockImplementationOnce(() => f.ptt.overlayFocused());
    await f.start();
    expect(f.ptt.state.phase).toBe("error");
    expect(trace.mock.calls.some(([step]) => step === "microphone-request")).toBe(false);
  });
  it("records a bounded first-hold timeout and accepts a new hold without duplicating it", async () => {
    const trace = vi.fn();
    const f = fixture(undefined, undefined, trace);
    f.native.beginVoice.mockRejectedValueOnce(Object.assign(new Error("private"), { name: "RpcTimeoutError" }));
    await f.ptt.begin();
    expect(trace).toHaveBeenCalledWith("failed", "target-timeout", expect.objectContaining({
      attempt: 1, phase: "idle",
    }));
    f.native.voiceGesture.mockResolvedValueOnce("released");
    await vi.advanceTimersByTimeAsync(0);
    const second = f.ptt.begin();
    await f.ptt.begin();
    await vi.advanceTimersByTimeAsync(301);
    await second;
    expect(f.native.beginVoice).toHaveBeenCalledTimes(2);
    expect(f.ptt.state.phase).toBe("preparing");
    expect(JSON.stringify(trace.mock.calls)).not.toContain("private");
  });
  it("isolates callback identities when a native veto cancels microphone preparation", async () => {
    const trace = vi.fn();
    const f = fixture(undefined, undefined, trace);
    const first = f.ptt.begin(1);
    await f.ptt.begin(2);
    await vi.advanceTimersByTimeAsync(301);
    await first;
    const session = f.ptt.state.session;
    f.ptt.nativeEvent({ session, phase: "cancelled", reason: "target-changed-or-timeout", diagnostic: "key-monitor-veto" });
    await f.ptt.report({ session, type: "listening" });
    expect(f.native.beginVoice).toHaveBeenCalledWith(session, f.prefs.voice.shortcut, expect.any(Boolean), true);
    expect(trace).toHaveBeenCalledWith("controller-rejected", "hold-retained", { callback: 2 });
    expect(trace).toHaveBeenCalledWith("microphone-request", undefined, expect.objectContaining({ callback: 1 }));
    expect(trace).toHaveBeenCalledWith("native-cancelled", "key-monitor-veto", expect.objectContaining({
      callback: 1, phase: "preparing",
    }));
    expect(trace.mock.calls.some(([step]) => step === "listening")).toBe(false);
    expect(f.ptt.state.phase).toBe("error");
    expect(f.ptt.permissionArmed()).toBe(false);
  });
  it("preserves the idle or finished view on startup and cancels an active hold on disconnect", async () => {
    const f = fixture();
    f.ptt.helperDisconnected();
    expect(f.view.send).not.toHaveBeenCalled();
    await f.start();
    f.ptt.helperDisconnected();
    expect(f.ptt.permissionArmed()).toBe(false);
    expect(f.ptt.state.message).toContain("had to restart");
    f.view.show.mockClear();
    f.ptt.helperDisconnected();
    expect(f.view.show).not.toHaveBeenCalled();
  });
  async function reviewFixture() {
    const f = fixture();
    f.prefs.voice.autoInsert = false;
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    await f.allUp();
    f.view.hide.mockClear();
    return f;
  }
  it("waits for clipboard confirmation, ignores repeat Copy, then dismisses after 500 ms", async () => {
    const f = await reviewFixture();
    let resolve!: (ok: boolean) => void;
    f.native.copyText.mockImplementationOnce(
      () =>
        new Promise<boolean>((done) => {
          resolve = done;
        }),
    );
    const pending = f.ptt.copy();
    expect(await f.ptt.copy()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.ptt.state.message).not.toBe("Copied");
    expect(f.view.hide).not.toHaveBeenCalled();
    resolve(true);
    expect(await pending).toBe(true);
    expect(f.ptt.state.message).toBe("Copied");
    expect(await f.ptt.copy()).toBe(false);
    expect(f.native.copyText).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(499);
    expect(f.view.hide).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(f.view.hide).toHaveBeenCalledTimes(1);
    expect(f.ptt.state.text).toBe("");
  });
  it.each([false, true])("keeps failed copy available for retry (throws: %s)", async (throws) => {
    const f = await reviewFixture();
    const text = f.ptt.state.text;
    if (throws) f.native.copyText.mockRejectedValueOnce(new Error("synthetic failure"));
    else f.native.copyText.mockResolvedValueOnce(false);
    expect(await f.ptt.copy()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.view.hide).not.toHaveBeenCalled();
    expect(f.ptt.state.text).toBe(text);
    expect(f.ptt.state.message).toContain("Copy failed");
    expect(await f.ptt.copy()).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(f.view.hide).toHaveBeenCalledTimes(1);
  });
  it("cancels an earlier dismissal when a new voice session starts", async () => {
    const f = await reviewFixture();
    await f.ptt.copy();
    await f.start();
    f.view.hide.mockClear();
    await vi.advanceTimersByTimeAsync(500);
    expect(f.view.hide).not.toHaveBeenCalled();
    expect(f.ptt.state.phase).toBe("preparing");
  });
  it.each(["close", "new-session"])("ignores copy completion after %s", async (action) => {
    const f = await reviewFixture();
    let resolve!: (ok: boolean) => void;
    f.native.copyText.mockImplementationOnce(
      () =>
        new Promise<boolean>((done) => {
          resolve = done;
        }),
    );
    const pending = f.ptt.copy();
    if (action === "close") f.ptt.cancel(false);
    else await f.start();
    f.view.hide.mockClear();
    f.view.send.mockClear();
    resolve(true);
    await pending;
    await vi.advanceTimersByTimeAsync(500);
    expect(f.view.hide).not.toHaveBeenCalled();
    expect(f.view.send).not.toHaveBeenCalled();
  });
  it("keeps a newer copy guarded when an older session's copy resolves", async () => {
    const f = await reviewFixture();
    let oldResolve!: (ok: boolean) => void, newResolve!: (ok: boolean) => void;
    f.native.copyText.mockImplementationOnce(
      () =>
        new Promise<boolean>((done) => {
          oldResolve = done;
        }),
    );
    const oldCopy = f.ptt.copy();
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    f.native.copyText.mockImplementationOnce(
      () =>
        new Promise<boolean>((done) => {
          newResolve = done;
        }),
    );
    const newCopy = f.ptt.copy();
    oldResolve(true);
    await oldCopy;
    expect(await f.ptt.copy()).toBe(false);
    expect(f.native.copyText).toHaveBeenCalledTimes(2);
    newResolve(true);
    await newCopy;
    expect(f.ptt.state.message).toBe("Copied");
  });
  it("cancels a begin waiting for the current native policy acknowledgement", async () => {
    let acknowledge!: () => void;
    const pendingPolicy = new Promise<void>((resolve) => {
      acknowledge = resolve;
    });
    const f = fixture("Improved words", () => pendingPolicy);
    const begin = f.ptt.begin();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.ptt.state.session).not.toBe("");
    expect(f.native.beginVoice).not.toHaveBeenCalled();
    f.ptt.cancel(false);
    acknowledge();
    await begin;
    expect(f.native.beginVoice).not.toHaveBeenCalled();
    expect(f.ptt.permissionArmed()).toBe(false);
    expect(f.native.insertVoice).not.toHaveBeenCalled();
  });
  it("fails closed when policy delivery fails", async () => {
    const f = fixture("Improved words", async () => {
      throw new Error("disconnected");
    });
    await f.ptt.begin();
    expect(f.native.beginVoice).not.toHaveBeenCalled();
    expect(f.ptt.permissionArmed()).toBe(false);
  });
  it("converts Original using saved output before inserting", async () => {
    const f = fixture("मैं कल कार्यालय आऊंगा।");
    f.prefs.voice.mode = "original";
    f.prefs.voice.output = "hi";
    f.prefs.voice.autoInsert = true;
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0]).toMatchObject({ outputLanguage: "hi", voiceTransform: "original" });
    expect(f.native.insertVoice).toHaveBeenCalledWith(expect.any(String), "मैं कल कार्यालय आऊंगा।");
    expect(f.ptt.state.phase).toBe("completed");
  });
  it.each([
    ["copy-only", "original cursor"],
    ["clipboard-or-target-changed", "protecting your clipboard"],
    ["clipboard-not-restorable", "preserve everything"],
    ["clipboard-busy", "clipboard was busy"],
    ["clipboard-changed", "clipboard changed"],
    ["helper-unavailable", "Windows helper"],
    ["input-not-applied", "didn’t accept the text"],
    ["input-interrupted", "Part of the text may be there"],
    ["insertion-mismatch", "Check your document"],
    ["readback-unavailable", "Check your document"],
    ["target-changed-after-input", "Check your document"],
  ])("identifies %s after translation without making a second write", async (reason, explanation) => {
    const f = fixture("मैं कल कार्यालय आऊंगा।");
    f.prefs.voice.mode = "original";
    f.prefs.voice.output = "hi";
    f.prefs.voice.autoInsert = true;
    f.native.insertVoice.mockResolvedValue({ inserted: false, reason });
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.ptt.state).toMatchObject({ phase: "review", text: "मैं कल कार्यालय आऊंगा।" });
    expect(f.ptt.state.message).toContain("Translation complete.");
    expect(f.ptt.state.message).toContain(explanation);
    expect(f.native.insertVoice).toHaveBeenCalledOnce();
    expect(f.native.copyText).not.toHaveBeenCalled();
  });
  it("keeps the original for Copy and never inserts an invalid output", async () => {
    const f = fixture("میں کل دفتر آؤں گا۔");
    f.prefs.voice.mode = "original";
    f.prefs.voice.output = "hinglish";
    f.prefs.voice.autoInsert = true;
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.ptt.state.phase).toBe("review");
    expect(f.native.insertVoice).not.toHaveBeenCalled();
    await f.ptt.copy();
    expect(f.native.copyText).toHaveBeenCalledWith("Spoken words");
  });
  it("requires enablement and a shortcut", async () => {
    const f = fixture();
    f.prefs.voice.enabled = false;
    await f.ptt.begin();
    f.prefs.voice.enabled = true;
    f.prefs.voice.shortcut = "";
    await f.ptt.begin();
    expect(f.native.beginVoice).not.toHaveBeenCalled();
    expect(f.ptt.permissionArmed()).toBe(false);
  });
  it("waits for deliberate hold, ignores repeats and keeps media authority session-bound", async () => {
    const f = fixture();
    const first = f.ptt.begin();
    await f.ptt.begin();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.native.beginVoice).toHaveBeenCalledTimes(1);
    expect(f.ptt.permissionArmed()).toBe(false);
    await vi.advanceTimersByTimeAsync(301);
    await first;
    expect(f.ptt.state.phase).toBe("preparing");
    expect(f.ptt.permissionArmed()).toBe(true);
    await f.ptt.report({ type: "stream-ready", session: f.ptt.state.session });
    await f.ptt.report({ type: "listening", session: f.ptt.state.session });
    expect(f.ptt.permissionArmed()).toBe(false);
    expect(f.view.show).toHaveBeenCalledWith({ x: -1920, y: 0, width: 1200, height: 900 });
  });
  it("discards short taps without recording or upload", async () => {
    const f = fixture();
    const start = f.ptt.begin();
    await vi.advanceTimersByTimeAsync(1);
    f.release();
    await vi.advanceTimersByTimeAsync(301);
    await start;
    expect(f.ptt.state.phase).toBe("cancelled");
    expect(f.ptt.permissionArmed()).toBe(false);
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it.each([100, 450])("counts %i ms target validation toward the deliberate hold", async (validationMs) => {
    const f = fixture();
    const target = await f.native.beginVoice();
    f.native.beginVoice.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(target), validationMs)),
    );
    const pending = f.ptt.begin();
    const readyAt = Math.max(300, validationMs);
    await vi.advanceTimersByTimeAsync(readyAt - 1);
    expect(f.ptt.permissionArmed()).toBe(false);
    expect(f.view.show).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(f.ptt.permissionArmed()).toBe(true);
    expect(f.ptt.state.phase).toBe("preparing");
  });
  it("cannot rearm a session released while slow target validation is pending", async () => {
    const f = fixture();
    const target = await f.native.beginVoice();
    f.native.beginVoice.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(target), 450)),
    );
    const pending = f.ptt.begin();
    await vi.advanceTimersByTimeAsync(200);
    f.release();
    await vi.advanceTimersByTimeAsync(250);
    await pending;
    expect(f.ptt.permissionArmed()).toBe(false);
    expect(f.ptt.state.phase).toBe("cancelled");
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it("hides on release during preparation and ignores late microphone readiness", async () => {
    const trace = vi.fn();
    const f = fixture(undefined, undefined, trace);
    await f.start();
    const session = f.ptt.state.session;
    expect(f.ptt.permissionArmed()).toBe(true);
    f.view.hide.mockClear();
    f.release();
    await f.ptt.report({ type: "listening", session });
    expect(f.ptt.state.phase).toBe("cancelled");
    expect(f.ptt.permissionArmed()).toBe(false);
    expect(f.view.hide).toHaveBeenCalledTimes(1);
    expect(trace).toHaveBeenCalledWith(
      "released-before-listening", undefined, expect.objectContaining({ phase: "preparing" }),
    );
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it("stops on release, uploads once, zeros audio and uses explicit Copy by default", async () => {
    const f = fixture();
    await f.listen();
    f.release();
    f.release();
    expect(f.ptt.state.phase).toBe("stopping");
    const audio = f.audio();
    await f.ptt.report(audio);
    await f.ptt.report(f.audio());
    expect(f.transcribe).toHaveBeenCalledTimes(1);
    expect(audio.audio.every((v) => v === 0)).toBe(true);
    expect(f.ptt.state).toMatchObject({ phase: "review", text: "Spoken words" });
    expect(f.native.insertVoice).not.toHaveBeenCalled();
    expect(f.native.copyText).not.toHaveBeenCalled();
    expect(await f.ptt.copy()).toBe(true);
    expect(f.native.copyText).toHaveBeenCalledWith("Spoken words");
  });
  it.each(["idle", "preparing", "listening"])("rejects out-of-order audio during %s", async (phase) => {
    const f = fixture();
    if (phase !== "idle") await f.start();
    if (phase === "listening") await f.ptt.report({ type: "stream-ready", session: f.ptt.state.session });
    if (phase === "listening") await f.ptt.report({ type: "listening", session: f.ptt.state.session });
    const audio = f.audio();
    await f.ptt.report(audio);
    expect(f.transcribe).not.toHaveBeenCalled();
    expect(audio.audio.every((v) => v === 0)).toBe(true);
  });
  it("cancels a stalled microphone preparation and releases authority", async () => {
    const f = fixture();
    await f.start();
    await vi.advanceTimersByTimeAsync(12001);
    expect(f.ptt.state.phase).toBe("error");
    expect(f.ptt.permissionArmed()).toBe(false);
    expect(f.native.cancelVoice).toHaveBeenCalled();
  });
  it("rejects stale native notifications and audio", async () => {
    const f = fixture();
    await f.listen();
    const id = f.ptt.state.session;
    f.ptt.cancel(false);
    await f.allUp();
    await f.listen();
    f.ptt.nativeEvent({ session: id, phase: "cancelled", reason: "target" });
    const audio = { ...f.audio(), session: id };
    await f.ptt.report(audio);
    expect(f.ptt.state.phase).toBe("listening");
    expect(f.transcribe).not.toHaveBeenCalled();
    expect(audio.audio.every((v) => v === 0)).toBe(true);
  });
  it("ignores late transcription after target change and cannot insert or copy", async () => {
    const f = fixture();
    f.prefs.voice.autoInsert = true;
    let resolve!: (s: string) => void;
    f.transcribe.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    await f.listen();
    f.release();
    const report = f.ptt.report(f.audio());
    f.ptt.nativeEvent({ session: f.ptt.state.session, phase: "cancelled", reason: "target-changed" });
    resolve("Late private text");
    await report;
    expect(f.ptt.state.text).toBe("");
    expect(f.native.insertVoice).not.toHaveBeenCalled();
    expect(await f.ptt.copy()).toBe(false);
  });
  it("preserves available original text when improvement is cancelled", async () => {
    const f = fixture();
    f.prefs.voice.mode = "professional";
    let resolve!: () => void;
    const wait = new Promise<void>((r) => {
      resolve = r;
    });
    vi.spyOn(f.voice, "improve").mockImplementation(async () => {
      await wait;
      return { ok: true, text: "Late improvement" };
    });
    await f.listen();
    f.release();
    const report = f.ptt.report(f.audio());
    await vi.advanceTimersByTimeAsync(0);
    expect(f.ptt.state.phase).toBe("improving");
    f.ptt.nativeEvent({ session: f.ptt.state.session, phase: "cancelled", reason: "target-changed" });
    resolve();
    await report;
    expect(f.ptt.state.text).toBe("Spoken words");
    expect(f.native.copyText).not.toHaveBeenCalled();
  });
  it.each([false, true])("requires both opt-in and supported target (supported=%s)", async (supported) => {
    const f = fixture();
    f.prefs.voice.autoInsert = true;
    f.native.beginVoice.mockResolvedValue({
      ok: true,
      reason: "",
      insertable: supported,
      rect: { x: 0, y: 0, width: 900, height: 700 },
    });
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.native.beginVoice).toHaveBeenCalledWith(f.ptt.state.session, "Control+Space", true);
    expect(f.native.insertVoice).toHaveBeenCalledTimes(supported ? 1 : 0);
    expect(f.ptt.state.phase).toBe(supported ? "completed" : "review");
    if (!supported)
      expect(f.ptt.state.message).toBe(
        "Your text is ready. Copy your text, then paste it where you want it.",
      );
    if (supported) {
      expect(f.ptt.state.message).toBe("Inserted");
      f.view.hide.mockClear();
      await vi.advanceTimersByTimeAsync(499);
      expect(f.view.hide).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(f.view.hide).toHaveBeenCalledTimes(1);
      expect(f.ptt.state.phase).toBe("cancelled");
    }
  });
  it.each(["target-changed", "insertion-unverified-check-target", "clipboard-restore-failed"])(
    "never reports insertion success for %s",
    async (reason) => {
      const f = fixture();
      f.prefs.voice.autoInsert = true;
      f.native.insertVoice.mockResolvedValue({ inserted: reason === "clipboard-restore-failed", reason });
      await f.listen();
      f.release();
      await f.ptt.report(f.audio());
      expect(f.ptt.state).toMatchObject({ phase: "review", text: "Spoken words" });
      expect(f.native.copyText).not.toHaveBeenCalled();
    },
  );
  it("routes custom instructions through the shared writing engine", async () => {
    const f = fixture();
    f.prefs.voice.mode = "custom";
    f.prefs.voice.instruction = "Make concise";
    f.prefs.voice.provider = "groq";
    f.prefs.voice.model = "whisper-large-v3";
    f.prefs.voice.language = "mixed";
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.transcribe.mock.calls[0]?.[1]).toMatchObject({
      provider: "groq",
      model: "whisper-large-v3",
      language: "mixed",
    });
    expect(f.requests[0]).toMatchObject({ mode: "custom-instructions", customInstruction: "Make concise" });
    expect(f.ptt.state.text).toBe("Improved words");
  });
  it("keeps original transcript if custom instructions are empty", async () => {
    const f = fixture();
    f.prefs.voice.mode = "custom";
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.requests).toHaveLength(0);
    expect(f.ptt.state).toMatchObject({ phase: "review", text: "Spoken words" });
  });
  it.each(["permission", "device", "recording", "empty"] as const)(
    "cleans up %s failures without upload",
    async (reason) => {
      const f = fixture();
      await f.start();
      await f.ptt.report({ type: "error", session: f.ptt.state.session, reason });
      expect(f.ptt.state.phase).toBe("error");
      expect(f.ptt.permissionArmed()).toBe(false);
      expect(f.transcribe).not.toHaveBeenCalled();
    },
  );
  it("surfaces transcription errors, keeps the clip for Retry and never claims success", async () => {
    const f = fixture();
    f.transcribe.mockRejectedValue(new Error("Network unavailable."));
    await f.listen();
    f.release();
    const audio = f.audio();
    await f.ptt.report(audio);
    expect(f.ptt.state).toMatchObject({ phase: "review", message: "Network unavailable. Recording kept.", text: "" });
    expect(f.view.send.mock.calls.some(([state]) => "audio" in state)).toBe(false);
    f.ptt.cancel();
    expect(audio.audio.every((v) => v === 0)).toBe(true);
    expect(f.native.insertVoice).not.toHaveBeenCalled();
  });
  it("keeps capture visible with processing display disabled and shows final result", async () => {
    const f = fixture();
    f.prefs.voice.showOverlay = false;
    f.prefs.voice.autoInsert = true;
    await f.listen();
    expect(f.view.show).toHaveBeenCalled();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.view.show).toHaveBeenCalledTimes(2);
    expect(f.ptt.state.phase).toBe("completed");
  });
  it("identifies size exhaustion and requires review",async()=>{
    const f=fixture();
    await f.listen();
    f.native.voiceGesture.mockResolvedValueOnce("sealed");
    await f.ptt.report({type:"limit",reason:"size",session:f.ptt.state.session});
    await f.ptt.report(f.audio());
    expect(f.ptt.state.message).toMatch(/size limit/i);
    expect(f.ptt.state.phase).toBe("review");
    expect(f.transcribe).toHaveBeenCalledOnce();
  });
  it("handles a limit racing native release without an automatic paste", async () => {
    const f = fixture();
    f.prefs.voice.autoInsert = true;
    await f.listen();
    await vi.advanceTimersByTimeAsync(119999);
    f.native.voiceGesture.mockResolvedValueOnce("sealed");
    await f.ptt.report({ type: "limit", reason: "duration", session: f.ptt.state.session });
    f.release();
    await f.ptt.report(f.audio());
    expect(f.transcribe).toHaveBeenCalledOnce();
    expect(f.native.insertVoice).not.toHaveBeenCalled();
    expect(f.ptt.state.message).toMatch(/limit/i);
  });
  it("times out an abandoned session and ignores late events", async () => {
    const f = fixture();
    await f.listen();
    await vi.advanceTimersByTimeAsync(245001);
    expect(f.ptt.state.phase).toBe("error");
    f.release();
    expect(f.ptt.state.phase).toBe("error");
  });
  it("preserves saved shortcuts and persists opt-in independently of writing providers", () => {
    for (const shortcut of ["Control+Alt+V", "Control+Alt+Z", ""]) {
      const prefs = SettingsSchema.parse({ voice: { shortcut } });
      expect(prefs.voice.shortcut).toBe(shortcut);
      expect(prefs.voice.autoInsert).toBe(false);
      const next = applySettingsUpdate(prefs, {
        path: "voice",
        value: { ...prefs.voice, autoInsert: true, feedbackSound: true },
      });
      const reloaded = SettingsSchema.parse(JSON.parse(JSON.stringify(next)));
      expect(reloaded.voice).toEqual(next.voice);
      expect(reloaded.ai).toEqual(prefs.ai);
    }
  });
  it("rejects renderer insertion text, URLs and invalid audio contracts", () => {
    const f = fixture();
    expect(PttEventSchema.safeParse({ ...f.audio(), text: "Injected" }).success).toBe(false);
    expect(PttEventSchema.safeParse({ type: "begin", session: "fake" }).success).toBe(false);
  });
});

it.each([200, 250, 300, 350])("honors configured deliberate hold %i ms", async (holdMs) => {
  const f = fixture();
  f.prefs.voice.holdMs = holdMs;
  const pending = f.ptt.begin();
  await vi.advanceTimersByTimeAsync(holdMs - 1);
  expect(f.ptt.permissionArmed()).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await pending;
  expect(f.ptt.permissionArmed()).toBe(true);
});

describe("hands-free voice typing", () => {
  async function prepare(reviewOnly = false) {
    const f = fixture();
    f.prefs.voice.handsFreeShortcut = "Control+Shift+H";
    if (reviewOnly) f.native.beginVoice.mockResolvedValueOnce({
      ok: true, reason: "caret-insertion-unverified",
      insertable: false, rect: { x: 0, y: 0, width: 900, height: 700 },
    });
    f.prefs.voice.autoInsert = true;
    f.native.voiceGesture.mockImplementation(async (_, session, finish) => finish ? "sealed" : session ? "latched" : "held");
    await f.ptt.begin(1, true);
    const session = f.ptt.state.session;
    expect(f.native.beginVoice).toHaveBeenCalledWith(session, "Control+Shift+H", true, false, true);
    expect(f.ptt.state.phase).toBe("preparing");
    return { ...f, session };
  }
  it("reviews hands-free dictation without touching an unverified destination", async () => {
    const f = await prepare(true);
    await f.ptt.report({ type: "stream-ready", session: f.session });
    await f.ptt.report({ type: "listening", session: f.session });
    await f.allUp();
    await f.ptt.begin(2, true);
    await f.ptt.report(f.audio());
    expect(f.ptt.state.phase).toBe("review");
    expect(f.ptt.state.message).toContain("Copy your text");
    expect(f.native.insertVoice).not.toHaveBeenCalled();
    expect(f.native.copyText).not.toHaveBeenCalled();
  });
  async function recording() {
    const f = await prepare();
    expect(f.ptt.state.handsFree).toBe(true);
    await f.ptt.report({ type: "stream-ready", session: f.session });
    await f.ptt.report({ type: "listening", session: f.session });
    return f;
  }
  it.each([110000, 119999, 120000])("stops before native acknowledgement at %i and submits once", async elapsed => {
    const f = await recording();
    await f.allUp();
    await vi.advanceTimersByTimeAsync(elapsed);
    let acknowledge!: () => void;
    f.native.voiceGesture.mockImplementationOnce(() => new Promise(resolve => {
      acknowledge = () => resolve("sealed");
    }));
    const pending = f.ptt.stop(f.session);
    expect(f.ptt.state.phase).toBe("stopping");
    await f.ptt.stop(f.session);
    const data = f.ptt.report(f.audio());
    await f.ptt.report(f.audio());
    expect(f.transcribe).not.toHaveBeenCalled();
    f.transcribe.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve("Ready"), 20000)));
    acknowledge();
    await pending;
    await vi.advanceTimersByTimeAsync(20001);
    await data;
    expect(f.transcribe).toHaveBeenCalledOnce();
    expect(f.ptt.state.phase).toBe("completed");
  });
  it("cancels during shutdown with finalization pending and rejects stale callbacks", async () => {
    const f = await recording();
    await f.ptt.stop(f.session);
    f.ptt.pause("shutdown");
    f.ptt.cancel();
    await f.ptt.report(f.audio());
    expect(f.native.cancelVoice).toHaveBeenCalledOnce();
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it.each(["cancel", "veto", "disconnect"])("drops queued limit audio on %s during native verification", async action => {
    const f = await recording();
    let acknowledge!: () => void;
    f.native.voiceGesture.mockImplementationOnce(() => new Promise(resolve => {
      acknowledge = () => resolve("sealed");
    }));
    await f.ptt.report({ type: "limit", reason: "duration", session: f.session });
    const clip = f.audio();
    const pending = f.ptt.report(clip);
    if (action === "cancel") f.ptt.cancel();
    else if (action === "disconnect") f.ptt.helperDisconnected();
    else f.ptt.nativeEvent({ session: f.session, phase: "cancelled", reason: "lifetime-expired" });
    acknowledge();
    await pending;
    expect(clip.audio.every(byte => byte === 0)).toBe(true);
    expect(f.transcribe).not.toHaveBeenCalled();
    expect(f.native.insertVoice).not.toHaveBeenCalled();
  });
  it("rejects a missing renderer finalization", async () => {
    const f = await recording();
    await f.ptt.stop(f.session);
    await vi.advanceTimersByTimeAsync(3100);
    expect(f.ptt.state.phase).toBe("error");
    await f.ptt.report(f.audio());
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it("accepts one independent Stop without a second callback and rejects stale actions", async () => {
    const f = await recording();
    await Promise.all([f.ptt.stop(f.session), f.ptt.stop(f.session)]);
    expect(f.ptt.state.phase).toBe("stopping");
    expect(f.view.send.mock.calls.filter(([s]) => s.phase === "stopping")).toHaveLength(1);
    await f.ptt.report(f.audio());
    expect(f.transcribe).toHaveBeenCalledOnce();
    expect(f.native.insertVoice).toHaveBeenCalledOnce();
    await f.allUp();
    await f.ptt.begin(2, true);
    await f.ptt.stop(f.session);
    expect(f.ptt.state.session).not.toBe(f.session);
    expect(f.ptt.state.phase).toBe("preparing");
  });
  it.each(["stop", "cancel"])("discards a %s during preparation and rejects delayed readiness", async action => {
    const f = await prepare();
    const pending = f.ptt.report({ type: "stream-ready", session: f.session });
    if (action === "stop") await f.ptt.stop(f.session);
    else f.ptt.cancel(false);
    expect(await pending).toBe(false);
    expect(f.ptt.permissionArmed()).toBe(false);
    expect(f.ptt.state.phase).toBe("cancelled");
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it.each(["button", "escape", "stop pending", "stop complete"])("discards via %s before provider dispatch", async action => {
    const f = await recording();
    f.native.cancelVoice.mockRejectedValueOnce(new Error("disconnected"));
    const pending = action.startsWith("stop") ? f.ptt.stop(f.session) : undefined;
    if (action === "stop complete") await pending;
    if (action === "escape")
      f.ptt.nativeEvent({ session: f.session, phase: "cancelled", reason: "hands-free-discard" });
    else f.ptt.cancel(false);
    await pending;
    const data = f.audio();
    await f.ptt.report(data);
    expect(data.audio.every(x => !x)).toBe(true);
    expect(f.ptt.state.phase).toBe("cancelled");
    expect(f.transcribe).not.toHaveBeenCalled();
    expect(f.native.cancelVoice).toHaveBeenCalledOnce();
  });
  it("refuses an independent Stop on invalidated authority", async () => {
    const f = await recording();
    f.native.voiceGesture.mockResolvedValueOnce("unknown");
    await f.ptt.stop(f.session);
    expect(f.ptt.state.phase).toBe("error");
    await f.ptt.report(f.audio());
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it("will not arm a microphone without an indicator", async () => {
    const f = fixture();
    f.view.show.mockReturnValueOnce(false);
    await f.start();
    expect(f.ptt.permissionArmed()).toBe(false);
    expect(f.ptt.state.phase).toBe("cancelled");
  });
  it("ignores repeats and stops only on a fresh press, honoring insertion consent", async () => {
    const f = await prepare();
    const session = f.session;
    await f.ptt.report({ type: "stream-ready", session });
    await f.ptt.report({ type: "listening", session });
    await f.ptt.begin(2, true);
    expect(f.ptt.state.phase).toBe("listening");
    await f.allUp();
    await f.ptt.begin(3);
    expect(f.ptt.state.phase).toBe("listening");
    await f.allUp(); // Release the rejected push-to-talk chord before the next toggle.
    await f.ptt.begin(4, true);
    expect(f.ptt.state.phase).toBe("stopping");
    await f.ptt.report(f.audio());
    expect(f.ptt.state.phase).toBe("completed");
    expect(f.transcribe).toHaveBeenCalledTimes(1);
    expect(f.native.insertVoice).toHaveBeenCalledOnce();
    expect(f.native.copyText).not.toHaveBeenCalled();
    await f.ptt.begin(5, true);
    expect(f.native.beginVoice).toHaveBeenCalledTimes(1);
  });
  it("cancels preparation on a second press and rejects late audio", async () => {
    const f = await prepare();
    await f.allUp();
    await f.ptt.begin(2, true);
    expect(f.ptt.state.phase).toBe("cancelled");
    expect(await f.ptt.report({ type: "stream-ready", session: f.session })).toBeUndefined();
    expect(f.ptt.permissionArmed()).toBe(false);
    const audio = f.audio();
    await f.ptt.report(audio);
    expect(audio.audio.every(x => !x)).toBe(true);
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it("honors native focus cancellation and requires release after failure", async () => {
    const f = await prepare();
    f.ptt.nativeEvent({ session: f.session, phase: "cancelled", reason: "foreground-changed" });
    await f.ptt.begin(2, true);
    expect(f.ptt.state.phase).toBe("error");
    expect(f.native.beginVoice).toHaveBeenCalledTimes(1);
    expect(f.transcribe).not.toHaveBeenCalled();
    await f.allUp();
    await f.ptt.begin(3, true);
    expect(f.native.beginVoice).toHaveBeenCalledTimes(2);
  });
  it("treats a press received during Preparing as Cancel even if Listening wins the sample race", async () => {
    const f = await prepare();
    await f.allUp();
    let held!: (value: "held") => void;
    f.native.voiceGesture.mockImplementationOnce(() => new Promise(resolve => { held = resolve; }));
    const toggle = f.ptt.begin(2, true);
    await f.ptt.report({ type: "stream-ready", session: f.session });
    await f.ptt.report({ type: "listening", session: f.session });
    held("held");
    await toggle;
    expect(f.ptt.state.phase).toBe("cancelled");
    await f.ptt.report(f.audio());
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it.each([true, false])("blocks push-to-talk repeats across a hands-free veto (callback first %s)", async callbackFirst => {
    const f = await prepare();
    await f.allUp();
    if (callbackFirst) await f.ptt.begin(2);
    f.ptt.nativeEvent({ session: f.session, phase: "cancelled", reason: "extra-key-down" });
    const repeat = f.ptt.begin(3);
    await vi.advanceTimersByTimeAsync(301);
    await repeat;
    expect(f.native.beginVoice).toHaveBeenCalledTimes(1);
    expect(f.ptt.permissionArmed()).toBe(false);
  });
  it.each(["lock", "sleep", "shutdown", "disconnect"] as const)("ends hands-free on %s without resuming", async (event) => {
    const f = await prepare();
    await f.allUp();
    const session = f.session;
    await f.ptt.report({ type: "stream-ready", session });
    await f.ptt.report({ type: "listening", session });
    if (event === "disconnect") f.ptt.helperDisconnected();
    else f.ptt.pause(event);
    if (event === "lock" || event === "sleep") f.ptt.resume(event);
    const audio = f.audio();
    await f.ptt.report(audio);
    expect(audio.audio.every(x => !x)).toBe(true);
    expect(f.native.cancelVoice).toHaveBeenCalledWith(session);
    expect(f.voice.isActive).toBe(false);
    expect(f.native.beginVoice).toHaveBeenCalledTimes(1);
    expect(f.transcribe).not.toHaveBeenCalled();
  });
  it("rejects a helper without a session-bound latch", async () => {
    const f = fixture();
    f.prefs.voice.handsFreeShortcut = "Control+F9";
    await f.ptt.begin(1, true);
    expect(f.ptt.state.phase).toBe("error");
    expect(f.ptt.permissionArmed()).toBe(false);
  });
});

describe("deliberate transcript recovery", () => {
  it("sends no transcript in status events and reveals both versions only during review", async () => {
    const trace = vi.fn();
    const f = fixture("Improved words", undefined, trace);
    f.prefs.voice.mode = "improve";
    await f.listen();
    expect(f.ptt.reveal()).toBeNull();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.ptt.state.processed).toBe("Improved text");
    expect(JSON.stringify([trace.mock.calls, f.view.send.mock.calls, f.prefs])).not.toMatch(/Improved words|Spoken words/);
    expect(f.ptt.reveal()).toEqual({ original: "Spoken words", result: "Improved words" });
    expect(f.native.copyText).not.toHaveBeenCalled();
    expect(f.requests).toHaveLength(1);
    expect(await f.ptt.copy(true)).toBe(true);
    expect(f.native.copyText).toHaveBeenCalledWith("Spoken words");
    expect(f.ptt.reveal()).toBeNull();
    expect(await f.ptt.copy()).toBe(false);
  });
  it("never inserts a substituted original when conversion fails", async () => {
    const f = fixture();
    f.prefs.voice.autoInsert = true;
    f.prefs.voice.output = "hi";
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.ptt.state.message).toContain("translate to Hindi");
    expect(f.ptt.reveal()).toEqual({ original: "Spoken words", result: "" });
    expect(f.native.insertVoice).not.toHaveBeenCalled();
    expect(f.requests).toHaveLength(1);
    f.ptt.cancel();
    expect(f.ptt.reveal()).toBeNull();
    expect(f.native.copyText).not.toHaveBeenCalled();
  });
  it("preserves uncertain-write guidance across failed Copy and drops text on replacement", async () => {
    const f = fixture();
    f.prefs.voice.autoInsert = true;
    f.native.insertVoice.mockRejectedValueOnce(new Error("private"));
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.native.copyText).not.toHaveBeenCalled();
    f.native.copyText.mockResolvedValueOnce(false);
    expect(await f.ptt.copy()).toBe(false);
    expect(f.ptt.state.message).toContain("Check your document");
    expect(f.native.insertVoice).toHaveBeenCalledTimes(1);
    expect(f.transcribe).toHaveBeenCalledTimes(1);
    await f.allUp();
    await f.start();
    expect(f.ptt.reveal()).toBeNull();
    expect(f.ptt.state.text).toBe("");
  });
});

describe("automatic dictation", () => {
  const sentences = [
    "Hello.", "Hello, kaise hain aap?", "Aap kya kar rahe ho?", "Please send me the updated design.",
    "Kal morning mein meeting schedule kar dena.", "मेरा नाम रिया है।", "Send 12 reports by 5 PM.",
    "The meeting is on Monday, sorry, Tuesday.", "This is a test of automatic voice typing.",
    "Please review the homepage design and send me feedback.",
  ];
  for (const mode of ["original", "improve"] as const) {
    it.each(sentences)(mode + " delivers exactly once: %s", async words => {
      const f = fixture(words);
      f.transcribe.mockResolvedValue(words);
      Object.assign(f.prefs.voice, {mode, autoInsert: true});
      await f.listen();
      f.release();
      await f.ptt.report(f.audio());
      expect(f.requests).toHaveLength(mode === "original" ? 0 : 1);
      expect(f.native.insertVoice).toHaveBeenCalledExactlyOnceWith(expect.any(String), words);
      expect(f.ptt.state.phase).toBe("completed");
      expect(f.ptt.state.recovery).toBeUndefined();
      expect(f.native.copyText).not.toHaveBeenCalled();
    });
  }
  it.each(["", "Send 99 reports by 5 PM."])("falls back on invalid output %s", async answer => {
    const f = fixture(answer);
    f.transcribe.mockResolvedValue(sentences[6]);
    Object.assign(f.prefs.voice, {mode:"improve", autoInsert:true});
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.requests).toHaveLength(1);
    expect(f.native.insertVoice).toHaveBeenCalledExactlyOnceWith(expect.any(String), sentences[6]);
    expect(f.ptt.state.phase).toBe("completed");
  });
  it("ignores a late formatter after a single timed fallback", async () => {
    const f = fixture("Different words", undefined, undefined, () => new Promise(resolve => setTimeout(resolve, 15000)));
    Object.assign(f.prefs.voice, {mode:"improve", autoInsert:true});
    await f.listen();
    f.release();
    const pending = f.ptt.report(f.audio());
    await vi.advanceTimersByTimeAsync(10001);
    expect(f.native.insertVoice).toHaveBeenCalledExactlyOnceWith(expect.any(String), "Spoken words");
    await vi.advanceTimersByTimeAsync(6000);
    await pending;
    expect(f.requests).toHaveLength(1);
    expect(f.native.insertVoice).toHaveBeenCalledOnce();
  });
  it("does not substitute a different language for an explicit conversion", async () => {
    const f = fixture("");
    Object.assign(f.prefs.voice, {mode:"improve", output:"en", autoInsert:true});
    vi.spyOn(f.voice, "improve").mockResolvedValueOnce({ok:false,error:"offline",formatIssue:"plan-login"});
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.ptt.state.message).toContain("ChatGPT");
    expect(f.ptt.reveal()?.original).toBe("Spoken words");
    expect(f.native.insertVoice).not.toHaveBeenCalled();
  });
  it("retains the original after a failed fallback target check without retrying", async () => {
    const f = fixture("");
    Object.assign(f.prefs.voice, {mode:"improve", autoInsert:true});
    f.native.insertVoice.mockResolvedValue({inserted:false, reason:"target-changed"});
    await f.listen();
    f.release();
    await f.ptt.report(f.audio());
    expect(f.native.insertVoice).toHaveBeenCalledOnce();
    expect(f.ptt.reveal()?.original).toBe("Spoken words");
    expect(f.ptt.state.phase).toBe("review");
  });
});

it("retries only formatting and keeps the original outside editor delivery", async () => {
  const f = fixture();
  f.prefs.voice.mode = "improve";
  f.prefs.voice.autoInsert = false;
  vi.spyOn(f.voice, "improve").mockResolvedValueOnce({ok:false,error:"offline"});
  await f.listen();
  f.release();
  await f.ptt.report(f.audio());
  const action = {action:"format" as const, session:f.ptt.state.session, revision:1, confirmCharge:true as const};
  expect(f.ptt.reveal()?.original).toBe("Spoken words");
  expect(await f.ptt.recover(action)).toBe(true);
  expect(await f.ptt.recover(action)).toBe(false);
  expect(f.ptt.reveal()).toEqual({original:"Spoken words", result:"Improved words"});
  expect(f.transcribe).toHaveBeenCalledOnce();
  expect(f.native.insertVoice).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(300001);
  expect(f.ptt.reveal()).toBeNull();
});

describe("explicit hands-free conversion", () => {
  it("keeps one session until the next hands-free press and honors insertion consent", async () => {
    const f = fixture();
    f.prefs.voice.handsFreeShortcut = "Control+F9";
    f.prefs.voice.autoInsert = true;
    await f.listen();
    const session = f.ptt.state.session;
    expect(await f.ptt.lock("obsolete")).toBe(false);
    f.native.voiceGesture.mockResolvedValueOnce("latched");
    const first = f.ptt.lock(session);
    expect(await f.ptt.lock(session)).toBe(false);
    expect(await first).toBe(true);
    expect(f.ptt.state).toMatchObject({ session, phase: "listening", handsFree: true, locked: true });
    await f.allUp();
    f.native.voiceGesture.mockResolvedValueOnce("held").mockResolvedValueOnce("sealed");
    await f.ptt.begin(1, true);
    expect(f.ptt.state.phase).toBe("stopping");
    await f.ptt.report(f.audio());
    expect(f.ptt.state.phase).toBe("completed");
    expect(f.native.beginVoice).toHaveBeenCalledOnce();
    expect(f.transcribe).toHaveBeenCalledOnce();
    expect(f.native.insertVoice).toHaveBeenCalledOnce();
  });
  it("waits for the native release event if release won before the lock reply", async () => {
    const f = fixture();
    await f.listen();
    f.native.voiceGesture.mockResolvedValueOnce("released");
    expect(await f.ptt.lock(f.ptt.state.session)).toBe(false);
    f.release();
    expect(f.ptt.state.phase).toBe("stopping");
    expect(f.ptt.state.locked).toBeFalsy();
  });
  it("cannot revive a released clip with a late latch", async () => {
    const f = fixture();
    await f.listen();
    f.native.voiceGesture.mockResolvedValueOnce("latched");
    const pending = f.ptt.lock(f.ptt.state.session);
    f.release();
    expect(await pending).toBe(false);
    expect(f.ptt.state.phase).toBe("stopping");
    expect(f.ptt.state.locked).toBeFalsy();
  });
  it("fails closed on an ambiguous native acknowledgement", async () => {
    const f = fixture();
    await f.listen();
    f.native.voiceGesture.mockResolvedValueOnce("unknown");
    expect(await f.ptt.lock(f.ptt.state.session)).toBe(false);
    expect(f.ptt.state.phase).toBe("error");
    expect(f.transcribe).not.toHaveBeenCalled();
  });
});

it.each([false, true])("propagates the release sound preference (%s)", async (enabled) => {
  const f = fixture();
  expect(f.prefs.voice.feedbackSound).toBe(false);
  f.prefs.voice.feedbackSound = enabled;
  await f.listen();
  expect(f.ptt.state.feedbackSound).toBe(enabled);
});
