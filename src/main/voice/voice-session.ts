import type { VoiceDiagnosticTrace } from "./hold-diagnostics";
import { issueOf } from "./translation-feedback";
import { writingCap } from "./smart-format";
import { formatVoice } from "./format-voice";
import type { AIProvider } from "../ai/types";
import { fileRoute, SpeechError } from "./speech-policy";
import { liveCapture } from "../../shared/capture-policy";
/** Main-owned voice session: cancellation, stale guards and explicit Copy of reviewed results. */
import { randomUUID } from "node:crypto";
import type { Settings } from "../../shared/settings/settings";
import { budgets, SegmentJob } from "./segment-job";
import { FileTranscriber, type Transcriber } from "./transcription";
import { optionalFormatting, type VoiceAudio, type VoiceImprove, type VoiceRecovery, type VoiceResult } from "../../shared/voice";
import { AIError } from "../ai/errors";

/** One finished recording, bounded to a single clip of at most 8 MB and five minutes. */
interface Clip {
  audio: Uint8Array;
  duration: number;
  held: boolean;
  uncertain: boolean;
  until: number;
  expiresAt: number;
  attempt: number;
  timer?: ReturnType<typeof setTimeout>;
}
const unavailable = "The recording is no longer available. Record again.";

export class VoiceSession {
  private id = "";
  private submitted = false;
  private abort = new AbortController();
  private pinned?: Settings["voice"];
  private original = "";
  private result = "";
  private busy = false;
  private copying = false;
  private started = 0;
  get isActive(): boolean { return this.busy || (!!this.id && this.started > 0 && !this.original); }
  constructor(
    private readonly settings: () => Settings,
    private readonly transcriber: Transcriber,
    private readonly ai: AIProvider,
    private readonly copyText: (text: string) => Promise<boolean>,
    private readonly otherActive: () => boolean = () => false,
  ) {}
  get writingLimit() { return writingCap(this.ai.id); }
  arm(): { session: string } {
    if (this.otherActive()) throw new Error("Finish the active recording first.");
    if (this.recovery) throw new Error("Retry or discard the kept recording first.");
    this.cancel();
    const voice = this.settings().voice;
    if (!voice.enabled) throw new Error("Enable voice typing first.");
    if (voice.minutes > 2 && !(this.transcriber instanceof FileTranscriber))
      throw new Error("This provider cannot process long recordings.");
    this.pinned = { ...voice };
    this.formatIdentity = this.ai.routeIdentity;
    this.route = JSON.stringify(this.settings().ai);
    this.submitted = false;
    this.id = randomUUID();
    this.started = Date.now();
    return { session: this.id };
  }
  private formatIdentity?: string;
  private route = "";
  extended(session: string, show: NonNullable<ConstructorParameters<typeof SegmentJob>[3]>["show"], trace?: VoiceDiagnosticTrace) {
    const pref = this.pinned;
    if (!pref || pref.minutes <= 2 || this.id !== session || this.submitted ||
        !(this.transcriber instanceof FileTranscriber)) throw new Error("Invalid recording session");
    this.submitted = true;
    return new SegmentJob(session, pref, this.transcriber, {
      writingLimit: () => this.writingLimit,
      workers: 2, show, trace, copyText: this.copyText,
      format: (text, settings, signal, dispatch) => {
        if (this.id !== session || this.formatIdentity !== this.ai.routeIdentity || this.route !== JSON.stringify(this.settings().ai))
          throw new AIError("bad-request", "Writing provider changed.", { code: "voice-route" });
        return formatVoice(text, settings, signal, this.ai, this.settings().writingStyle, dispatch, pref.spokenCommands);
      },
    });
  }
  private clip?: Clip;
  private interruptedAt?: number;
  /** Called once when a kept recording reaches its time limit. */
  onExpired?: () => void;
  get recovery(): VoiceRecovery | undefined {
    const clip = this.clip;
    if (!clip || !clip.expiresAt) return;
    if (Date.now() >= clip.expiresAt) {
      if (!this.busy) this.drop();
      return;
    }
    return {
      session: this.id,
      seconds: Math.max(1, Math.round(clip.duration / 1000)),
      held: clip.held,
      uncertain: clip.uncertain,
      waitSeconds: Math.max(0, Math.ceil((clip.until - performance.now()) / 1000)),
      expiresAt: clip.expiresAt,
    };
  }
  private drop(): void {
    const clip = this.clip;
    this.clip = undefined;
    if (!clip) return;
    clearTimeout(clip.timer);
    clip.audio.fill(0);
  }
  /** Start the retention clock once. Later failures never extend it. */
  private retain(clip: Clip): void {
    if (clip.expiresAt) return;
    clip.expiresAt = Date.now() + budgets.review;
    clip.timer = setTimeout(() => {
      if (this.clip !== clip) return;
      if (this.busy) return; // A running request settles first. Reading recovery then wipes the clip.
      this.drop();
      this.onExpired?.();
    }, budgets.review);
  }
  /** Focus left the voice window. The microphone grant ends now; a clip already recorded waits for a decision. */
  interrupt(): void {
    if (!this.id || !this.started || this.submitted) return;
    this.started = 0;
    this.interruptedAt = performance.now();
  }
  /** Hold a finished recording without sending it. */
  keep(p: VoiceAudio): VoiceResult {
    const late = this.interruptedAt !== undefined && performance.now() - this.interruptedAt > liveCapture.handoffMs;
    try {
      if (p.session !== this.id || this.submitted || this.busy || late || !this.pinned || !this.settings().voice.enabled)
        throw new Error(unavailable);
      fileRoute(this.pinned, "audio/webm", p.duration, p.audio.byteLength);
    } catch (error) {
      p.audio.fill(0);
      return { ok: false, error: error instanceof Error ? error.message : unavailable };
    }
    this.submitted = true;
    this.started = 0;
    this.interruptedAt = undefined;
    this.clip = { audio: p.audio, duration: p.duration, held: true, uncertain: false, until: 0, expiresAt: 0, attempt: 0 };
    this.retain(this.clip);
    return { ok: false, error: "Recording stopped because you switched windows.", recovery: this.recovery };
  }
  /** Send the kept recording once more. The caller must pass the user's explicit choice. */
  async retry(session: string, confirmCharge: boolean): Promise<VoiceResult> {
    const view = this.recovery;
    const pinned = this.pinned;
    if (!view || !pinned || session !== this.id || this.busy) return { ok: false, error: unavailable };
    if (view.waitSeconds) return { ok: false, error: "The provider asked you to wait. Try again when the timer ends.", recovery: view };
    if (view.uncertain && !confirmCharge)
      return { ok: false, error: "The previous request may have been billed. Confirm the retry.", recovery: view };
    // A failed route can be corrected between attempts. Nothing else follows later settings.
    const { provider, model, language } = this.settings().voice;
    this.pinned = { ...pinned, provider, model, language };
    return this.send(session);
  }
  /** Stop a running retry. The recording stays, and its billing state becomes unknown. */
  abortRetry(): void {
    if (!this.busy || !this.clip) return;
    this.abort.abort(new Error("Retry cancelled."));
    this.abort = new AbortController();
    this.busy = false;
  }
  private async send(session: string): Promise<VoiceResult> {
    const result = await this.run(session, (signal) => this.submit(signal), true);
    if (result.ok || session !== this.id) return result;
    if (this.clip) this.retain(this.clip);
    const recovery = this.recovery;
    return recovery ? { ...result, recovery } : result;
  }
  private async submit(signal: AbortSignal): Promise<string> {
    const clip = this.clip;
    if (!clip || !this.pinned) throw new Error(unavailable);
    const attempt = ++clip.attempt;
    clip.held = false;
    // Until the provider answers, assume that it received and billed the request.
    clip.uncertain = true;
    try {
      const text = await this.transcriber.transcribe(clip.audio, this.pinned, signal);
      if (this.clip === clip && clip.attempt === attempt && !signal.aborted) this.drop();
      return text;
    } catch (error) {
      if (this.clip !== clip || clip.attempt !== attempt || signal.aborted) throw error;
      const failure = error instanceof SpeechError ? error.category : "invalid-response";
      if (failure === "too-short" || failure === "invalid-audio") this.drop();
      else {
        clip.uncertain = !["credentials", "authentication", "rate-limit", "rejected"].includes(failure);
        if (failure === "rate-limit")
          clip.until = performance.now() + 1000 * ((error instanceof SpeechError && error.retryAfterSeconds) || 60);
      }
      throw error;
    }
  }
  cancel(): void {
    this.drop();
    this.interruptedAt = undefined;
    this.abort.abort();
    this.abort = new AbortController();
    this.id = "";
    this.pinned = undefined;
    this.original = "";
    this.result = "";
    this.busy = false;
  }
  permissionArmed(): boolean {
    return !this.otherActive() && !!this.id && this.started > 0 && Date.now() - this.started < 15_000;
  }
  /** Lock, sleep and shutdown: wipe every recording and stop every request. */
  suspend(): void {
    this.drop();
    if (this.interruptedAt !== undefined && !this.submitted) this.id = "";
    this.interruptedAt = undefined;
    // Revoke an undelivered clip even if its IPC arrives after focus returns.
    if (this.started && !this.busy && !this.original) this.id = "";
    this.abort.abort();
    this.abort = new AbortController();
    this.started = 0;
    this.busy = false;
  }
  async transcribe(p: VoiceAudio): Promise<VoiceResult> {
    if (this.interruptedAt !== undefined) return this.keep(p);
    let error = "";
    if (p.session === this.id && this.submitted && !this.busy)
      error = "This recording was already sent. Record again to start a new one.";
    else if (!this.usable(p.session)) error = unavailable;
    else {
      // A delivered clip no longer grants permission to open the microphone.
      this.submitted = true;
      this.started = 0;
      try {
        if (!this.pinned) throw new Error("Voice session expired.");
        fileRoute(this.pinned, "audio/webm", p.duration, p.audio.byteLength);
      } catch (reason) {
        error = reason instanceof Error ? reason.message : unavailable;
      }
    }
    if (error) {
      p.audio.fill(0);
      return { ok: false, error };
    }
    this.clip = { audio: p.audio, duration: p.duration, held: false, uncertain: false, until: 0, expiresAt: 0, attempt: 0 };
    return this.send(p.session);
  }
  private usable(id: string): boolean {
    return !!id && id === this.id && !this.busy && !this.otherActive() && this.settings().voice.enabled;
  }
  async improve(p: VoiceImprove): Promise<VoiceResult> {
    return this.run(
      p.session,
      async (signal) => {
        if ((this.formatIdentity !== this.ai.routeIdentity || this.route !== JSON.stringify(this.settings().ai)) && !(p.mode === "original" && p.output === "preserve"))
          throw new AIError("bad-request", "Writing provider changed. Keep the original transcript.", {code:"voice-route"});
        return formatVoice(this.original, p, signal, this.ai, this.settings().writingStyle, undefined, this.pinned?.spokenCommands);
      },
      false,
      optionalFormatting(p) ? 10_000 : 60_000,
    );
  }
  async copy(which: "original" | "result"): Promise<boolean> {
    const text = which === "original" ? this.original : this.result;
    if (!text || this.copying) return false;
    this.copying = true;
    try {
      return await this.copyText(text);
    } finally {
      this.copying = false;
    }
  }
  private async run(
    id: string,
    work: (signal: AbortSignal) => Promise<string>,
    original: boolean,
    timeout = 60_000,
  ): Promise<VoiceResult> {
    if (!this.usable(id)) return { ok: false, error: unavailable };
    this.busy = true;
    if (!original) this.result = "";
    const controller = this.abort;
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      controller.abort();
    }, timeout);
    let abort!: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      abort = () =>
        reject(
          new Error(expired ? "The transcription service took too long to answer." : "The request was cancelled or took too long."),
        );
      controller.signal.addEventListener("abort", abort, { once: true });
    });
    try {
      controller.signal.throwIfAborted();
      const text = await Promise.race([work(controller.signal), cancelled]);
      if (id !== this.id || controller.signal.aborted)
        return { ok: false, error: "The request was cancelled or took too long." };
      if (original) this.original = text;
      this.result = text;
      return { ok: true, text };
    } catch (error) {
      // Adapter errors are sanitized; AI errors may carry provider detail, so use fixed copy for writing.
      const issue = issueOf(error);
      return {
        ok: false,
        formatIssue: original ? undefined : expired ? "timeout" : issue,
        error:
          original && error instanceof Error
            ? error.message
            : "Formatting failed. You can still copy your words, or format them again.",
      };
    } finally {
      controller.signal.removeEventListener("abort", abort);
      clearTimeout(timer);
      if (id === this.id && controller === this.abort) {
        this.busy = false;
        // A timed-out request must not block the next explicit attempt.
        if (controller.signal.aborted) this.abort = new AbortController();
      }
    }
  }
}
