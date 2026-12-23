import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsSchema, applySettingsUpdate } from "../../src/shared/settings/settings";
import {
  MAX_VOICE_BYTES,
  VoiceAudioSchema,
  VoiceImproveSchema,
  VoiceSettingsSchema,
} from "../../src/shared/voice";
import { FileTranscriber, validateWebm } from "../../src/main/voice/transcription";
import { VoiceSession } from "../../src/main/voice/voice-session";
import type { AIProvider, GenerateRequest } from "../../src/main/ai/types";

const audio = () => {
  const a = new Uint8Array(128);
  a.set([0x1a, 0x45, 0xdf, 0xa3]);
  return a;
};
const settings = () => SettingsSchema.parse({ voice: { enabled: true } });
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
function fixture() {
  const prefs = settings();
  const requests: GenerateRequest[] = [];
  const ai: AIProvider = {
    id: "test",
    supportsVariations: true,
    async *generate(request) {
      requests.push(request);
      yield { type: "done", text: "Edited transcript" };
    },
  };
  const transcribe = vi.fn(async () => "Original thought");
  const copy = vi.fn(async () => true);
  const session = new VoiceSession(() => prefs, { transcribe }, ai, copy);
  const id = session.arm().session;
  const clip = () => ({ session: id, audio: audio(), duration: 1000 });
  return { prefs, requests, ai, transcribe, copy, session, id, clip };
}
afterEach(() => vi.useRealTimers());
describe("voice contracts and additive preferences", () => {
  it("defaults off without resetting prior settings", () => {
    const s = SettingsSchema.parse({ appearance: { theme: "light" } });
    expect(s.voice.enabled).toBe(false);
    expect(s.appearance.theme).toBe("light");
    const next = applySettingsUpdate(s, {
      path: "voice",
      value: { ...s.voice, language: "mixed", enabled: true },
    });
    expect(next.voice.language).toBe("mixed");
    expect(next.appearance).toEqual(s.appearance);
    expect(next.version).toBe(s.version);
  });
  it("rejects writing providers, unknown fields, arbitrary shortcuts and unbounded input", () => {
    expect(VoiceSettingsSchema.safeParse({ provider: "anthropic" }).success).toBe(false);
    expect(VoiceSettingsSchema.safeParse({ shortcut: "Control+Alt+Space" }).success).toBe(false);
    expect(VoiceSettingsSchema.safeParse({ apiKey: "secret" }).success).toBe(false);
    const f = fixture();
    expect(
      VoiceAudioSchema.safeParse({ ...f.clip(), audio: new Uint8Array(MAX_VOICE_BYTES + 1) }).success,
    ).toBe(false);
    expect(VoiceAudioSchema.safeParse({ ...f.clip(), duration: 0 }).success).toBe(false);
    expect(
      VoiceImproveSchema.safeParse({ session: f.id, mode: "custom", instruction: " ", output: "preserve" })
        .success,
    ).toBe(false);
    expect(
      VoiceImproveSchema.safeParse({
        session: f.id,
        mode: "custom",
        instruction: "x".repeat(2001),
        output: "preserve",
      }).success,
    ).toBe(false);
  });
});
describe("file transcription adapters", () => {
  it.each(["openai", "groq"] as const)(
    "uses a genuine %s audio endpoint and multipart file",
    async (provider) => {
      const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ text: " नमस्ते hello " })));
      const adapter = new FileTranscriber(() => "test-secret", fetcher);
      expect(
        await adapter.transcribe(
          audio(),
          VoiceSettingsSchema.parse({ provider, language: "mixed" }),
          new AbortController().signal,
        ),
      ).toBe("नमस्ते hello");
      const [url, init] = fetcher.mock.calls[0];
      expect(url).toBe(
        provider === "groq"
          ? "https://api.groq.com/openai/v1/audio/transcriptions"
          : "https://api.openai.com/v1/audio/transcriptions",
      );
      const form = init!.body as FormData;
      expect(form.get("file")).toBeInstanceOf(Blob);
      expect(form.get("language")).toBeNull();
      expect(init!.headers).toEqual({ Authorization: "Bearer test-secret" });
    },
  );
  it.each(["en", "hi"] as const)("passes an explicit %s speech hint", async (language) => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('{"text":"speech"}'));
    await new FileTranscriber(() => "k", fetcher).transcribe(
      audio(),
      VoiceSettingsSchema.parse({ language }),
      new AbortController().signal,
    );
    expect((fetcher.mock.calls[0][1]!.body as FormData).get("language")).toBe(language);
  });
  it.each([401, 403, 429, 400, 404, 413, 500])(
    "sanitizes HTTP %i without retry or raw provider data",
    async (status) => {
      const fetcher = vi.fn<typeof fetch>(async () => new Response("PRIVATE PROVIDER BODY", { status }));
      const result = new FileTranscriber(() => "k", fetcher).transcribe(
        audio(),
        VoiceSettingsSchema.parse({}),
        new AbortController().signal,
      );
      await expect(result).rejects.not.toThrow("PRIVATE");
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    "PRIVATE INVALID JSON",
    '{"text":""}',
    JSON.stringify({ text: "x".repeat(12001) }),
    "x".repeat(128001),
  ])("rejects unusable or oversized responses safely (%#)", async (body) => {
    const adapter = new FileTranscriber(
      () => "k",
      vi.fn(async () => new Response(body)),
    );
    await expect(
      adapter.transcribe(audio(), VoiceSettingsSchema.parse({}), new AbortController().signal),
    ).rejects.not.toThrow("PRIVATE");
  });
  it("sanitizes response stream failures without retry", async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new Error("PRIVATE transport details"));
            },
          }),
        ),
    );
    await expect(
      new FileTranscriber(() => "k", fetcher).transcribe(
        audio(),
        VoiceSettingsSchema.parse({}),
        new AbortController().signal,
      ),
    ).rejects.toThrow("Could not read the transcription response");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("fails before upload for missing keys or invalid audio", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(
      new FileTranscriber(() => null, fetcher).transcribe(
        audio(),
        VoiceSettingsSchema.parse({}),
        new AbortController().signal,
      ),
    ).rejects.toThrow("API key");
    expect(() => validateWebm(new Uint8Array(128))).toThrow("Invalid");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("maps offline and pre-aborted uploads without exposing network detail", async () => {
    const controller = new AbortController();
    controller.abort();
    const adapter = new FileTranscriber(
      () => "k",
      vi.fn(async () => {
        throw Error("private network path");
      }),
    );
    await expect(
      adapter.transcribe(audio(), VoiceSettingsSchema.parse({}), controller.signal),
    ).rejects.toThrow("cancelled");
  });
});
describe("main-owned voice session", () => {
  it("pins the selected transcription route at arm", async () => {
    const f = fixture();
    const before = { ...f.prefs.voice };
    f.prefs.voice.model = "changed";
    f.prefs.voice.provider = before.provider === "groq" ? "openai" : "groq";
    await f.session.transcribe(f.clip());
    expect(f.transcribe).toHaveBeenCalledWith(expect.any(Uint8Array), before, expect.any(AbortSignal));
  });
  it("requires explicit arm, keeps original and only copies on request", async () => {
    const f = fixture(),
      clip = f.clip();
    expect(f.session.permissionArmed()).toBe(true);
    expect(await f.session.transcribe(clip)).toEqual({ ok: true, text: "Original thought" });
    expect(clip.audio.every((n) => n === 0)).toBe(true);
    expect(f.copy).not.toHaveBeenCalled();
    expect(f.requests).toHaveLength(0);
    await f.session.copy("original");
    expect(f.copy).toHaveBeenCalledWith("Original thought");
    expect((await f.session.transcribe(f.clip())).ok).toBe(false);
  });
  it.each(["original", "improve", "professional", "friendly", "concise", "custom"] as const)(
    "maps %s mode through the existing writing provider and preferences",
    async (mode) => {
      const f = fixture();
      await f.session.transcribe(f.clip());
      await f.session.improve({ session: f.id, mode, instruction: "Be clear", output: "preserve" });
      expect(f.requests).toHaveLength(mode === "original" ? 0 : 1);
      if (mode !== "original") {
        expect(f.requests[0].mode).toBe(
          mode === "custom" ? "custom-instructions" : mode === "concise" ? "shorten" : mode,
        );
        expect(f.requests[0].writingStyle).toEqual(f.prefs.writingStyle);
        if (mode === "custom") expect(f.requests[0].customInstruction).toBe("Be clear");
      }
      await f.session.copy("original");
      expect(f.copy).toHaveBeenLastCalledWith("Original thought");
    },
  );
  it("requests meaning conversion for English to Roman Hindi", async () => {
    const f = fixture();
    await f.session.transcribe(f.clip());
    await f.session.improve({ session: f.id, mode: "original", instruction: "", output: "hinglish" });
    expect(f.requests[0]).toMatchObject({
      mode: "improve",
      outputLanguage: "hinglish",
      voiceTransform: "original",
    });
  });
  it("retains original on writing failure and retries without retranscription", async () => {
    const f = fixture();
    await f.session.transcribe(f.clip());
    f.ai.generate = async function* () {
      yield* [];
      throw Error("PRIVATE provider error");
    };
    const p = { session: f.id, mode: "improve" as const, instruction: "", output: "preserve" as const };
    expect(await f.session.improve(p)).toMatchObject({
      ok: false,
      error: expect.not.stringContaining("PRIVATE"),
    });
    await f.session.copy("original");
    expect(f.copy).toHaveBeenCalledWith("Original thought");
    f.ai.generate = async function* () {
      yield { type: "done", text: "Retry worked" };
    };
    expect(await f.session.improve(p)).toEqual({ ok: true, text: "Retry worked" });
    expect(f.transcribe).toHaveBeenCalledTimes(1);
  });
  it("rejects stale and concurrent clips and erases rejected bytes", async () => {
    const f = fixture(),
      wait = deferred<string>();
    f.transcribe.mockImplementation(() => wait.promise);
    const first = f.session.transcribe(f.clip()),
      rejected = f.clip();
    expect((await f.session.transcribe(rejected)).ok).toBe(false);
    expect(rejected.audio.every((n) => n === 0)).toBe(true);
    f.session.cancel();
    wait.resolve("Stale");
    expect((await first).ok).toBe(false);
    expect(await f.session.copy("result")).toBe(false);
  });
  it("rejects a first audio delivery that arrives after suspension and refocus", async () => {
    const f = fixture(), clip = f.clip();
    f.session.suspend();
    expect(f.session.permissionArmed()).toBe(false);
    expect((await f.session.transcribe(clip)).ok).toBe(false);
    expect(f.transcribe).not.toHaveBeenCalled();
    expect(clip.audio.every(byte => !byte)).toBe(true);
  });
  it("closes microphone authority when a clip enters transcription or review", async () => {
    const f = fixture();
    const request = f.session.transcribe(f.clip());
    expect(f.session.permissionArmed()).toBe(false);
    expect((await request).ok).toBe(true);
    expect(f.session.permissionArmed()).toBe(false);
  });
  it("does not let an old suspended request unlock a newer request", async () => {
    const f = fixture(),
      old = deferred<string>(),
      current = deferred<string>();
    f.transcribe.mockImplementationOnce(() => old.promise).mockImplementationOnce(() => current.promise);
    const first = f.session.transcribe(f.clip());
    f.session.suspend();
    expect((await f.session.transcribe(f.clip())).ok).toBe(false);
    expect(f.transcribe).toHaveBeenCalledOnce();
    const { session } = f.session.arm();
    const second = f.session.transcribe({ ...f.clip(), session });
    old.resolve("Stale");
    await first;
    expect((await f.session.transcribe({ ...f.clip(), session })).ok).toBe(false);
    current.resolve("Current");
    expect(await second).toEqual({ ok: true, text: "Current" });
  });
  it("expires microphone permission and aborts a timed-out request", async () => {
    vi.useFakeTimers();
    const f = fixture(),
      wait = deferred<string>();
    f.transcribe.mockImplementation(() => wait.promise);
    await vi.advanceTimersByTimeAsync(15001);
    expect(f.session.permissionArmed()).toBe(false);
    const result = f.session.transcribe(f.clip());
    await vi.advanceTimersByTimeAsync(60001);
    expect((await result).ok).toBe(false);
    wait.resolve("Late text");
    expect((await f.session.transcribe(f.clip())).ok).toBe(false);
    expect(f.transcribe).toHaveBeenCalledOnce();
  });
  it("disabling voice blocks arm and clears accessible review on cancel", async () => {
    const f = fixture();
    await f.session.transcribe(f.clip());
    f.prefs.voice.enabled = false;
    expect(() => f.session.arm()).toThrow("Enable");
    expect(await f.session.copy("original")).toBe(false);
  });
});

it("mutually excludes manual and shortcut recording and drops a suspended clip", async () => {
  const { prefs, transcribe, ai, copy } = fixture();
  const manual: VoiceSession = new VoiceSession(() => prefs, { transcribe }, ai, copy, () => shortcut.isActive);
  const shortcut: VoiceSession = new VoiceSession(() => prefs, { transcribe }, ai, copy, () => manual.isActive);
  const { session } = manual.arm();
  expect(() => shortcut.arm()).toThrow("active recording");
  expect(manual.permissionArmed()).toBe(true);
  manual.suspend();
  shortcut.arm();
  expect(() => manual.arm()).toThrow("active recording");
  const data = audio();
  expect((await manual.transcribe({ session, audio: data, duration: 500 })).ok).toBe(false);
  expect(data.every(byte => !byte)).toBe(true);
  expect(transcribe).not.toHaveBeenCalled();
  expect(shortcut.permissionArmed()).toBe(true);
  shortcut.cancel();
  expect(manual.arm().session).not.toBe(session);
});
