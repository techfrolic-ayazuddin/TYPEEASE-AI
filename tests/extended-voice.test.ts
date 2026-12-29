import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, SettingsSchema, applySettingsUpdate } from "../src/shared/settings/settings";
import { VoiceSettingsSchema } from "../src/shared/voice";
import { PttController, type PttNative } from "../src/main/voice/ptt-controller";
import { VoiceSession } from "../src/main/voice/voice-session";
import { FileTranscriber } from "../src/main/voice/transcription";
import { PcmCapture } from "../src/renderer/main/voice/pcm-capture";
import { captureFaults, rate } from "../src/shared/capture-policy";
import { PttEventSchema } from "../src/shared/voice-ptt";

const rect = { x: 0, y: 0, width: 800, height: 600 };
function setup(
  minutes: 2 | 5 | 10 | 15 = 15,
  response: (n: number) => Promise<Response> = async (n) => Response.json({ text: "clip" + n }),
  generate?: import("../src/main/ai/types").AIProvider["generate"],
) {
  const prefs = structuredClone(DEFAULT_SETTINGS);
  Object.assign(prefs.voice, { enabled: true, minutes, handsFreeShortcut: "Control+F9", autoInsert: true });
  let down = true,
    latched = false,
    count = 0;
  const send = vi.fn(() => response(++count));
  const copy = vi.fn(async (_text: string) => true);
  const voice = new VoiceSession(
    () => prefs,
    new FileTranscriber(() => "synthetic", send),
    {
      id: "mock",
      supportsVariations: false,
      generate: generate ?? (() => {
        throw Error("No formatting");
      }),
    },
    copy,
  );
  const native: PttNative = {
    voiceGesture: async (_key, id, seal, lock) => {
      if (lock !== undefined) latched = true;
      return seal ? "sealed" : !id ? (down ? "held" : "released") : latched ? "latched" : "held";
    },
    beginVoice: vi.fn(
      async (_id: string, _shortcut: string, _insert: boolean, _trace?: boolean, hf?: boolean) => {
        latched = !!hf;
        return { ok: true, insertable: true, reason: "verified", rect };
      },
    ),
    insertVoice: vi.fn(async () => {
      throw Error("No insertion");
    }),
    cancelVoice: vi.fn(async () => {}),
    copyText: copy,
  };
  const host = new PttController(
    voice,
    native,
    () => prefs,
    () => true,
    { show: () => true, hide: () => {}, send: () => {} },
  );
  const start = async (mode: "hold" | "manual" | "toggle" = "hold") => {
    const arming = mode === "manual" ? host.manual(rect) : host.begin(1, mode === "toggle");
    await vi.advanceTimersByTimeAsync(350);
    await arming;
    const { session } = host.state;
    expect(host.permissionArmed()).toBe(true);
    expect(await host.report({ session, type: "stream-ready" })).toBe(true);
    expect(await host.report({ session, type: "listening" })).toBe(true);
    return session;
  };
  const release = () => {
    down = false;
    host.nativeEvent({ session: host.state.session, phase: "released", reason: "released" });
  };
  const deliver = async (seconds: number, corrupt = false) => {
    const { session } = host.state;
    const capture = new PcmCapture(session, minutes * 60);
    const block = new Float32Array(rate).fill(0.5);
    for (let i = 0; i < seconds; i++) capture.write(i * rate, block);
    const files = capture.stop();
    if (corrupt) files[0].audio[0] = 0;
    for (const file of files) if (!(await host.report({ session, type: "segment", file }))) return false;
    return host.report({ session, type: "finalized", stopFrame: rate * seconds });
  };
  return {
    host,
    voice,
    native,
    prefs,
    copy,
    send,
    start,
    release,
    deliver,
    down: (value: boolean) => {
      down = value;
    },
  };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
describe("live extended dictation", () => {
  it.each(["foreground", "disconnect"])("keeps the transcript after %s loss during processing", async (loss) => {
    const f = setup(15, async n => {
      if (loss === "disconnect") f.host.helperDisconnected();
      else f.host.nativeEvent({session:f.host.state.session,phase:"cancelled",reason:"foreground-changed"});
      return Response.json({text:"clip"+n});
    });
    const session = await f.start("toggle");
    await f.host.stop(session);
    await f.deliver(180);
    expect(f.native.insertVoice).not.toHaveBeenCalled();
    expect(f.host.reveal()?.original).toBe("clip1 clip2 clip3");
  });

  it.each([50, 500, 2000, 4000, 4001, 8000, 15000, 25000])("preserves %i units across four minutes", async length => {
    const parts = ["alpha", "beta", "gamma", "delta"].map((word, i) =>
      word.padEnd(Math.floor((length-3)/4) + (i < (length-3)%4 ? 1 : 0), String(i)));
    const text = parts.join(" ");
    expect(text.length).toBe(length);
    const f = setup(5, async n => Response.json({text:parts[n-1]}));
    f.native.insertVoice = vi.fn(async () => ({inserted:true, reason:"inserted"}));
    const id = await f.start();
    await vi.advanceTimersByTimeAsync(240000);
    f.release();
    await f.deliver(240);
    if (length <= 12000) expect(f.native.insertVoice).toHaveBeenCalledExactlyOnceWith(id, text);
    else {
      expect(f.native.insertVoice).not.toHaveBeenCalled();
      expect(f.host.reveal()?.original).toBe(text);
    }
  });

  it("retains a subsecond clock discrepancy for review", async () => {
    const f = setup();
    await f.start();
    await vi.advanceTimersByTimeAsync(180800);
    f.release();
    await f.deliver(180);
    expect(f.native.insertVoice).not.toHaveBeenCalled();
    expect(f.host.reveal()?.original).toBe("clip1 clip2 clip3");
  });

  it("keeps the entire result after a native capacity veto without retry", async () => {
    const f = setup();
    f.native.insertVoice = vi.fn(async () => ({inserted:false, reason:"editor-limits"}));
    await f.start();
    f.release();
    await f.deliver(180);
    expect(f.native.insertVoice).toHaveBeenCalledTimes(1);
    expect(f.host.state.message).toContain("cannot take the full text");
    expect(f.host.reveal()?.original).toBe("clip1 clip2 clip3");
  });

  it("formats four minutes over 4000 characters once before delivery", async()=>{
    const clock = (await import("node:perf_hooks")).performance;
    let stopAt = 0, resultAt = 0, insertAt = 0;
    const parts=Array.from({length:4},(_,i)=>("Section "+i+" we reviewed github changes and discussed next steps. ").repeat(20).trim());
    const generate=vi.fn<import("../src/main/ai/types").AIProvider["generate"]>(async function*(req){
      resultAt = clock.now();
      yield {type:"done" as const,text:req.text};
    });
    const f=setup(5,async n=>Response.json({text:parts[n-1]}),generate);
    f.prefs.voice.mode="improve";
    f.native.insertVoice=vi.fn(async()=>{ insertAt = clock.now(); return {inserted:true,reason:"inserted"}; });
    const id=await f.start();
    await vi.advanceTimersByTimeAsync(240000);
    stopAt = clock.now();
    f.release();
    await f.deliver(240);
    console.info("Mock ms from release to insert, from formatting response to insert", insertAt-stopAt, insertAt-resultAt);
    expect(f.send).toHaveBeenCalledTimes(4);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(f.native.insertVoice).toHaveBeenCalledExactlyOnceWith(id,parts.join(" ").replaceAll("github","GitHub"));
  });
  it("migrates an old voice profile without opting in or dropping its preferences", () => {
    const old = SettingsSchema.parse({
      voice: { enabled: true, language: "hi", provider: "groq", model: "whisper-large-v3-turbo" },
    });
    expect(old.voice).toMatchObject({ minutes: 2, spokenCommands: false, enabled: true, language: "hi", provider: "groq" });
    for (const minutes of [2, 5, 10, 15] as const) {
      const value = { ...old.voice, minutes };
      expect(
        SettingsSchema.parse(JSON.parse(JSON.stringify(applySettingsUpdate(old, { path: "voice", value }))))
          .voice,
      ).toEqual(value);
    }
    expect(VoiceSettingsSchema.safeParse({ minutes: 16 }).success).toBe(false);
  });
  it("rejects a custom model before microphone access in extended mode", async () => {
    const { host, prefs, send } = setup();
    prefs.voice.model = "unsupported";
    const pending = host.begin();
    await vi.advanceTimersByTimeAsync(350);
    await pending;
    expect(host.state.phase).toBe("error");
    expect(host.state.message).toContain("supported transcription model");
    expect(host.permissionArmed()).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it("keeps the short protocol and existing insertion preference", async () => {
    const { start, native, host } = setup(2);
    const session = await start();
    expect(native.beginVoice).toHaveBeenCalledWith(session, "Control+Space", true);
    await vi.advanceTimersByTimeAsync(123000);
    expect(host.state.phase).toBe("error");
  });
  for(const mode of ["hold","toggle"] as const) {
    it.each([10,60,119,120,121,180,240,300,600,900])(mode+" delivers one verified complete transcript at %i seconds",async seconds=>{
      const {host,start,native,release,deliver,send}=setup();
      native.insertVoice=vi.fn(async()=>({inserted:true,reason:"inserted"}));
      const session=await start(mode);
      await vi.advanceTimersByTimeAsync(seconds*1000);
      if(mode==="toggle") await host.stop(session);
      else release();
      await deliver(seconds);
      const n=Math.ceil(seconds/60);
      expect(send).toHaveBeenCalledTimes(n);
      expect(native.insertVoice).toHaveBeenCalledExactlyOnceWith(session,Array.from({length:n},(_,i)=>"clip"+(i+1)).join(" "));
      expect(host.state.phase).toBe("completed");
    });
  }
  it.each([30, 60, 120, 121, 300, 600, 899, 900])(
    "holds for %i seconds and releases once",
    async (seconds) => {
      const { host, start, release, deliver, native, send, voice, prefs } = setup();
      prefs.voice.autoInsert=false;
      const session = await start();
      expect(native.beginVoice).toHaveBeenCalledWith(session, "Control+Space", false, false, false, 15);
      await vi.advanceTimersByTimeAsync(seconds * 1000);
      await host.begin();
      expect(native.beginVoice).toHaveBeenCalledTimes(1);
      expect(host.state.phase).toBe("listening");
      expect(send).not.toHaveBeenCalled();
      release();
      release();
      expect(host.state.phase).toBe("stopping");
      await deliver(seconds);
      const n = Math.ceil(seconds / 60);
      expect(send).toHaveBeenCalledTimes(n);
      expect(host.reveal()?.original).toBe(Array.from({ length: n }, (_, i) => "clip" + (i + 1)).join(" "));
      expect(native.insertVoice).not.toHaveBeenCalled();
      await host.report({ session, type: "finalized", stopFrame: seconds * rate });
      await host.begin();
      expect(send).toHaveBeenCalledTimes(n);
      expect(host.state.phase).toBe("review");
      await vi.advanceTimersByTimeAsync(300001);
      expect(host.reveal()).toBeNull();
      expect(voice.isActive).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    },
  );
  it.each([5, 10, 15] as const)("uses the %i minute fallback after lock", async (m) => {
    const { host, start, deliver, down } = setup(m);
    const session = await start();
    expect(await host.lock(session)).toBe(true);
    down(false);
    await vi.advanceTimersByTimeAsync(m * 60000);
    expect(host.state.phase).toBe("listening");
    await vi.advanceTimersByTimeAsync(1000);
    expect(host.state.phase).toBe("stopping");
    await host.stop(session);
    await deliver(m * 60);
    expect(host.state.message).toMatch(/limit reached/i);
    host.cancel();
  });
  it("requires all keys up to stop hands-free after ten minutes", async () => {
    const { start, down, host, deliver, send } = setup();
    await start("toggle");
    await host.begin(2, true);
    expect(host.state.phase).toBe("listening");
    down(false);
    await vi.advanceTimersByTimeAsync(600000);
    down(true);
    await host.begin(3, true);
    expect(host.state.phase).toBe("stopping");
    await deliver(600);
    expect(send).toHaveBeenCalledTimes(10);
    host.cancel();
  });
  it("stops a manual recording on blur without contacting the helper or a provider", async () => {
    const { start, host, native, send } = setup();
    const session = await start("manual");
    expect(native.beginVoice).not.toHaveBeenCalled();
    host.manualBlur();
    await host.stop(session);
    expect(host.state.phase).toBe("stopping");
    expect(send).not.toHaveBeenCalled();
    host.cancel();
    expect(host.state.phase).toBe("cancelled");
  });
  it.each([
    "ended",
    "recording",
    "muted",
    "device",
    "helper",
    "shutdown",
    "target",
    "renderer",
    "escape",
  ] as const)("rejects late finalization after %s", async (fault) => {
    const { host, start, send, voice } = setup();
    const session = await start("toggle");
    await vi.advanceTimersByTimeAsync(150000);
    if (fault === "helper") host.helperDisconnected();
    else if (fault === "shutdown") host.pause("shutdown");
    else if (fault === "renderer") host.cancel(false, "", "process-gone");
    else if (fault === "target" || fault === "escape")
      host.nativeEvent({
        session,
        phase: "cancelled",
        reason: fault === "target" ? "target-changed" : "hands-free-discard",
      });
    else await host.report({ session, type: "error", reason: fault });
    await host.report({ session, type: "finalized", stopFrame: 1 });
    expect(voice.isActive).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it.each(captureFaults)("a recorder fault (%s) never uploads, inserts or keeps a partial recording", async (fault) => {
    const { host, start, release, send, native, voice, copy, down } = setup();
    const session = await start();
    await vi.advanceTimersByTimeAsync(90000);
    release();
    // One verified minute was already handed over when the recorder failed.
    const capture = new PcmCapture(session, 900);
    const block = new Float32Array(rate).fill(0.5);
    for (let i = 0; i < 90; i++) capture.write(i * rate, block);
    const [first] = capture.stop();
    expect(await host.report({ session, type: "segment", file: first })).toBe(true);
    await host.report({ session, type: "error", reason: "recording", fault });
    expect(host.state.phase).toBe("error");
    expect(host.state.recovery).toBeUndefined();
    expect(host.reveal()).toBeNull();
    expect(voice.isActive).toBe(false);
    expect(await host.report({ session, type: "finalized", stopFrame: 90 * rate })).toBeFalsy();
    await vi.advanceTimersByTimeAsync(10000);
    expect(send).not.toHaveBeenCalled();
    expect(native.insertVoice).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
    expect(first.audio.every((byte) => byte === 0)).toBe(true);
    // The next hold starts normally.
    down(true);
    expect(await start("manual")).not.toBe(session);
    host.cancel();
  });
  it("accepts only fixed fault codes from the voice window", () => {
    const event = { type: "error", session: "12345678-1234-4234-8234-123456789abc", reason: "recording" };
    expect(PttEventSchema.safeParse({ ...event, fault: "gap" }).success).toBe(true);
    for (const extra of [{ fault: "C:/Users/someone" }, { fault: "gap", message: "text" }, { locations: [":1:2"] }])
      expect(PttEventSchema.safeParse({ ...event, ...extra }).success).toBe(false);
  });
  it("warns when the clock reaches the limit with materially fewer samples", async () => {
    const { host, start, deliver } = setup(5);
    await start("manual");
    await vi.advanceTimersByTimeAsync(301000);
    await deliver(280);
    expect(host.state.message).toContain("Check for missing words");
    expect(host.reveal()?.original).toContain("clip5");
    host.cancel();
  });
  it("recovers only missing sections through a live controller", async () => {
    const { host, start, deliver, release, send } = setup(15, async (n) =>
      Response.json([4, 11].includes(n) ? { incomplete: true } : { text: "clip" + n }),
    );
    const session = await start();
    release();
    await deliver(900);
    const review = host.state.recovery!;
    expect(review.gaps.map((g) => g.sequence)).toEqual([3, 10]);
    await host.begin();
    expect(host.state.session).toBe(session);
    expect(send).toHaveBeenCalledTimes(15);
    const retry = { session, revision: review.revision, action: "retry" as const, confirmCharge: false };
    expect(await host.recover(retry)).toBe(false);
    expect(await host.recover({ ...retry, confirmCharge: true })).toBe(true);
    expect(send).toHaveBeenCalledTimes(17);
    expect(host.state.recovery?.gaps).toEqual([]);
    expect(host.reveal()?.original).toContain("clip3 clip16 clip5");
    host.cancel();
  });
  it("clears malformed audio before any dispatch", async () => {
    const { host, start, release, deliver, send } = setup();
    await start();
    release();
    expect(await deliver(61, true)).toBe(false);
    expect(host.state.phase).toBe("error");
    expect(send).not.toHaveBeenCalled();
  });
  it("aborts both workers and prevents queued uploads on cancellation", async () => {
    const { host, start, release, deliver, send } = setup(5, () => new Promise(() => {}));
    await start();
    release();
    const done = deliver(180);
    await vi.advanceTimersByTimeAsync(20);
    expect(send).toHaveBeenCalledTimes(2);
    host.cancel(false, "", "overlay-cancel");
    await done;
    expect(send).toHaveBeenCalledTimes(2);
    expect(host.reveal()).toBeNull();
  });
  it("expires after eight slow request waves and lets a fresh hold start without old audio", async () => {
    const { host, start, deliver, send } = setup(15, async (n) => {
      await new Promise((resolve) => setTimeout(resolve, 50000));
      return Response.json({ text: "part" + n });
    });
    const session = await start("manual");
    await vi.advanceTimersByTimeAsync(900000);
    await host.stop(session);
    const done = deliver(900);
    await vi.advanceTimersByTimeAsync(401000);
    await done;
    expect(send).toHaveBeenCalledTimes(15);
    expect(host.reveal()?.original).toContain("part14 part15");
    await vi.advanceTimersByTimeAsync(300001);
    expect(host.reveal()).toBeNull();
    const fresh = await start("hold");
    expect(fresh).not.toBe(session);
    expect(host.state.phase).toBe("listening");
    expect(host.state.recovery).toBeUndefined();
    expect(await host.report({ session, type: "error", reason: "recording" })).toBeUndefined();
    expect(host.state.session).toBe(fresh);
    expect(host.state.phase).toBe("listening");
    expect(send).toHaveBeenCalledTimes(15);
    host.cancel();
  });
  it("keeps repeated words and multilingual boundary tokens in recording order", async () => {
    const lines = [
      "Neha, please please",
      "please send ₹500 on 12 May.",
      "कल भेजें, आज नहीं।",
      "Riya ko mail karo",
      "user@example.org https://example.org/a?x=2",
    ];
    const { host, start, deliver } = setup(5, async (n) => Response.json({ text: lines[n - 1] }));
    const session = await start("manual");
    await host.stop(session);
    await deliver(300);
    expect(host.reveal()?.original).toEqual(lines.join(" "));
    host.cancel();
  });
  it("preserves the full transcript for explicit Copy past both old limits", async () => {
    const { host, start, deliver, copy, prefs } = setup(15, async () =>
      Response.json({ text: "a".repeat(12000) }),
    );
    prefs.voice.mode = "improve";
    const session = await start("manual");
    await host.stop(session);
    await deliver(900);
    expect(host.reveal()?.original).toHaveLength(180014);
    expect(await host.copy()).toBe(true);
    expect(copy.mock.calls[0][0]).toHaveLength(180014);
    expect(host.reveal()).toBeNull();
  });
});
