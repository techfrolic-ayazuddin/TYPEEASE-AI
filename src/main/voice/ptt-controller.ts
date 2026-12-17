import { feedback } from "../../shared/editor-capability";
/** Main-owned background voice lifecycle; no renderer can arm itself or supply insertion text. */
import { liveCapture } from "../../shared/capture-policy";
import { PhysicalHold } from "./physical-hold";
import type { Settings } from "../../shared/settings/settings";
import { NativeHoldDiagnosticSchema, overlayState } from "../../shared/voice-ptt";
import type { NativeVoiceBegin, NativeVoiceEvent, VoiceGesture, PttEvent, PttState } from "../../shared/voice-ptt";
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
  voiceGesture(shortcut: string, session?: string, finish?: boolean): Promise<VoiceGesture>;
  beginVoice(id: string, shortcut: string, autoInsert: boolean, diagnostics?: boolean, handsFree?: boolean): Promise<NativeVoiceBegin>;
  cancelVoice(id: string): Promise<void>;
  insertVoice(id: string, text: string): Promise<{ inserted: boolean; reason: string }>;
  copyText(text: string): Promise<boolean>;
}
export interface PttView {
  send(state: PttState): void;
  show(rect: NativeVoiceBegin["rect"]): boolean | void;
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
  private readonly hold: PhysicalHold;
  private readiness: "pending" | "checking" | "authorized" = "pending";
  private generation = 0;
  private connection = 0;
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
  ) {
    this.hold = new PhysicalHold((shortcut) => native.voiceGesture(shortcut), diagnostic);
  }
  pause(reason: "lock" | "sleep" | "shutdown"): void {
    this.hold.pause(reason);
    this.cancel(false, "", reason);
  }
  resume(reason: "lock" | "sleep"): void {
    this.hold.resume(reason);
  }
  permissionArmed(): boolean {
    return this.active && this.state.phase === "preparing" && this.readiness === "pending" && this.voice.permissionArmed();
  }
  private publish(patch: Partial<PttState>) {
    this.state = { ...this.state, ...patch };
    this.view.send(overlayState(this.state));
    if (patch.phase) this.trace("state-transition");
  }
  private trace(step: VoiceDiagnosticStep, code?: string, nativeMs?: number): void {
    this.diagnostic?.(step, code, {
      session: step === "controller-arming" || step === "controller-rejected" ? undefined : this.state.session,
      nativeMs,
      stopToFinalMs: step === "recorder-finalized" ? Math.round(performance.now() - this.stopAt) : undefined,
      callback: this.callback, attempt: this.attempt, phase: this.state.phase,
      elapsedMs: Math.round(performance.now() - this.activatedAt),
    });
  }
  private rejectStart(code: string, message: string): void {
    if (!this.active) return;
    if (this.handsFree && code === "hands-free-discard" && ["idle", "preparing", "listening", "stopping"].includes(this.state.phase)) {
      this.cancel(false, "", code);
      return;
    }
    // A native veto can arrive before Windows dispatches the conflicting shortcut.
    if (this.handsFree && (code === "extra-key-down" || code === "extra-modifier"))
      this.hold.suppressUntilRelease(this.settings().voice.shortcut);
    this.trace("failed", code);
    this.cancel(true, message, code);
  }
  overlayFocused(): void {
    if (!this.active) return;
    this.trace("overlay-focus", "overlay-focused");
    this.rejectStart("overlay-focused", "Voice window took focus. Return to your editor.");
  }
  helperDisconnected(): void {
    if (this.active) this.rejectStart("helper-disconnected", "Native helper disconnected. Recording stopped.");
    this.connection++;
  }
  private original = "";
  private handsFree = false;

  async begin(callback?: number, handsFree = false): Promise<void> {
    const stopping = this.active && handsFree && this.handsFree;
    const cancelPreparation = stopping && (this.state.phase === "idle" || this.state.phase === "preparing");
    if (this.active && !stopping) {
      if (this.handsFree !== handsFree) {
        const voice = this.settings().voice;
        this.hold.suppressUntilRelease(handsFree ? voice.handsFreeShortcut ?? "" : voice.shortcut);
      }
      this.diagnostic?.("controller-rejected", "active-session", { callback });
      return;
    }
    const settings = this.settings(),
      pref = { ...settings.voice };
    if (handsFree) {
      pref.shortcut = pref.handsFreeShortcut ?? "";
      pref.autoInsert = false;
    }
    if (!pref.enabled || !pref.shortcut) {
      this.diagnostic?.("controller-rejected", pref.enabled ? "empty-shortcut" : "disabled", { callback });
      return;
    }
    const requestedAt = performance.now();
    const connection = this.connection;
    const previous = this.generation;
    if (!(await this.hold.claim(pref.shortcut, callback))) return;
    const current = this.settings().voice;
    const binding = handsFree ? current.handsFreeShortcut : current.shortcut;
    if (connection !== this.connection || previous !== this.generation || !current.enabled || binding !== pref.shortcut || this.active !== stopping) {
      this.diagnostic?.("controller-rejected", "stale-registration", { callback });
      this.hold.retire();
      return;
    }
    // The second press must claim a fresh physical chord after a verified all-up sample.
    if (handsFree) this.hold.retire();
    if (stopping) {
      // The intent is fixed at the callback, before the asynchronous key sample.
      if (cancelPreparation) this.cancel(false, "", "stop-before-listening");
      else await this.stop(this.state.session);
      return;
    }
    this.cancel(false);
    this.handsFree = handsFree;
    const generation = this.generation;
    this.limit = false;
    this.sealing = undefined;
    this.received = false;
    this.readiness = "pending";
    this.active = true;
    this.attempt++;
    this.callback = callback;
    this.activatedAt = requestedAt;
    this.preferences = pref;
    this.trace("controller-arming");
    let session: string;
    try {
      ({ session } = this.voice.arm());
    } catch {
      this.trace("controller-rejected", "arm-failed");
      this.finish();
      return;
    }
    this.state = {
      ...this.state,
      session,
      handsFree,
      phase: "idle",
      text: "",
      deviceId: pref.deviceId,
      theme:
        settings.appearance.theme === "system" ? (this.dark() ? "dark" : "light") : settings.appearance.theme,
      reduceMotion: settings.appearance.reduceMotion,
      feedbackSound: pref.feedbackSound,
    };
    // Native validation and a deliberate hold precede all media access.
    this.trace("session-created", handsFree ? "hands-free" : "push-to-talk");
    this.trace("hold-claimed");
    this.trace("shortcut");
    let operation = "policy";
    this.watch(liveCapture.setupMs, "session-timeout");
    try {
      await this.beforeBegin();
      if (generation !== this.generation || !this.active) return;
      operation = "target";
      this.trace("policy-acknowledged");
      this.trace("target-request");
      const started = performance.now();
      const target = handsFree
        ? await this.native.beginVoice(session, pref.shortcut, false, !!this.diagnostic, true)
        : this.diagnostic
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
          this.cancel(false, "", code);
        } else this.rejectStart(code, voiceTargetMessage(code === "target-unavailable" && target.diagnostic === "app-policy" ? "app-policy" : code));
        return;
      }
      // Target validation counts toward the hold; neither check may be skipped.
      const remaining = handsFree ? 0 : Math.max(0, Math.ceil(pref.holdMs - (performance.now() - started)));
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      if (generation !== this.generation || !this.active) {
        void this.native.cancelVoice(session).catch(() => undefined);
        return;
      }
      this.trace("hold-threshold");
      if (!(await this.verifyHeld(session)) || !this.active || generation !== this.generation) return;

      this.insertable = target.insertable;
      this.rect = target.rect;
      operation = "overlay";
      this.trace("overlay-preparing");
      // The trusted microphone permission check requires the capture window to be visible.
      if (this.view.show(target.rect) === false) return this.cancel(false, "", "overlay-failed");
      if (generation !== this.generation || !this.active) return;
      this.publish({ phase: "preparing", message: feedback("recording").message });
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
    if (event.session !== this.state.session || !this.active) {
      this.trace("event-rejected", "stale-registration");
      return;
    }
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
    if (this.handsFree) {
      // A release must never finish hands-free. It indicates a mismatched helper.
      this.cancel(false, "", "unexpected-release");
      return;
    }
    this.trace("released", reason, event.nativeMs);
    if (this.state.phase === "listening") {
      this.stopRecording();
    } else if (this.state.phase === "idle" || this.state.phase === "preparing") {
      this.trace("released-before-listening");
      this.cancel(false, "", "released-before-listening");
    }
  }
  private sealing?: Promise<boolean>;
  private received = false;
  private limit: false | "duration" | "size" = false;
  private stopAt = 0;

  private watch(ms: number, reason: "session-timeout" | "finalization-timeout" | "capture-timeout") {
    if (this.timer) clearTimeout(this.timer);
    const generation = this.generation;
    this.timer = setTimeout(() => {
      if (generation === this.generation && this.active)
        this.rejectStart(reason, reason === "finalization-timeout" ? "Recording did not finish. Try again." : "Voice session timed out. Try again.");
    }, ms);
  }
  async stop(session: string): Promise<void> {
    if (!this.active || !this.handsFree || session !== this.state.session) return;
    if (this.state.phase === "preparing") return this.cancel(false, "", "stop-before-listening");
    if (this.state.phase !== "listening") return this.trace("event-rejected", "duplicate-stop");
    this.stopRecording();
    await this.sealing;
  }
  private stopRecording(): void {
    // Signal the recorder immediately. Only dispatch waits for the native acknowledgement.
    const session = this.state.session;
    this.stopAt = performance.now();
    this.watch(liveCapture.handoffMs, "finalization-timeout");
    if (this.handsFree || this.limit) {
      this.sealing = this.native.voiceGesture(this.preferences!.shortcut, session, true)
        .catch(() => "unknown").then(result => {
          if (!this.active || session !== this.state.session) return false;
          if (result === "sealed") return true;
          this.rejectStart("native-session-invalidated", "Recording stopped. Could not verify the original session.");
          return false;
        });
    }
    this.publish({ phase: "stopping", message: this.limit === "size" ? "Size limit. Stopping…" : this.limit ? "Recording limit reached. Stopping…" : "Stopping…" });
    this.trace("stop-requested");
  }
  private async verifyHeld(session: string): Promise<boolean> {
    const result = await this.native.voiceGesture(this.preferences!.shortcut, session).catch(() => "unknown");
    if (!this.active || this.state.session !== session) return false;
    if (result === (this.handsFree ? "latched" : "held")) return true;
    if (result === "released" || result === "primary-released" || result === "modifier-released") {
      this.trace("released-before-listening", result === "released" ? undefined : result);
      this.cancel(false, "", result === "released" ? "released-before-listening" : result);
    } else {
      const reason = NativeHoldDiagnosticSchema.safeParse(result);
      const code = reason.success ? reason.data : "keys-not-held";
      this.rejectStart(code, voiceTargetMessage(code));
    }
    return false;
  }
  async report(event: PttEvent): Promise<boolean | void> {
    if (event.type === "tracks-ended") {
      if (event.session === this.state.session) this.trace("tracks-ended");
      else this.trace("event-rejected", "stale-registration");
      return;
    }
    if (!this.active || event.session !== this.state.session) {
      this.trace("event-rejected", "stale-registration");
      if (event.type === "audio") event.audio.fill(0);
      return;
    }
    if (event.type === "limit") {
      if (this.state.phase !== "listening" && this.state.phase !== "stopping") return;
      this.limit = event.reason;
      this.insertable = false;
      this.trace("capture-limit", event.reason);
      if (this.state.phase === "listening") this.stopRecording();
      return;
    }
    if (event.type === "stream-ready") {
      if (this.state.phase !== "preparing" || this.readiness !== "pending") return false;
      this.readiness = "checking";
      this.trace("stream-ready");
      if (!(await this.verifyHeld(event.session)) || !this.active || this.state.session !== event.session) return false;
      this.readiness = "authorized";
      return true;
    }
    if (event.type === "listening") {
      if (this.state.phase === "preparing" && this.readiness === "authorized") {
        this.readiness = "checking";
        this.trace("recorder-started");
        if (!(await this.verifyHeld(event.session)) || !this.active || this.state.session !== event.session) return false;
        if (this.prepareTimer) clearTimeout(this.prepareTimer);
        this.prepareTimer = null;
        this.watch(liveCapture.durationMs + liveCapture.handoffMs, "capture-timeout");
        this.trace("microphone-ready");
        this.publish({ phase: "listening", message: this.handsFree ? "Hands-free" : "Release shortcut to finish" });
        this.trace("listening");
        return true;
      }
      return false;
    }
    if (event.type === "error") {
      if (!["preparing", "listening", "stopping"].includes(this.state.phase)) return;
      const messages = {
        permission: feedback("permission").message,
        device: "Microphone unavailable. Reconnect your microphone or choose another in Voice typing.",
        recording: feedback("interrupted").message,
        empty: "No speech detected. Hold the shortcut and speak.",
      };
      this.rejectStart("microphone-" + event.reason, messages[event.reason]);
      return;
    }
    if (this.state.phase !== "stopping" || this.received) {
      this.trace("event-rejected", "unexpected-audio");
      event.audio.fill(0);
      return;
    }
    const generation = this.generation,
      pref = this.preferences!;
    this.received = true;
    this.trace("recorder-finalized");
    if (this.sealing && (!(await this.sealing) || generation !== this.generation || !this.active)) {
      event.audio.fill(0);
      return;
    }
    this.watch(liveCapture.processingMs, "session-timeout");
    this.publish({ phase: "transcribing", message: this.limit ? "Limit reached. Transcribing…" : "Transcribing…" });
    this.trace("processing");
    this.trace("audio-received");
    if (!pref.showOverlay) this.view.hide();
    const original = await this.voice.transcribe(event);
    if (generation !== this.generation) return;
    if (!original.ok) {
      this.trace("failed", "transcription-failed");
      this.cancel(true, original.error, "transcription-failed");
      return;
    }
    this.original = original.text;
    this.publish({ text: original.text });
    this.trace("transcript-available");
    let text = original.text;
    if (pref.mode !== "original" || pref.output !== "preserve") {
      if (pref.mode === "custom" && !pref.instruction.trim()) {
        this.review("Add custom instructions in Voice typing. Original ready to copy.");
        return;
      }
      this.publish({ phase: "improving", message: "Formatting…" });
      const result = await this.voice.improve({
        session: event.session,
        mode: pref.mode,
        output: pref.output,
        instruction: pref.instruction,
      });
      if (generation !== this.generation) return;
      if (!result.ok) {
        this.trace("failed", "output-failed");
        this.review(pref.output === "preserve" ? "Writing improvement failed. Review or copy the original." : "Conversion failed. Review or copy the original.");
        return;
      }
      text = result.text;
      this.publish({ text, processed: pref.output === "preserve" ? "Improved text" : "Converted text" });
    }
    this.trace("processing-complete");
    if (pref.autoInsert && this.insertable) {
      this.publish({ phase: "inserting", message: feedback("inserting").message });
      try {
        const result = await this.native.insertVoice(event.session, text);
        if (generation !== this.generation) return;
        if (result.inserted && result.reason === "inserted") {
          this.trace("inserted");
          this.finish();
          this.confirm("Inserted");
          return;
        }
        if (!result.inserted && ["copy-only", "target-changed", "clipboard-or-target-changed", "helper-unavailable"].includes(result.reason)) {
          this.review("Insertion unavailable. Check the original editor and clipboard before pasting.");
        } else {
          this.review(feedback("uncertain").message);
        }
      } catch {
        if (generation === this.generation) this.review(feedback("uncertain").message);
      }
    } else {
      this.review(feedback(this.handsFree ? "handsFree" : pref.autoInsert ? "caret" : "disabled").message);
    }
  }
  private finish() {
    if (!this.active) return;
    this.active = false;
    this.hold.retire();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.prepareTimer) clearTimeout(this.prepareTimer);
    this.prepareTimer = null;
    if (this.state.session) {
      const session = this.state.session;
      const cleanup = this.native.cancelVoice(session);
      void cleanup.then(
        () => this.diagnostic?.("hold-cleanup", "acknowledged", { session }),
        () => this.diagnostic?.("hold-cleanup", "unconfirmed", { session }),
      );
    }
  }
  private review(message: string) {
    this.finish();
    this.voice.cancel();
    this.publish({ phase: "review", message: this.limit === "size" ? "Audio size limit reached. " + message : this.limit ? "Recording limit reached. " + message : message });
    this.view.show(this.rect);
    this.trace("copy-available");
  }
  private confirm(message: "Inserted" | "Copied"): void {
    const generation = this.generation;
    this.original = "";
    this.voice.cancel();
    this.publish({ phase: "completed", message, text: "", processed: undefined });
    this.view.show(this.rect);
    this.hideTimer = setTimeout(() => {
      if (generation !== this.generation) return;
      this.trace("overlay-dismissed");
      this.cancel(false);
    }, 500);
  }
  cancel(visible = false, message = "", reason = "controller-cancel-requested"): void {
    // finish() retires this session synchronously. Late cleanup cannot replace its first reason.
    if (this.active) this.trace("session-cancelled", reason);
    this.generation++;
    this.copyRequest = null;
    this.finish();
    this.voice.cancel();
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
    if (visible && this.state.session) {
      if (this.state.phase === "inserting") message = feedback("uncertain").message;
      if (this.state.phase === "improving") message += " Processing interrupted. Review the original.";
      this.publish({ phase: this.state.text ? "review" : "error", message });
      this.view.show(this.rect);
    } else {
      this.original = "";
      this.publish({ phase: "cancelled", message, text: "", processed: undefined });
      this.view.hide();
    }
  }
  reveal() {
    if (this.active || this.state.phase !== "review" || !this.original) return null;
    return { original: this.original, result: this.state.processed ? this.state.text : "" };
  }
  async copy(original = false): Promise<boolean> {
    const text = original ? this.original : this.state.text;
    if (this.state.phase !== "review" || !text || this.active || this.copyRequest || this.hideTimer) return false;
    const generation = this.generation;
    const request = Symbol("copy");
    this.copyRequest = request;
    const ok = await this.native.copyText(text).catch(() => false);
    // Close and a new session both invalidate pending feedback and dismissal.
    if (generation !== this.generation || this.copyRequest !== request) return ok;
    this.copyRequest = null;
    this.trace(ok ? "copied" : "copy-failed");
    if (ok) this.confirm("Copied");
    else if (!this.state.message.startsWith("Copy failed."))
      this.publish({ message: "Copy failed. Check the clipboard. " + this.state.message });
    return ok;
  }
}
