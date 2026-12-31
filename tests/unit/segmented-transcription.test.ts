import { formatVoice } from "../../src/main/voice/format-voice";
import { SettingsSchema } from "../../src/shared/settings/settings";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OfflineSession } from "../audio/session";
import { FileTranscriber } from "../../src/main/voice/transcription";
import { SegmentJob, budgets } from "../../src/main/voice/segment-job";
import { createVoiceDiagnostics } from "../../src/main/voice/hold-diagnostics";
import { assemble } from "../../src/main/voice/segment-results";
import { fileRoute } from "../../src/main/voice/speech-policy";
import { VoiceSettingsSchema } from "../../src/shared/voice";
import { segmentFrames, segmentBytes } from "../../src/shared/capture-policy";

const session = randomUUID();
const settings = VoiceSettingsSchema.parse({ enabled: true, language: "hi", autoInsert: true });
const groq = {
  ...settings,
  provider: "groq" as const,
  model: "whisper-large-v3-turbo",
  language: "mixed" as const,
};
const ok = (text = "one") => Response.json({ text });
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
function capture(count = 1, tail = 16000) {
  const detach = vi.fn();
  const c = new OfflineSession(session, 900, true, detach);
  const block = new Float32Array(segmentFrames).fill(0.2);
  for (let i = 0; i < count; i++)
    c.feed(session, i * segmentFrames, i === count - 1 ? block.subarray(0, tail) : block);
  c.stop(session);
  expect(detach).toHaveBeenCalledOnce();
  return c;
}
function setup(
  fetcher: typeof fetch = async () => ok(),
  options: ConstructorParameters<typeof SegmentJob>[3] = {},
  prefs = settings,
) {
  const request = vi.fn(fetcher);
  const job = new SegmentJob(session, prefs, new FileTranscriber(() => "fixture", request), options);
  return { request, job, run: (c = capture()) => job.run(() => c.claim()) };
}
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("post-stop file routing", () => {
  it("allows a complete first Smart transcript after optional provider failure", async () => {
    const { job, run } = setup(async () => ok("one"), {
      format: async (_text, _prefs, _signal, dispatch) => { dispatch(); throw Error(); },
    }, { ...settings, mode: "improve" });
    await run();
    expect(job.firstDelivery()).toBe("one");
  });
  it.each([settings, groq])("constructs one pinned $provider WAV file", async (prefs) => {
    const original = { ...prefs };
    const { job, run, request } = setup(undefined, {}, original);
    original.model = "changed";
    expect(await run()).toBe("complete");
    expect(request).toHaveBeenCalledOnce();
    const [url, init] = request.mock.calls[0];
    expect(url).toBe(
      prefs === groq
        ? "https://api.groq.com/openai/v1/audio/transcriptions"
        : "https://api.openai.com/v1/audio/transcriptions",
    );
    const form = init!.body as FormData;
    const file = form.get("file") as File;
    expect([file.type, file.name, file.size]).toEqual(["audio/wav", "voice.wav", 32044]);
    expect(await file.slice(0, 4).text()).toBe("RIFF");
    expect(form.get("model")).toBe(prefs.model);
    expect(form.get("language")).toBe(prefs === groq ? null : "hi");
    expect(form.has("prompt")).toBe(false);
    expect(job.accounting).toMatchObject({
      submitted: 1,
      submittedMs: 1000,
      minimumAccountedMs: prefs === groq ? 10000 : 1000,
    });
  });
  it("keeps live WebM and rejects invalid capabilities", () => {
    expect(fileRoute(settings, "audio/webm", 120000, 999)).toBe("single");
    expect(() => fileRoute(settings, "audio/webm", 130000, 999)).toThrow();
    expect(() => fileRoute(settings, "audio/mp3", 600, 99)).toThrow();
    expect(() => fileRoute(settings, "audio/wav", 60000, segmentBytes + 1)).toThrow();
    expect(() => setup(undefined, {}, { ...groq, model: settings.model })).toThrow();
    expect(() => setup(undefined, {}, { ...settings, enabled: false })).toThrow();
    expect(() => setup(undefined, { workers: 3 })).toThrow();
  });
  it("rejects an invalid tail before the first dispatch", async () => {
    const batch = capture(2).claim();
    batch.files[1].audio[0] = 0;
    const { job, request } = setup();
    await expect(job.run(() => batch)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
  it("rejects overflow, stale, capacity and unfinished sessions", async () => {
    const c = new OfflineSession(session, 900, true, () => {});
    const { run, request } = setup();
    await expect(run(c)).rejects.toThrow();
    c.cancel();
    await expect(setup().run(c)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    for (const changes of [
      { session: randomUUID() },
      { reason: "capacity" },
      { reason: "duration" },
      { files: Array(16).fill(null) },
    ]) {
      const batch = capture().claim();
      const test = setup();
      await expect(test.job.run(() => ({ ...batch, ...changes }))).rejects.toThrow();
      expect(test.request).not.toHaveBeenCalled();
    }
  });
  it("marks tiny Groq tail missing without sending that file", async () => {
    const { run, job } = setup(undefined, {}, groq);
    expect(await run(capture(2, 100))).toBe("partial");
    expect(job.read()?.ordered[1]).toMatchObject({ failure: "too-short", dispatch: "unsent" });
  });
  it.each([
    [401, "authentication"],
    [403, "authentication"],
    [429, "rate-limit"],
    [503, "provider"],
  ] as const)("blocks queue on %i", async (status, failure) => {
    const { run, job, request } = setup(
      async () => new Response("private", { status, headers: { "Retry-After": "31" } }),
    );
    expect(await run(capture(2))).toBe("failed");
    expect(request).toHaveBeenCalledOnce();
    expect(job.read()?.ordered[0]).toMatchObject({
      failure,
      retryAfterSeconds: status === 429 ? 31 : undefined,
    });
    expect(job.read()?.ordered[1]).toMatchObject({ dispatch: "unsent" });
  });
  it.each([
    ["{", "invalid-response"],
    ["{}", "invalid-response"],
    ['{"text":" "}', "empty"],
    ['{"text":"x","incomplete":true}', "incomplete"],
    ['{"text":"x","status":"incomplete"}', "incomplete"],
    ['{"text":"x","error":{}}', "invalid-response"],
    ['{"text":"x","finish_reason":"length"}', "incomplete"],
  ])("rejects %s", async (body, failure) => {
    const { job, run } = setup(async () => new Response(body));
    expect(await run()).toBe("failed");
    expect(job.read()?.ordered[0]).toMatchObject({ failure, dispatch: "uncertain", retry: "review-billing" });
  });
});

describe("scheduling", () => {
  it.each([1, 2, 5, 10, 15])("processes %i segments once and releases ownership", async (count) => {
    const c = capture(count, segmentFrames);
    const { job, request, run } = setup();
    const held = c.read()[0].audio;
    const running = run(c);
    await expect(run(c)).rejects.toThrow();
    expect(await running).toBe("complete");
    expect(held.byteLength).toBe(0);
    expect(() => c.claim()).toThrow();
    expect(request).toHaveBeenCalledTimes(count);
    expect(job.read()?.ordered.map((r) => r?.sequence)).toEqual(Array.from({ length: count }, (_, i) => i));
    await vi.advanceTimersByTimeAsync(budgets.review);
    expect(job.read()).toBeUndefined();
  });
  it.each([1, 2])("compares %i workers under identical latencies", async (workers) => {
    let active = 0,
      peak = 0,
      index = 0;
    const { run, job } = setup(
      async () => {
        const i = index++;
        peak = Math.max(peak, ++active);
        await sleep([300, 100, 100, 100, 100][i]);
        active--;
        return ok(String(i));
      },
      { workers },
    );
    const task = run(capture(5));
    const elapsed = workers === 1 ? 700 : 400;
    await vi.advanceTimersByTimeAsync(elapsed - 1);
    expect(job.read()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(await task).toBe("complete");
    expect(peak).toBe(workers);
    expect(job.read()?.original).toBe("0 1 2 3 4");
  });
  it("aborts in flight, drops late text and blocks queued uploads", async () => {
    const { job, run, request } = setup(async () => {
      await sleep(1000);
      return ok("late");
    });
    const task = run(capture(5));
    job.cancel();
    expect(await task).toBe("cancelled");
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(job.read()).toBeUndefined();
    expect(job.accounting).toMatchObject({ submitted: 1, uncertain: 1, unsent: 4 });
  });
  it("does not retry after uncertain timeout", async () => {
    const { job, run } = setup(async () => {
      await sleep(80000);
      return ok();
    });
    const task = run(capture(2));
    await vi.advanceTimersByTimeAsync(60000);
    expect(await task).toBe("failed");
    expect(job.read()?.ordered[0]).toMatchObject({ failure: "timeout", dispatch: "uncertain" });
    expect(job.accounting.submitted).toBe(1);
  });
  it.each([55000, 49000])("bounds queue and total at %i per request", async (ms) => {
    const { run, job } = setup(async () => {
      await sleep(ms);
      return ok();
    });
    const task = run(capture(10));
    await vi.advanceTimersByTimeAsync(budgets.total);
    expect(await task).toBe("partial");
    expect(job.accounting.submitted).toBe(ms === 55000 ? 4 : 5);
    expect(job.read()?.ordered[4]).toMatchObject({
      failure: "deadline",
      dispatch: ms === 55000 ? "unsent" : "uncertain",
    });
    expect(job.read()?.delivery).toBe("review-only");
  });
  it("cancels assembly before formatting", async () => {
    const format = vi.fn();
    const { run, job } = setup(
      undefined,
      {
        format,
        show: (s) => {
          if (s.message.startsWith("Assembling")) job.cancel();
        },
      },
      { ...settings, mode: "improve" },
    );
    expect(await run()).toBe("cancelled");
    expect(format).not.toHaveBeenCalled();
    expect(job.read()).toBeUndefined();
  });
  it.each(["ok", "partial", "slow", "error"])("formats once only when complete (%s)", async (kind) => {
    let i = 0;
    const { job, run } = setup(
      async () => ok(++i === 2 && kind === "partial" ? "" : "yes"),
      {
        format: async (text, _prefs, _signal, dispatch) => {
          dispatch();
          expect(text).toBe("yes yes yes");
          if (kind === "slow") await sleep(23000);
          if (kind === "error") throw new Error();
          return "formatted";
        },
      },
      { ...settings, mode: "improve" },
    );
    const task = run(capture(3));
    await vi.advanceTimersByTimeAsync(budgets.format);
    await task;
    expect(job.accounting.formatRequests).toBe(kind === "partial" ? 0 : 1);
    expect(job.read()?.formatted).toBe(kind === "ok" ? "formatted" : undefined);
    expect(job.read()?.original).toBe(kind === "partial" ? "yes\n\nyes" : "yes yes yes");
  });
  it("emits bounded diagnostics and actual overlay counts without content", async () => {
    const dir = mkdtempSync(join(tmpdir(), "speech-test-"));
    try {
      const id = session.replaceAll("-", "");
      const trace = createVoiceDiagnostics(
        { TYPEEASE_VOICE_DIAGNOSTICS: "1", TYPEEASE_VOICE_DIAGNOSTIC_RUN: id },
        { packaged: false, fixture: true, electron: "test" },
        dir,
      );
      const show = vi.fn();
      const { run } = setup(async () => ok("private words"), { trace, show });
      await run(capture(2));
      trace?.("batch-start", "private words", { model: "secret-model", provider: "groq" });
      const log = readFileSync(join(dir, "typeease-voice-" + id + ".jsonl"), "utf8");
      expect(log).not.toMatch(/private words|secret-model|Bearer|RIFF/);
      expect(log).toContain(settings.model);
      expect(log).toContain('"completed":2');
      expect(show).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Transcribing segment 2 of 2 · 1 complete" }),
      );
      expect(show.mock.calls.at(-1)?.[0].phase).toBe("review");
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

function result(sequence: number, text: string) {
  return {
    version: 1,
    session,
    id: session + "/" + sequence,
    sequence,
    provider: settings.provider,
    model: settings.model,
    language: settings.language,
    requestMs: 20,
    status: "complete",
    dispatch: "confirmed",
    retry: "never",
    text,
  };
}
it.each([
  ["go", "go now", "go go now"],
  ["नेहा", "को भेजें।", "नेहा को भेजें।"],
  ["Please send", "कल सुबह", "Please send कल सुबह"],
  ["Riya deploy", "karo 🚀", "Riya deploy karo 🚀"],
  ["TypeScript", ", then GitHub.", "TypeScript, then GitHub."],
  ["trans", "cription", "trans cription"],
  ["12", "May 2026", "12 May 2026"],
  ["https://exam", "ple.org", "https://exam ple.org"],
])("preserves uncertain boundaries %s", (a, b, expected) => {
  expect(assemble(session, settings, 2, [result(1, b), result(0, a)])).toMatchObject({
    original: expected,
    status: "complete",
    boundariesUnverified: true,
  });
});
it("rejects duplicates, empty text and stale identities and reports gaps", () => {
  const a = result(0, "hello");
  for (const rows of [
    [a, a],
    [{ ...a, session: randomUUID() }],
    [{ ...a, model: "wrong" }],
    [result(0, " ")],
    [result(2, "tail")],
    [{ ...a, version: 2 }],
  ]) {
    expect(() => assemble(session, settings, 2, rows)).toThrow();
  }
  expect(assemble(session, settings, 2, [a])).toMatchObject({ missing: [1], status: "partial" });
});

it("offers explicit scoped Copy after target expiry and rejects dismissed review", async () => {
  const copyText = vi.fn(async () => true);
  const { job, run } = setup(
    async () => {
      await sleep(48000);
      return ok();
    },
    { copyText },
  );
  const task = run(capture(3));
  await vi.advanceTimersByTimeAsync(144000);
  expect(await task).toBe("complete");
  expect(copyText).not.toHaveBeenCalled();
  expect(await job.copy(randomUUID(), "original")).toBe(false);
  expect(await job.copy(session, "original")).toBe(true);
  job.dismiss();
  expect(await job.copy(session, "original")).toBe(false);
  expect(copyText).toHaveBeenCalledOnce();
});
it("rejects partial HTTP content even with valid text", async () => {
  const { job, run } = setup(async () => Response.json({ text: "fragment" }, { status: 206 }));
  expect(await run()).toBe("failed");
  expect(job.read()?.ordered[0]).toMatchObject({ failure: "incomplete" });
});
it("leaves a silent middle segment unresolved and preserves both sides", async () => {
  let i = 0;
  const { job, run } = setup(async () => ok(["hello", "  ", "hello"][i++]));
  expect(await run(capture(3))).toBe("partial");
  expect(job.read()).toMatchObject({ missing: [1], original: "hello\n\nhello" });
});
it("cancels before claim without submitting", async () => {
  const { job, run, request } = setup();
  job.cancel();
  await expect(run()).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});

it("passes the whole original through the existing writing policy", async () => {
  const inputs: string[] = [];
  const { job, run } = setup(
    undefined,
    {
      format: (text, prefs, signal, dispatch) =>
        formatVoice(
          text,
          prefs,
          signal,
          {
            id: "fixture",
            supportsVariations: false,
            async *generate(request) {
              inputs.push(request.text);
              yield { type: "done", text: "Edited transcript" };
            },
          },
          SettingsSchema.parse({}).writingStyle,
          dispatch,
        ),
    },
    { ...settings, mode: "professional" },
  );
  expect(await run(capture(2))).toBe("complete");
  expect(inputs).toEqual(["one one"]);
  expect(job.read()).toMatchObject({ original: "one one", formatted: "Edited transcript" });
});
