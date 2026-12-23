import { writingCap } from "./smart-format";
import { formatVoice } from "./format-voice";
import type { AIProvider } from "../ai/types";
import { fileRoute } from "./speech-policy";
/** Main-owned voice session: cancellation, stale guards and explicit Copy of reviewed results. */
import { randomUUID } from "node:crypto";
import type { Settings } from "../../shared/settings/settings";
import { SegmentJob } from "./segment-job";
import { FileTranscriber, type Transcriber } from "./transcription";
import type { VoiceAudio, VoiceImprove, VoiceResult } from "../../shared/voice";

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
    this.cancel();
    const voice = this.settings().voice;
    if (!voice.enabled) throw new Error("Enable voice typing first.");
    if (voice.minutes > 2 && !(this.transcriber instanceof FileTranscriber))
      throw new Error("Extended recording requires a file transcription adapter.");
    this.pinned = { ...voice };
    this.route = JSON.stringify(this.settings().ai);
    this.submitted = false;
    this.id = randomUUID();
    this.started = Date.now();
    return { session: this.id };
  }
  private route = "";
  extended(session: string, show: NonNullable<ConstructorParameters<typeof SegmentJob>[3]>["show"]) {
    const pref = this.pinned;
    if (!pref || pref.minutes <= 2 || this.id !== session || this.submitted ||
        !(this.transcriber instanceof FileTranscriber)) throw new Error("Invalid recording session");
    this.submitted = true;
    return new SegmentJob(session, pref, this.transcriber, {
      writingLimit: () => this.writingLimit,
      workers: 2, show, copyText: this.copyText,
      format: (text, settings, signal, dispatch) => {
        if (this.id !== session || this.route !== JSON.stringify(this.settings().ai))
          throw new Error("Writing provider changed");
        return formatVoice(text, settings, signal, this.ai, this.settings().writingStyle, dispatch, pref.spokenCommands);
      },
    });
  }
  cancel(): void {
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
  suspend(): void {
    // Revoke an undelivered clip even if its IPC arrives after focus returns.
    if (this.started && !this.busy && !this.original) this.id = "";
    this.abort.abort();
    this.abort = new AbortController();
    this.started = 0;
    this.busy = false;
  }
  async transcribe(p: VoiceAudio): Promise<VoiceResult> {
    try {
      return await this.run(
        p.session,
        async (signal) => {
          if (this.submitted)
            throw new Error("This clip has already been submitted. Record again to start a new clip.");
          // A delivered clip no longer grants permission to open the microphone.
          this.submitted = true;
          this.started = 0;
          if (!this.pinned) throw new Error("Voice session expired.");
          fileRoute(this.pinned, "audio/webm", p.duration, p.audio.byteLength);
          return this.transcriber.transcribe(p.audio, this.pinned, signal);
        },
        true,
      );
    } finally {
      p.audio.fill(0);
    }
  }
  async improve(p: VoiceImprove): Promise<VoiceResult> {
    return this.run(
      p.session,
      async (signal) => {
        return formatVoice(this.original, p, signal, this.ai, this.settings().writingStyle, undefined, this.pinned?.spokenCommands);
      },
      false,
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
  ): Promise<VoiceResult> {
    if (!id || id !== this.id || this.busy || this.otherActive() || !this.settings().voice.enabled)
      return { ok: false, error: "Voice session is unavailable. Record again." };
    this.busy = true;
    if (!original) this.result = "";
    const controller = this.abort;
    const timer = setTimeout(() => controller.abort(), 60_000);
    let abort!: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      abort = () => reject(new Error("Voice request cancelled or timed out."));
      controller.signal.addEventListener("abort", abort, { once: true });
    });
    try {
      controller.signal.throwIfAborted();
      const text = await Promise.race([work(controller.signal), cancelled]);
      if (id !== this.id || controller.signal.aborted)
        return { ok: false, error: "Voice request cancelled or timed out." };
      if (original) this.original = text;
      this.result = text;
      return { ok: true, text };
    } catch (error) {
      // Adapter errors are sanitized; AI errors may carry provider detail, so use fixed copy for writing.
      return {
        ok: false,
        error:
          original && error instanceof Error
            ? error.message
            : "Voice output failed. Copy the original or retry language/writing settings.",
      };
    } finally {
      controller.signal.removeEventListener("abort", abort);
      clearTimeout(timer);
      if (id === this.id && controller === this.abort) this.busy = false;
    }
  }
}
