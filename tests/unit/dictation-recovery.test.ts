import { randomUUID } from "node:crypto";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { OfflineSession } from "../audio/session";
import { SegmentJob, budgets } from "../../src/main/voice/segment-job";
import { RecoveryOverlay } from "../../src/main/voice/recovery-overlay";
import { FileTranscriber } from "../../src/main/voice/transcription";
import { VoiceSettingsSchema } from "../../src/shared/voice";
import { segmentFrames, rate } from "../../src/shared/capture-policy";
const session = randomUUID();
const settings = VoiceSettingsSchema.parse({ enabled: true, autoInsert: true });
const block = new Float32Array(segmentFrames).fill(0.2);
function capture(seconds = 900, frames = seconds * rate) {
  const c = new OfflineSession(session, seconds, true, () => {});
  for (let i = 0; i < frames; i += segmentFrames)
    c.feed(session, i, block.subarray(0, Math.min(segmentFrames, frames - i)));
  c.stop(session);
  return () => c.claim();
}
const ok = (text = "done") => Response.json({ text });
const setup = (
  fetcher: typeof fetch,
  options: ConstructorParameters<typeof SegmentJob>[3] = {},
  prefs = settings,
) => {
  const request = vi.fn(fetcher);
  const job = new SegmentJob(session, prefs, new FileTranscriber(() => "fixture", request), options);
  const retry = (sequence?: number, confirmCharge = true) => ({
    action: "retry",
    session,
    revision: job.view!.revision,
    sequence,
    confirmCharge,
  });
  return { job, request, retry };
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
});
afterEach(() => {
  vi.useRealTimers();
});
it("releases all buffers and timers across 30 recovery cycles", async () => {
  for (let i = 0; i < 30; i++) {
    let first = true;
    const { job, retry, request } = setup(async () => {
      const response = ok(first ? "" : "recovered");
      first = false;
      return response;
    });
    await job.run(capture(60));
    expect(await job.recover(retry())).toBe(true);
    expect(job.read()?.status).toBe("complete");
    expect(request).toHaveBeenCalledTimes(2);
    job.dismiss();
    expect(job.retainedBytes).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  }
});
it.each([30, 60, 120, 300, 600, 900])("recovers a %i second capture through review", async (seconds) => {
  let count = 0;
  const { job, retry, request } = setup(async () => ok(count++ ? "yes" : ""));
  await job.run(capture(seconds));
  expect(job.view?.gaps.map((g) => g.sequence)).toEqual([0]);
  expect(await job.recover(retry())).toBe(true);
  expect(job.read()?.status).toBe("complete");
  expect(request).toHaveBeenCalledTimes(Math.ceil(seconds / 60) + 1);
  job.dismiss();
  expect(job.retainedBytes).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});
it.each(
  [[], [0], [7], [14], [5, 6, 7], Array.from({ length: 15 }, (_, i) => i)].map((missing) => ({ missing })),
)("preserves successes for $missing", async ({ missing }) => {
  let i = 0;
  const { job, request } = setup(async () => ok(missing.includes(i++) ? "" : "kept"));
  await job.run(capture());
  expect(job.read()?.missing).toEqual(missing);
  expect(job.segments.filter((x) => x.status === "completed")).toHaveLength(15 - missing.length);
  expect(request).toHaveBeenCalledTimes(15);
  job.cancel();
});
it("recovers exactly 4 and 11 after explicit confirmation, with no insertion", async () => {
  const order: number[] = [];
  const parts = Array.from(
    { length: 15 },
    (_, i) => ["हाँ yes", "yes Neha 12", "https://example.org/x"][i] ?? "word" + i,
  );
  const copyText = vi.fn(async () => true);
  const format = vi.fn();
  const { job, request, retry } = setup(
    async () => {
      const i = order.at(-1)!;
      return ok(order.length <= 15 && [3, 10].includes(i) ? "" : parts[i]);
    },
    {
      workers: 1,
      copyText,
      format,
      trace: (step, _, data) => {
        if (step === "segment-dispatch") order.push(data!.sequence!);
      },
    },
  );
  expect(await job.run(capture())).toBe("partial");
  expect(job.read()?.delivery).toBe("review-only");
  expect(job.read()?.missing).toEqual([3, 10]);
  expect(job.segments.filter((s) => s.status === "completed")).toHaveLength(13);
  expect(job.retainedBytes).toBe(3840088);
  expect(request).toHaveBeenCalledTimes(15);
  expect(await job.copy(session, "original")).toBe(true);
  expect(copyText.mock.calls[0]).toEqual([
    expect.stringContaining("[Missing audio transcript — 03:00–04:00]"),
  ]);
  expect(copyText.mock.calls[0]).toEqual([
    expect.stringContaining("[Missing audio transcript — 10:00–11:00]"),
  ]);
  const a = retry();
  for (const bad of [
    retry(0),
    retry(undefined, false),
    { ...a, session: randomUUID() },
    { ...a, extra: true },
    retry(15),
  ])
    expect(await job.recover(bad)).toBe(false);
  const pending = job.recover(a);
  expect(await job.recover(a)).toBe(false);
  expect(await pending).toBe(true);
  expect(await job.recover(a)).toBe(false);
  expect(order).toEqual([...parts.keys(), 3, 10]);
  expect(job.read()?.marked).toBe(parts.join(" "));
  expect(format).not.toHaveBeenCalled();
  expect(job.retainedBytes).toBe(0);
  job.dismiss();
  expect(vi.getTimerCount()).toBe(0);
});
it("retries one gap repeatedly and handles fractional end times", async () => {
  const { job, request, retry } = setup(async () => ok(""));
  await job.run(capture(120, segmentFrames + rate * 1.5));
  expect(job.view?.gaps[1].range).toBe("01:00–01:01.5");
  await job.recover(retry(1));
  await job.recover(retry(1));
  expect(request).toHaveBeenCalledTimes(4);
  expect(job.read()?.missing).toEqual([0, 1]);
  await vi.advanceTimersByTimeAsync(budgets.review);
  expect(job.read()).toBeUndefined();
  expect(job.retainedBytes).toBe(0);
});
it.each(["missing", "corrupt", "sample"])("does not dispatch %s retained audio", async (fault) => {
  const { job, request, retry } = setup(async () => ok(""));
  await job.run(capture(60));
  const files = job["batch"]!.files;
  if (fault === "missing") files[0] = undefined;
  else if (fault === "sample") files[0]!.audio[45] ^= 1;
  else files[0]!.audio[0] = 0;
  await job.recover(retry());
  expect(job.view?.gaps[0].eligible).toBe(false);
  expect(request).toHaveBeenCalledOnce();
  job.cancel();
});
it("cancels a retry without discarding previous text and ignores late success", async () => {
  let resolve!: (v: Response) => void;
  const { job, request, retry } = setup(async () => ok(""));
  request.mockResolvedValueOnce(ok("kept"));
  await job.run(capture(120));
  request.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
  const pending = job.recover(retry());
  expect(await job.recover({ session, revision: job.view!.revision, action: "abort" })).toBe(true);
  await pending;
  resolve(ok("late"));
  await vi.advanceTimersByTimeAsync(1);
  expect(job.read()?.original).toBe("kept");
  expect(job.view?.gaps[0].unknown).toBe(true);
  expect(await job.recover({ session, revision: job.view!.revision, action: "discard" })).toBe(true);
  expect(job.retainedBytes).toBe(0);
});
it("respects Retry-After and blocks early retries", async () => {
  const { job, request, retry } = setup(async () => ok());
  request.mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "5" } }));
  await job.run(capture(30));
  expect(await job.recover(retry())).toBe(false);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await job.recover(retry())).toBe(true);
  expect(request).toHaveBeenCalledTimes(2);
  job.dismiss();
});
it("preserves original and retries only the formatter", async () => {
  const format = vi.fn(async (t: string, _prefs: unknown, _signal: AbortSignal, send: () => void) => {
    send();
    return t + "!";
  });
  format.mockImplementationOnce(async (_t, _p, _s, send) => {
    send();
    throw Error();
  });
  const { job, request } = setup(async () => ok("हाँ"), { format }, { ...settings, mode: "improve" });
  await job.run(capture(30));
  expect(job.read()?.original).toBe("हाँ");
  expect(
    await job.recover({ session, revision: job.view!.revision, action: "format", confirmCharge: true }),
  ).toBe(true);
  expect(job.read()?.formatted).toBe("हाँ!");
  expect(request).toHaveBeenCalledOnce();
  job.dismiss();
});
it("retains partial review through copy errors, blocks replacement and clears on shutdown", async () => {
  const host = new RecoveryOverlay(() => {});
  let count = 0;
  const adapter = new FileTranscriber(
    () => "fixture",
    async () => ok(count++ ? "" : "kept"),
  );
  const copyText = vi.fn(async () => true).mockRejectedValueOnce(Error());
  await host.start(session, capture(120), settings, adapter, { copyText });
  expect(await host.copy(true)).toBe(false);
  expect(await host.copy(true)).toBe(true);
  expect(await host.start(randomUUID(), capture(30), settings, adapter)).toBe(false);
  expect(host.reveal()?.original).toContain("kept");
  host.close();
  expect(host.reveal()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it("preserves the prefix across network loss and confirms before resuming", async () => {
  let i = 0;
  const { job, request, retry } = setup(async () => {
    if (++i === 2) throw new TypeError("offline");
    return ok("part" + i);
  });
  await job.run(capture(300));
  expect(job.read()?.original).toBe("part1");
  expect(job.read()?.ordered[1]).toMatchObject({ failure: "network", dispatch: "uncertain" });
  expect(await job.recover(retry(undefined, false))).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
  expect(await job.recover(retry())).toBe(true);
  expect(job.read()?.original).toBe("part1 part3 part4 part5 part6");
  expect(request).toHaveBeenCalledTimes(6);
  job.dismiss();
  expect(vi.getTimerCount()).toBe(0);
});
it("keeps the entire original beyond the formatting budget", async () => {
  const format = vi.fn();
  const part = "x".repeat(6000);
  const { job } = setup(async () => ok(part), { format }, { ...settings, mode: "improve" });
  await job.run(capture(120));
  expect(job.read()?.original).toBe(part + " " + part);
  expect(job.view?.format).toBe(false);
  expect(format).not.toHaveBeenCalled();
  job.dismiss();
});

it("releases a rejected capture without leaving the job pending", async () => {
  const { job, request } = setup(async () => ok());
  await expect(
    job.run(() => {
      throw new Error("capture rejected");
    }),
  ).rejects.toThrow();
  expect(job.pending).toBe(false);
  expect(request).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("releases recovery bytes and deadlines across twenty retries or discards", async () => {
  for (let i = 0; i < 20; i++) {
    let attempts = 0;
    const { job, request, retry } = setup(async () => ok(attempts++ ? "recovered" : ""));
    await job.run(capture(30, 2 * rate));
    expect(job.retainedBytes).toBe(64044);
    if (i % 2) {
      expect(await job.recover(retry())).toBe(true);
      expect(job.read()?.status).toBe("complete");
    }
    job.dismiss();
    expect(job.retainedBytes).toBe(0);
    expect(request).toHaveBeenCalledTimes(1 + (i % 2));
    expect(vi.getTimerCount()).toBe(0);
  }
});
