import { failureMessage, issueOf, translationTimer } from "./translation-feedback";
import { fitsVoiceBudget } from "./smart-format";
import { createHash } from "node:crypto";
import type { PttState } from "../../shared/voice-ptt";
import { rate } from "../../shared/capture-policy";
/** Post-stop processing. No IPC, microphone, editor or clipboard authority. */
import { recoveryAction, type RecoveryView } from "../../shared/recovery";
import { validateSegment, validateSegments } from "../../shared/audio-segments";
import { optionalFormatting, VoiceSettingsSchema, type VoiceSettings } from "../../shared/voice";
import type { VoiceDiagnosticTrace, VoiceDiagnosticStep } from "./hold-diagnostics";
import { assemble, type Outcome } from "./segment-results";
import { SpeechError, wavPolicy, type Failure } from "./speech-policy";
import type { FileTranscriber } from "./transcription";

export const budgets = { queue: 210000, total: 240000, format: 20000, review: 300000 } as const;
export interface Finalized {
  session: string;
  seconds: number;
  stopFrame: number;
  reason: string;
  release: () => void;
  files: unknown;
}
type Format = (
  original: string,
  settings: Readonly<VoiceSettings>,
  signal: AbortSignal,
  dispatch: () => void,
) => Promise<string>;
type Options = {
  writingLimit?: () => number;
  workers?: number;
  trace?: VoiceDiagnosticTrace;
  show?: (state: Pick<PttState, "phase" | "message" | "session" | "recovery" | "processed">) => void;
  format?: Format;
  copyText?: (text: string) => Promise<boolean>;
};
type Review = ReturnType<typeof assemble> & { formatted?: string; delivery: "review-only" };

// Settle independently even if the transport ignores abort. Never promote a late resolution.
async function bounded<T>(parent: AbortSignal, ms: number, work: (signal: AbortSignal) => Promise<T>) {
  parent.throwIfAborted();
  const controller = new AbortController();
  const relay = () => controller.abort(parent.reason);
  parent.addEventListener("abort", relay, { once: true });
  const timer = setTimeout(() => controller.abort(new SpeechError("timeout", "Request expired")), ms);
  try {
    const aborted = new Promise<never>((_, reject) =>
      controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true }),
    );
    return await Promise.race([aborted, work(controller.signal)]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", relay);
  }
}

function stamp(frame: number) {
  const seconds = Math.floor(frame / rate);
  const fraction = (frame % rate) / rate;
  return (
    String(Math.floor(seconds / 60)).padStart(2, "0") +
    ":" +
    String(seconds % 60).padStart(2, "0") +
    (fraction ? fraction.toFixed(7).slice(1).replace(/0+$/, "") : "")
  );
}
type Batch = Omit<Finalized, "release" | "files"> & {
  files: (ReturnType<typeof validateSegment> | undefined)[];
};
export class SegmentJob {
  private readonly settings: Readonly<VoiceSettings>;
  private readonly policy;
  private readonly controller = new AbortController();
  private started = false;
  private start = 0;
  private queued = 0;
  private done = 0;
  private review?: Review;
  private expiry?: ReturnType<typeof setTimeout>;
  private readonly usage = {
    submitted: 0,
    submittedMs: 0,
    minimumAccountedMs: 0,
    uncertain: 0,
    failed: 0,
    unsent: 0,
    formatRequests: 0,
    formatStatus: "skipped",
  };
  constructor(
    private readonly session: string,
    settings: VoiceSettings,
    private readonly adapter: FileTranscriber,
    private readonly options: Options = {},
  ) {
    this.settings = Object.freeze(VoiceSettingsSchema.parse(settings));
    this.policy = wavPolicy(this.settings);
    const n = options.workers ?? this.policy.concurrency;
    if (!Number.isInteger(n) || n < 1 || n > this.policy.maxWorkers) throw new Error("Invalid worker count");
    this.options = Object.freeze({ ...options, workers: n });
  }
  get accounting() {
    return { ...this.usage, provider: this.settings.provider, model: this.settings.model };
  }
  // Only the initial, gap-free result may go through the original editor check.
  firstDelivery() {
    if (this.revision !== 1 || !this.valid() || this.review?.status !== "complete" || this.formatCancelled) return;
    if (this.settings.mode !== "original" || this.settings.output !== "preserve") {
      if (!this.review.formatted && !optionalFormatting(this.settings)) return;
    }
    return this.review.formatted ?? this.review.original;
  }
  read() {
    return this.valid() && this.review ? structuredClone(this.review) : undefined;
  }
  private fingerprints = new Map<number, string>();
  private copying = false;
  private batch?: Batch;
  private revision = 0;
  private retry?: AbortController;
  private until = 0;
  private wake?: ReturnType<typeof setTimeout>;
  private frames: { startFrame: number; endFrame: number }[] = [];
  private ranges: string[] = [];
  private uncertain = new Set<number>();
  private progress = new Map<number, "pending" | "processing" | "completed">();
  private expiresAt = 0;
  get pending() {
    return this.started && !this.controller.signal.aborted;
  }
  get retainedBytes() {
    return this.batch?.files.reduce((n, f) => n + (f?.audio.byteLength ?? 0), 0) ?? 0;
  }
  get segments() {
    return this.ranges.map((range, i) => {
      const r = this.review?.ordered[i];
      return {
        id: this.session + "/" + i,
        sequence: i,
        ...this.frames[i],
        range,
        status:
          this.progress.get(i) ??
          (r?.status === "complete"
            ? "completed"
            : !this.batch?.files[i]
              ? "unavailable"
              : this.uncertain.has(i)
                ? "unknown"
                : "retryable"),
      };
    });
  }
  get view(): RecoveryView | undefined {
    const r = this.review;
    if (!r) return;
    return {
      revision: this.revision,
      busy: !!this.retry,
      available: !!r.original,
      translation: this.settings.output !== "preserve" || undefined,
      format: ["uncertain", "failed"].includes(this.usage.formatStatus),
      waitSeconds: Math.max(0, Math.ceil((this.until - performance.now()) / 1000)),
      held: this.held || undefined,
      expiresAt: this.expiresAt,
      gaps: r.missing.map((sequence) => ({
        sequence,
        range: this.ranges[sequence],
        eligible: !!this.batch?.files[sequence],
        unknown: this.uncertain.has(sequence),
      })),
    };
  }
  private drop(i: number) {
    this.fingerprints.delete(i);
    const files = this.batch?.files;
    if (files) {
      files[i]?.audio.fill(0);
      files[i] = undefined;
    }
  }
  private valid() {
    if (this.expiresAt && (Date.now() >= this.expiresAt || performance.now() >= this.expiresMono))
      this.expire();
    return !this.controller.signal.aborted;
  }
  private expiresMono = 0;
  private expire() {
    this.dismiss();
    this.show("Five minutes are over. The recording and its text were deleted.", "error");
  }
  async recover(input: unknown) {
    const parsed = recoveryAction.safeParse(input);
    if (!parsed.success || !this.valid() || !this.review || !this.batch) return false;
    const a = parsed.data;
    if (a.session !== this.session || a.revision !== this.revision) return false;
    if (a.action === "discard") {
      this.cancel();
      return true;
    }
    if (a.action === "abort") {
      if (!this.retry || this.retry.signal.aborted) return false;
      this.retry.abort(new SpeechError("cancelled", "Retry cancelled"));
      return true;
    }
    if (this.retry || this.copying) return false;
    let indices: number[] = [];
    if (a.action === "format") {
      if (!this.view?.format) return false;
    } else {
      if (performance.now() < this.until) return false;
      indices = this.review.missing.filter(
        (i) => (a.sequence === undefined || i === a.sequence) && this.batch?.files[i],
      );
      if (!indices.length || (!a.confirmCharge && indices.some((i) => this.uncertain.has(i)))) return false;
    }
    this.retry = new AbortController();
    this.held = false;
    this.revision++;
    this.start = performance.now();
    try {
      await this.process(this.batch, indices);
      return true;
    } finally {
      if (this.retry?.signal.aborted) this.retry = undefined;
    }
  }

  async copy(id: string, which: "original" | "formatted") {
    const copy = this.options.copyText;
    const text =
      which === "original" && this.review?.missing.length ? this.review.marked : this.review?.[which];
    if (
      !this.valid() ||
      this.retry ||
      !this.review?.original ||
      !copy ||
      this.copying ||
      id !== this.session ||
      !text ||
      typeof text !== "string" ||
      !["original", "formatted"].includes(which)
    )
      return false;
    this.copying = true;
    try {
      return (await copy(text)) && this.valid();
    } catch {
      return false;
    } finally {
      this.copying = false;
    }
  }
  private held = false;
  private formatting?: AbortController;
  private formatCancelled = false;
  cancelFormatting() {
    this.formatCancelled = true;
    this.formatting?.abort();
  }
  dismiss() {
    this.controller.abort(new SpeechError("cancelled", "Processing cancelled"));
    this.retry?.abort();
    this.batch?.files.forEach((_, i) => this.drop(i));
    this.batch = undefined;
    this.fingerprints.clear();
    this.progress.clear();
    this.ranges = [];
    this.frames = [];
    this.uncertain.clear();
    this.expiresAt = 0;
    clearTimeout(this.wake);
    clearTimeout(this.expiry);
    this.review = undefined;
  }
  private log(step: VoiceDiagnosticStep, code?: string, sequence?: number, requestMs?: number) {
    try {
      this.options.trace?.(step, code, {
        session: this.session,
        provider: this.settings.provider,
        model: this.settings.model,
        sequence,
        requestMs,
        completed: this.done,
        queueDepth: this.queued,
        elapsedMs: Math.round(performance.now() - this.start),
      });
    } catch {
      /* Diagnostics cannot own dispatch. */
    }
  }
  private show(message: string, phase: PttState["phase"] = "transcribing") {
    try {
      this.options.show?.({
        phase: this.retry && this.review ? "review" : phase,
        message,
        session: this.session,
        recovery: this.view,
        processed: this.review?.formatted
          ? this.settings.output === "preserve"
            ? "Improved text"
            : "Converted text"
          : undefined,
      });
    } catch {
      this.cancel();
    }
  }
  cancel() {
    if (this.controller.signal.aborted) return;
    this.dismiss();
    if (this.started) {
      this.log("batch-cancel", "cancelled");
      this.show("Cancelled", "cancelled");
    }
  }
  /** With `hold`, the verified recording waits for an explicit request. Nothing is sent. */
  async run(claim: () => Finalized, hold = "") {
    if (this.started) {
      this.log("batch-duplicate", "duplicate");
      throw new Error("Already processed");
    }
    const parent = this.controller.signal;
    parent.throwIfAborted();
    this.started = true;
    this.start = performance.now();
    try {
      const source = claim();
      const batch = (() => {
        try {
          if (
            source.session !== this.session ||
            !["stop", "duration"].includes(source.reason) ||
            (source.reason === "duration" && source.stopFrame !== source.seconds * rate)
          )
            throw new Error("Unauthorized recording end");
          const files = validateSegments(this.session, source.seconds, source.stopFrame, source.files);
          return {
            session: this.session,
            reason: source.reason,
            seconds: source.seconds,
            stopFrame: source.stopFrame,
            files: structuredClone(files, { transfer: files.map((f) => f.audio.buffer) }),
          };
        } finally {
          source.release();
        }
      })();
      this.batch = batch;
      for (const [index, file] of batch.files.entries())
        this.fingerprints.set(index, createHash("sha256").update(file.audio).digest("hex"));
      this.frames = batch.files.map(({ startFrame, endFrame }) => ({ startFrame, endFrame }));
      this.ranges = batch.files.map((f) => stamp(f.startFrame) + "–" + stamp(f.endFrame));
      if (hold) {
        const empty = assemble(this.session, this.settings, batch.files.length, [], this.ranges);
        this.review = { ...empty, delivery: "review-only" };
        this.held = true;
        this.revision++;
        this.retain();
        this.show(hold, "review");
        return "held";
      }
      return await this.process(
        batch,
        batch.files.map((f) => f.sequence),
      );
    } finally {
      if (!this.review) this.dismiss();
      this.log("batch-cleanup", this.retainedBytes ? "partial" : "released");
    }
  }
  /** Start the retention clock once. A retry never extends it. */
  private retain() {
    if (this.expiry) return;
    this.expiresAt = Date.now() + budgets.review;
    this.expiresMono = performance.now() + budgets.review;
    this.expiry = setTimeout(() => this.expire(), budgets.review);
  }
  private async process(batch: Batch, indices: number[]) {
    const { provider, model, language } = this.settings;
    const results = this.review?.ordered.slice() ?? [];
    const parent = this.retry?.signal ?? this.controller.signal;
    const total = batch.files.length;
    this.queued = indices.length;
    for (const i of indices) this.progress.set(i, "pending");
    this.log("batch-start");
    const pool = new AbortController();
    if (parent.aborted) return "cancelled";
    const abort = () => pool.abort(parent.reason);
    parent.addEventListener("abort", abort, { once: true });
    const waves = Math.ceil(indices.length / (this.options.workers ?? 1));
    const totalMs = this.settings.minutes > 2 ? waves * this.policy.requestMs + 10000 : budgets.total;
    const queueMs = this.settings.minutes > 2 ? totalMs - this.policy.requestMs : budgets.queue;
    const deadline = setTimeout(
      () => pool.abort(new SpeechError("deadline", "Processing deadline")),
      totalMs,
    );
    let blocked = false;
    const worker = async () => {
      while (this.queued) {
        const sequence = indices[indices.length - this.queued--];
        this.progress.set(sequence, "processing");
        const file = batch.files[sequence];
        try {
          validateSegment(batch.session, batch.seconds, batch.stopFrame, sequence, file);
          if (
            this.retry &&
            (!file ||
              this.fingerprints.get(sequence) !== createHash("sha256").update(file.audio).digest("hex"))
          )
            throw new Error("Retained audio changed");
        } catch {
          this.usage.unsent++;
          this.usage.failed++;
          this.drop(sequence);
          this.progress.delete(sequence);
          continue;
        }
        if (!file) continue;
        const { id, durationMs } = file;
        const base = { version: 1 as const, session: this.session, id, sequence, provider, model, language };
        let sent = false;
        let at = 0;
        const elapsed = () => (sent ? Math.round(performance.now() - at) : 0);
        try {
          parent.throwIfAborted();
          if (blocked) throw new SpeechError("blocked", "Queue stopped");
          if (performance.now() - this.start >= queueMs)
            throw new SpeechError("deadline", "Queue expired");
          if (!this.valid()) return;
          this.show(`Transcribing segment ${sequence + 1} of ${total} · ${this.done} complete`);
          const text = await bounded(pool.signal, this.policy.requestMs, (signal) =>
            this.adapter.transcribeFile(batch, sequence, file, this.settings, signal, () => {
              signal.throwIfAborted();
              if (sent) throw new Error("Duplicate dispatch");
              sent = true;
              at = performance.now();
              this.usage.submitted++;
              this.usage.submittedMs += durationMs;
              this.usage.minimumAccountedMs += Math.max(durationMs, this.policy.billingFloorMs);
              this.log("segment-dispatch", undefined, sequence);
            }),
          );
          pool.signal.throwIfAborted();
          results[sequence] = {
            ...base,
            status: "complete",
            text,
            requestMs: elapsed(),
            dispatch: "confirmed",
            retry: "never",
          };
          this.drop(sequence);
          this.uncertain.delete(sequence);
          this.done++;
          this.log("segment-result", "complete", sequence, elapsed());
        } catch (error) {
          const failure: Failure = error instanceof SpeechError ? error.category : "invalid-response";
          if (
            [
              "rate-limit",
              "authentication",
              "credentials",
              "rejected",
              "provider",
              "network",
              "timeout",
            ].includes(failure)
          )
            blocked = true;
          const dispatch = !sent
            ? "unsent"
            : ["authentication", "rate-limit", "rejected"].includes(failure)
              ? "rejected"
              : "uncertain";
          if (failure === "rate-limit") {
            const seconds = error instanceof SpeechError ? error.retryAfterSeconds : undefined;
            this.until = Math.max(this.until, performance.now() + 1000 * (seconds ?? 60));
          }
          if (dispatch === "uncertain" && !this.controller.signal.aborted) this.uncertain.add(sequence);
          if (["too-short", "rejected"].includes(failure)) this.drop(sequence);
          this.usage.failed++;
          if (dispatch === "uncertain") this.usage.uncertain++;
          if (!sent) this.usage.unsent++;
          if (!results[sequence] || sent)
            results[sequence] = {
              ...base,
              status: "failed",
              failure,
              requestMs: elapsed(),
              dispatch,
              retry:
                failure === "cancelled"
                  ? "never"
                  : dispatch === "uncertain"
                    ? "review-billing"
                    : "after-correction",
              retryAfterSeconds: error instanceof SpeechError ? error.retryAfterSeconds : undefined,
            };
          this.log("segment-result", failure, sequence, elapsed());
        } finally {
          if (results[sequence]?.status === "complete" && !this.controller.signal.aborted)
            this.progress.set(sequence, "completed");
          else this.progress.delete(sequence);
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(total, this.options.workers ?? 1) }, worker));
    } finally {
      clearTimeout(deadline);
      parent.removeEventListener("abort", abort);
    }
    if (!this.valid()) return "cancelled";
    this.show(`Assembling transcript · ${this.done} of ${total} complete`);
    if (!this.valid()) return "cancelled";
    const raw = assemble(
      this.session,
      this.settings,
      total,
      results.filter((r): r is Outcome => !!r),
      this.ranges,
    );
    if (!this.valid()) return "cancelled";
    let formatted: string | undefined;
    let issue: ReturnType<typeof issueOf>;
    const { mode, output, instruction } = this.settings;
    if (!parent.aborted && raw.status === "complete" && (mode !== "original" || output !== "preserve")) {
      const format = this.options.format;
      if (format && fitsVoiceBudget(raw.original, output, this.options.writingLimit?.()) && (mode !== "custom" || instruction.trim())) {
        let sent = false;
        const formatAbort = this.formatting = new AbortController();
        const abortFormat = () => formatAbort.abort();
        parent.addEventListener("abort", abortFormat, {once:true});
        this.show(output === "preserve" ? "Formatting" : "Processing…", "improving");
        const timer = translationTimer(output, message => {
          if (this.valid() && !formatAbort.signal.aborted) this.show(message, "improving");
        });
        try {
          const value = await bounded(formatAbort.signal, budgets.format, (signal) =>
            format(raw.original, this.settings, signal, () => {
              signal.throwIfAborted();
              if (sent) throw new Error("Duplicate formatting");
              sent = true;
              this.usage.formatRequests++;
              this.log("format-dispatch");
            }),
          );
          if (!sent || !value.trim() || value.length > 12000) throw new Error("Invalid formatting");
          formatted = value.trim();
          this.usage.formatStatus = "complete";
          this.log("format-result", "complete");
        } catch (error) {
          issue = issueOf(error);
          this.usage.formatStatus = sent ? "uncertain" : "failed";
          this.log("format-result", issue ?? "failed");
        } finally {
          clearTimeout(timer);
          parent.removeEventListener("abort", abortFormat);
          this.formatting = undefined;
        }
      } else this.usage.formatStatus = "unavailable";
    }
    if (!this.valid()) return "cancelled";
    this.review = { ...raw, formatted, delivery: "review-only" };
    const cancelled = parent.aborted;
    if (cancelled) this.formatCancelled = true;
    this.retry = undefined;
    this.revision++;
    this.retain();
    this.log("batch-complete", raw.status);
    const label = cancelled
      ? "Retry cancelled"
      : this.view?.format
        ? failureMessage(output, issue)
        : this.usage.formatStatus === "unavailable"
          ? "The text could not be formatted. You can still copy your words."
          : raw.status === "complete"
            ? this.revision === 1 ? "Dictation ready" : "Text recovered. Check it before you copy it."
            : raw.status === "partial"
              ? "Some parts are missing"
              : "The recording could not be turned into text";
    const auth = raw.ordered.some(
      (r) => r?.status === "failed" && (r.failure === "credentials" || r.failure === "authentication"),
    );
    const message = raw.status === "complete" ? label :
      label +
      " · " +
      this.done +
      " of " +
      total +
      " complete" +
      (auth ? " · Check the transcription key before retrying." : "");
    this.show(message, "review");
    clearTimeout(this.wake);
    if (this.view?.waitSeconds && this.until < this.expiresMono)
      this.wake = setTimeout(
        () => {
          if (this.valid() && !this.retry) this.show(message, "review");
        },
        Math.ceil(this.until - performance.now()),
      );
    return raw.status;
  }
}
