/** Main-owned voice session: cancellation, stale guards and explicit Copy of reviewed results. */
import { randomUUID } from "node:crypto";
import type { AIProvider, GenerateRequest } from "../ai/types";
import { checkScript } from "../language/script-guard";
import { detectLanguage } from "../language/detector";
import type { Settings } from "../../shared/settings/settings";
import type { Transcriber } from "./transcription";
import type { VoiceAudio, VoiceImprove, VoiceResult } from "../../shared/voice";

export class VoiceSession {
  private id = "";
  private submitted = false;
  private abort = new AbortController();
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
  arm(): { session: string } {
    if (this.otherActive()) throw new Error("Finish the active recording first.");
    this.cancel();
    if (!this.settings().voice.enabled) throw new Error("Enable voice typing first.");
    this.submitted = false;
    this.id = randomUUID();
    this.started = Date.now();
    return { session: this.id };
  }
  cancel(): void {
    this.abort.abort();
    this.abort = new AbortController();
    this.id = "";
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
          return this.transcriber.transcribe(p.audio, this.settings().voice, signal);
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
        if (!this.original) throw new Error("Record and transcribe first.");
        if (p.mode === "original" && p.output === "preserve") return this.original;
        if (this.original.length > 4000)
          throw new Error(
            "This transcript exceeds the 4,000-character writing limit. Copy the original or record a shorter clip.",
          );
        const detected = detectLanguage(this.original);
        // Script-only conversion is appropriate only for detected Hindi/Roman Hindi.
        // Urdu and English need translation, not the Hindi transliteration prompt.
        const direction =
          p.mode === "original"
            ? p.output === "hinglish" && detected.language === "hi" && detected.script === "devanagari"
              ? ("hi-deva-to-latin" as const)
              : p.output === "hi" && detected.language === "hinglish"
                ? ("hi-latin-to-deva" as const)
                : undefined
            : undefined;
        const request: GenerateRequest = {
          text: this.original,
          mode: direction
            ? "transliterate"
            : p.mode === "original"
              ? "improve"
              : p.mode === "custom"
                ? "custom-instructions"
                : p.mode === "concise"
                  ? "shorten"
                  : p.mode,
          variation: null,
          voiceTransform: p.mode === "original" ? "original" : "styled",
          inputLanguage: detected.language,
          inputScript: detected.script,
          languageConfident: !detected.uncertain,
          outputLanguage: p.output === "preserve" ? "same" : p.output,
          writingStyle: this.settings().writingStyle,
          ...(direction ? { transliterationDirection: direction } : {}),
          ...(p.mode === "custom" ? { customInstruction: p.instruction } : {}),
        };
        let text = "";
        // A validation warning ends this conversion. Keep the original available.
        for await (const event of this.ai.generate(request, signal)) {
          if (event.type !== "done") continue;
          if (event.warning) throw new Error("Voice output validation failed.");
          text = event.text;
        }
        if (
          !text.trim() ||
          !checkScript({
            voiceOutput: true,
            input: request.text,
            inputLanguage: request.inputLanguage,
            inputScript: request.inputScript,
            target: p.output === "preserve" ? request.inputLanguage : p.output,
            explicitTarget: p.output !== "preserve",
            protectedTerms: request.writingStyle?.enabled ? request.writingStyle.dictionary : [],
            output: text,
          }).ok
        )
          throw new Error("Voice output validation failed.");
        return text;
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
