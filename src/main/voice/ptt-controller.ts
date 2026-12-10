/** Main-owned background voice lifecycle; no renderer can arm itself or supply insertion text. */
import type { Settings } from "../../shared/settings/settings";
import { NativeHoldDiagnosticSchema } from "../../shared/voice-ptt";
import type { NativeVoiceBegin, NativeVoiceEvent, PttEvent, PttState } from "../../shared/voice-ptt";
import type { VoiceSession } from "./voice-session";
import { voiceTargetMessage } from "./target-message";
import type { VoiceDiagnosticStep, VoiceDiagnosticTrace } from "./hold-diagnostics";
// Native protocol strings are untrusted. Only fixed application codes may enter the diagnostic log.
const knownTargetReasons = new Set([
  "busy", "target-unavailable", "target-or-monitor-unavailable", "released-or-target-changed",
  "password-field", "password-status-unverified", "read-only-field", "editable-range-unverified", "accessibility-timeout",
  "target-changed", "unsafe-or-unsupported-field", "adapter-unavailable", "adapter-timeout",
  "word-document-unverified", "word-native-document-focus-unverified", "word-nativeom-unavailable",
  "word-protected-read-only-or-inactive", "word-range-protection-unverified", "word-document-or-pane-changed",
]);
export interface PttNative {
  beginVoice(id: string, shortcut: string, autoInsert: boolean, diagnostics?: boolean): Promise<NativeVoiceBegin>;
  cancelVoice(id: string): Promise<void>;
  insertVoice(id: string, text: string): Promise<{ inserted: boolean; reason: string }>;
  copyText(text: string): Promise<boolean>;
}
export interface PttView {
  send(state: PttState): void;
  show(rect: NativeVoiceBegin["rect"]): void;
  hide(): void;
}
export class PttController {
  state: PttState = {
    session: "",
    phase: "idle",
    message: "",
    text: "",
    deviceId: "",
    theme: "dark",
    reduceMotion: false,
    feedbackSound: false,
  };
  private generation = 0;
  private active = false;
  private insertable = false;
  private preferences: Settings["voice"] | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private prepareTimer: ReturnType<typeof setTimeout> | null = null;
  private copyRequest: symbol | null = null;
  private rect = { x: 0, y: 0, width: 1, height: 1 };
  private attempt = 0;
  private callback: number | undefined;
  private activatedAt = 0;
  constructor(
    private readonly voice: VoiceSession,
    private readonly native: PttNative,
    private readonly settings: () => Settings,
    private readonly dark: () => boolean,
    private readonly view: PttView,
    private readonly beforeBegin: () => Promise<unknown> = () => Promise.resolve(),
    private readonly diagnostic?: VoiceDiagnosticTrace,
  ) {}
  permissionArmed(): boolean {
    return this.active && this.state.phase === "preparing" && this.voice.permissionArmed();
  }
  private publish(patch: Partial<PttState>) {
    this.state = { ...this.state, ...patch };
    this.view.send(this.state);
  }
  private trace(step: VoiceDiagnosticStep, code?: string, nativeMs?: number): void {
    this.diagnostic?.(step, code, {
      session: step === "controller-arming" || step === "controller-rejected" ? undefined : this.state.session,
      nativeMs,
      callback: this.callback, attempt: this.attempt, phase: this.state.phase,
      elapsedMs: Math.round(performance.now() - this.activatedAt),
    });
  }
  private rejectStart(code: string, message: string): void {
    this.trace("failed", code);
    this.cancel(true, message);
  }
  overlayFocused(): void {
    if (!this.active) return;
    this.trace("overlay-focus", "overlay-focused");
    this.rejectStart("overlay-focused", "Voice window took focus. Return to your editor.");
  }
  helperDisconnected(): void {
    if (this.active) this.rejectStart("helper-disconnected", "Native helper disconnected. Recording stopped.");
  }
  async begin(callback?: number): Promise<void> {
    if (this.active) {
      this.diagnostic?.("controller-rejected", "active-session", { callback });
      return;
    }
    const settings = this.settings(),
      pref = { ...settings.voice };
    if (!pref.enabled || !pref.shortcut) {
      this.diagnostic?.("controller-rejected", pref.enabled ? "empty-shortcut" : "disabled", { callback });
      return;
    }
    this.cancel(false);
    const generation = this.generation;
    this.active = true;
    this.attempt++;
    this.callback = callback;
    this.activatedAt = performance.now();
    this.preferences = pref;
    this.trace("controller-arming");
    let session: string;
    try {
      ({ session } = this.voice.arm());
    } catch {
      this.trace("controller-rejected", "arm-failed");
      this.active = false;
      return;
    }
    this.state = {
      ...this.state,
      session,
      phase: "idle",
      text: "",
      deviceId: pref.deviceId,
      theme:
        settings.appearance.theme === "system" ? (this.dark() ? "dark" : "light") : settings.appearance.theme,
      reduceMotion: settings.appearance.reduceMotion,
      feedbackSound: pref.feedbackSound,
    };
    // Native validation and a deliberate hold precede all media access.
    this.trace("session-created");
    this.trace("shortcut");
    let operation = "policy";
    this.timer = setTimeout(() => this.rejectStart("session-timeout", "Voice session timed out. Hold your shortcut to try again."), 245_000);
    try {
      await this.beforeBegin();
      if (generation !== this.generation || !this.active) return;
      operation = "target";
      this.trace("policy-acknowledged");
      this.trace("target-request");
      const started = performance.now();
      const target = this.diagnostic
        ? await this.native.beginVoice(session, pref.shortcut, pref.autoInsert, true)
        : await this.native.beginVoice(session, pref.shortcut, pref.autoInsert);
      if (generation === this.generation) {
        if (target.operation) this.trace("native-operation", target.operation, target.nativeMs);
        this.trace("native-hold", target.diagnostic ?? "detail-unavailable", target.nativeMs);
        if (target.host) this.trace("target-host", target.host);
        this.trace("target-returned", target.ok ? (target.insertable ? "insertable" : "copy-only") : "rejected");
      }
      if (generation !== this.generation || !this.active) {
        void this.native.cancelVoice(session).catch(() => undefined);
        return;
      }
      if (!target.ok) {
        const detail = NativeHoldDiagnosticSchema.safeParse(target.reason);
        const code = detail.success || knownTargetReasons.has(target.reason) ? target.reason : "unrecognized-target-veto";
        if (code === "primary-released" || code === "modifier-released") {
          this.trace("released-before-listening", code);
          this.cancel(false);
        } else this.rejectStart(code, voiceTargetMessage(code));
        return;
      }
      // Target validation counts toward the hold; neither check may be skipped.
      const remaining = Math.max(0, Math.ceil(pref.holdMs - (performance.now() - started)));
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      if (generation !== this.generation || !this.active) {
        void this.native.cancelVoice(session).catch(() => undefined);
        return;
      }
      this.trace("hold-threshold");

      this.insertable = target.insertable;
      this.rect = target.rect;
      operation = "overlay";
      this.trace("overlay-preparing");
      // The trusted microphone permission check requires the capture window to be visible.
      this.view.show(target.rect);
      if (generation !== this.generation || !this.active) return;
      this.publish({ phase: "preparing", message: "Preparing microphone…" });
      this.trace("overlay-shown");
      this.trace("microphone-request");
      this.prepareTimer = setTimeout(
        () => this.rejectStart("microphone-timeout", "Microphone did not become ready. Try again."),
        12_000,
      );
    } catch (error) {
      if (generation === this.generation) {
        const timeout = error instanceof Error && error.name === "RpcTimeoutError";
        const busy = error instanceof Error && error.message === "Busy";
        const message = operation === "policy"
          ? "The native helper could not confirm your current app rules. Check its status in Settings."
          : timeout ? "The native helper timed out while verifying the focused editor."
          : busy ? voiceTargetMessage("busy") : "Native helper unavailable. Open Voice typing for manual recording.";
        this.rejectStart(operation + (timeout ? "-timeout" : busy ? "-busy" : "-failed"), message);
      }
    }
  }
  nativeEvent(event: NativeVoiceEvent): void {
    if (event.session !== this.state.session || !this.active) return;
    const parsed = NativeHoldDiagnosticSchema.safeParse(event.reason);
    const reason = event.diagnostic ?? (parsed.success ? parsed.data : undefined);
    if (event.phase === "cancelled") {
      this.trace("native-cancelled", reason ?? "detail-unavailable", event.nativeMs);
      this.rejectStart(
        reason ?? "native-session-invalidated",
        this.state.text
          ? "Recording stopped. Use Copy to keep the available transcript."
          : reason ? voiceTargetMessage(reason) : "The editor or shortcut could no longer be verified.",
      );
      return;
    }
    this.trace("released", reason, event.nativeMs);
    if (this.state.phase === "listening") {
      this.publish({ phase: "stopping", message: "Finishing recording…" });
      this.trace("processing");
    } else if (this.state.phase === "idle" || this.state.phase === "preparing") {
      this.trace("released-before-listening");
      this.cancel(false);
    }
  }
  async report(event: PttEvent): Promise<void> {
    if (!this.active || event.session !== this.state.session) {
      if (event.type === "audio") event.audio.fill(0);
      return;
    }
    if (event.type === "listening") {
      if (this.state.phase === "preparing") {
        if (this.prepareTimer) clearTimeout(this.prepareTimer);
        this.prepareTimer = null;
        this.trace("microphone-ready");
        this.publish({ phase: "listening", message: "Release shortcut to finish" });
        this.trace("listening");
      }
      return;
    }
    if (event.type === "error") {
      const messages = {
        permission: "Microphone permission denied. Check Windows privacy settings.",
        device: "Microphone unavailable. Reconnect your microphone or choose another in Voice typing.",
        recording: "Recording failed or reached its limit. Try a shorter clip.",
        empty: "No speech detected. Hold the shortcut and speak.",
      };
      this.rejectStart("microphone-" + event.reason, messages[event.reason]);
      return;
    }
    if (this.state.phase !== "stopping") {
      event.audio.fill(0);
      return;
    }
    const generation = this.generation,
      pref = this.preferences!;
    this.publish({ phase: "transcribing", message: "Transcribing…" });
    this.trace("audio-received");
    if (!pref.showOverlay) this.view.hide();
    const original = await this.voice.transcribe(event);
    if (generation !== this.generation) return;
    if (!original.ok) {
      this.trace("failed", "transcription-failed");
      this.cancel(true, original.error);
      return;
    }
    this.publish({ text: original.text });
    this.trace("transcript-available");
    let text = original.text;
    if (pref.mode !== "original" || pref.output !== "preserve") {
      if (pref.mode === "custom" && !pref.instruction.trim()) {
        this.review("Add custom instructions in Voice typing. Original ready to copy.");
        return;
      }
      this.publish({ phase: "improving", message: "Applying output…" });
      const result = await this.voice.improve({
        session: event.session,
        mode: pref.mode,
        output: pref.output,
        instruction: pref.instruction,
      });
      if (generation !== this.generation) return;
      if (!result.ok) {
        this.trace("failed", "output-failed");
        this.review("Output failed. Copy original.");
        return;
      }
      text = result.text;
      this.publish({ text });
    }
    if (pref.autoInsert && this.insertable) {
      this.publish({ phase: "inserting", message: "Verifying target…" });
      try {
        const result = await this.native.insertVoice(event.session, text);
        if (generation !== this.generation) return;
        if (result.inserted && result.reason === "inserted") {
          this.trace("inserted");
          this.finish();
          this.confirm("Inserted");
          return;
        }
        this.review(
          result.reason.includes("unverified") || result.reason.includes("restore")
            ? "Check target and clipboard before copying; insertion could not be fully confirmed."
            : "Target could not be verified. Copy available.",
        );
      } catch {
        if (generation === this.generation)
          this.review("Insertion could not be confirmed. Check target before copying.");
      }
    } else
      this.review(
        pref.autoInsert
          ? "TypeEase could not verify the caret. Copy the transcript and paste it into your editor."
          : "Ready to copy. Copy the transcript, then paste it into your text field.",
      );
  }
  private finish() {
    this.active = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.prepareTimer) clearTimeout(this.prepareTimer);
    this.prepareTimer = null;
    if (this.state.session) void this.native.cancelVoice(this.state.session).catch(() => undefined);
  }
  private review(message: string) {
    this.finish();
    this.publish({ phase: "review", message });
    this.view.show(this.rect);
    this.trace("copy-available");
  }
  private confirm(message: "Inserted" | "Copied"): void {
    const generation = this.generation;
    this.publish({ phase: "completed", message, text: "" });
    this.view.show(this.rect);
    this.hideTimer = setTimeout(() => {
      if (generation !== this.generation) return;
      this.trace("overlay-dismissed");
      this.cancel(false);
    }, 500);
  }
  cancel(visible = false, message = ""): void {
    if (this.active) this.trace("session-cancelled");
    this.generation++;
    this.copyRequest = null;
    this.finish();
    this.voice.cancel();
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
    if (visible && this.state.session) {
      this.publish({ phase: this.state.text ? "review" : "error", message });
      this.view.show(this.rect);
    } else {
      this.publish({ phase: "cancelled", message, text: "" });
      this.view.hide();
    }
  }
  async copy(): Promise<boolean> {
    if (!this.state.text || this.active || this.copyRequest || this.hideTimer) return false;
    const generation = this.generation;
    const request = Symbol("copy");
    this.copyRequest = request;
    const ok = await this.native.copyText(this.state.text).catch(() => false);
    // Close and a new session both invalidate pending feedback and dismissal.
    if (generation !== this.generation || this.copyRequest !== request) return ok;
    this.copyRequest = null;
    this.trace(ok ? "copied" : "copy-failed");
    if (ok) this.confirm("Copied");
    else this.publish({ message: "Copy failed. Check the native helper in Settings, then try Copy again." });
    return ok;
  }
}
