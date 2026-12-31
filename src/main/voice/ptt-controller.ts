import { failureMessage, translationTimer } from "./translation-feedback";
import { fitsVoiceBudget } from "./smart-format";
import { knownModel } from "./speech-policy";
import type { SegmentJob } from "./segment-job";
import { validateSegment } from "../../shared/audio-segments";
import type { RecoveryAction } from "../../shared/recovery";
import { feedback } from "../../shared/editor-capability";
/** Main-owned background voice lifecycle; no renderer can arm itself or supply insertion text. */
import { liveCapture, rate } from "../../shared/capture-policy";
import { PhysicalHold } from "./physical-hold";
import type { Settings } from "../../shared/settings/settings";
import { NativeHoldDiagnosticSchema, overlayState } from "../../shared/voice-ptt";
import type { NativeVoiceBegin, NativeVoiceEvent, VoiceGesture, PttEvent, PttState } from "../../shared/voice-ptt";
import type { VoiceSession } from "./voice-session";
import { optionalFormatting, type VoiceRecovery } from "../../shared/voice";
import { voiceTargetMessage } from "./target-message";
import type { VoiceDiagnosticStep, VoiceDiagnosticTrace } from "./hold-diagnostics";
// Native protocol strings are untrusted. Only fixed application codes may enter the diagnostic log.
const knownTargetReasons = new Set([
  "busy", "target-unavailable", "target-or-monitor-unavailable", "released-or-target-changed",
  "app-protected", "app-elevated", "own-window",
  "password-field", "password-status-unverified", "read-only-field", "editable-range-unverified", "accessibility-timeout",
  "target-changed", "unsafe-or-unsupported-field", "adapter-unavailable", "adapter-timeout",
  "word-document-unverified", "word-native-document-focus-unverified", "word-nativeom-unavailable",
  "word-protected-read-only-or-inactive", "word-range-protection-unverified", "word-document-or-pane-changed",
]);
/**
 * The editor lost focus or could not be verified any more. Capture ends and insertion is off, but the part that was
 * recorded for the verified editor waits for an explicit decision. Every other veto (app rules, protected fields, secure
 * desktop, conflicting keys, a lost helper, unknown codes) keeps its discard behaviour.
 */
const interruptions = new Set([
  "foreground-changed", "native-focus-changed", "editor-focus-unverified", "foreground-check-failed",
  "overlay-focused",
]);
const clock = (seconds: number) =>
  String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
const windowSwitched = "Recording stopped because you switched windows. Nothing has been sent.";
export interface PttNative {
  voiceGesture(shortcut: string, session?: string, finish?: boolean, lockShortcut?: string): Promise<VoiceGesture>;
  beginVoice(id: string, shortcut: string, autoInsert: boolean, diagnostics?: boolean, handsFree?: boolean, minutes?: number): Promise<NativeVoiceBegin>;
  cancelVoice(id: string): Promise<void>;
  insertVoice(id: string, text: string): Promise<{ inserted: boolean; reason: string; method?: "direct-edit" | "unicode-input" | "guarded-paste" }>;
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
    voice.onExpired = () => this.expired();
  }
  /** Set while a recording that lost its editor is being finalized. */
  private holding = "";
  private expired(): void {
    if (this.active || !this.state.recovery) return;
    this.cancel(false);
    this.publish({ phase: "error", message: "Five minutes are over. The recording and its text were deleted." });
    this.view.show(this.rect);
  }
  /** End capture now and keep what was already recorded. Returns false when there is nothing to keep. */
  private interrupt(code: string, message: string): boolean {
    if (this.holding) return true;
    if (!this.active || this.state.phase !== "listening") return false;
    this.trace("session-cancelled", code);
    this.holding = message;
    this.insertable = false;
    this.stopAt = performance.now();
    this.watch(this.preferences!.minutes > 2 ? 10000 : liveCapture.handoffMs, "finalization-timeout");
    this.publish({ phase: "stopping", message: "Stopping…" });
    return true;
  }
  private detached = false;
  /** The editor went away after the user finished the recording. The text can be reviewed, never inserted. */
  private detach(code: string): boolean {
    if (!this.active || this.holding || !["stopping", "transcribing", "improving"].includes(this.state.phase)) return false;
    this.trace("native-cancelled", code);
    this.insertable = false;
    this.detached = true;
    return true;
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
    if (this.detach("overlay-focused") || this.interrupt("overlay-focused", "Recording stopped because the editor lost focus. Nothing has been sent.")) return;
    this.rejectStart("overlay-focused", "Go back to your text field and try again.");
  }
  helperDisconnected(): void {
    this.releaseTarget();
    const code = "helper-disconnected";
    // Without the helper no app rule can be checked, so capture is discarded. Text already being processed stays.
    if (this.active && (this.state.phase === "stopping" || !this.detach(code)))
      this.rejectStart(code, "Recording stopped because a part of TypeEase AI had to restart. Try again.");
    this.connection++;
  }
  private original = "";
  private handsFree = false;

  private job?: SegmentJob;
  private files: ReturnType<typeof validateSegment>[] = [];
  private clearFiles() {
    for (const file of this.files) if (file.audio.byteLength) file.audio.fill(0);
    this.files = [];
  }
  async manual(rect: NativeVoiceBegin["rect"]) {
    if (this.state.recovery || (this.job && !this.active)) {
      this.view.show(this.rect);
      throw new Error("Copy or discard the finished dictation first.");
    }
    if (this.active || this.settings().voice.minutes <= 2)
      throw new Error("Finish the active dictation first.");
    await this.begin(undefined, true, rect);
    if (!this.active || !this.state.manual) throw new Error("Voice overlay unavailable.");
    return { session: this.state.session, overlay: true };
  }
  manualBlur() {
    // Processing that the user already requested goes on. Its text waits for review in the overlay.
    const { manual, phase } = this.state;
    if (manual && this.active && phase !== "stopping" && !this.interrupt("foreground-changed", windowSwitched)) this.cancel();
  }
  async begin(callback?: number, handsFree = false, manual?: NativeVoiceBegin["rect"]): Promise<void> {
    if (this.state.recovery) {
      this.publish({ message: "Copy or discard this dictation before starting another." });
      this.view.show(this.rect);
      return;
    }
    if (this.job || (this.active && this.state.manual)) return;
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
    }
    if (manual) pref.autoInsert = false;
    if (!pref.enabled || (!manual && !pref.shortcut)) {
      this.diagnostic?.("controller-rejected", pref.enabled ? "empty-shortcut" : "disabled", { callback });
      return;
    }
    const requestedAt = performance.now();
    const connection = this.connection;
    const previous = this.generation;
    if (!manual && !(await this.hold.claim(pref.shortcut, callback))) return;
    const current = this.settings().voice;
    const binding = handsFree ? current.handsFreeShortcut : current.shortcut;
    if (connection !== this.connection || previous !== this.generation || !current.enabled || current.minutes !== pref.minutes || (!manual && binding !== pref.shortcut) || this.active !== stopping) {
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
    this.holding = "";
    this.detached = false;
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
      minutes: pref.minutes,
      manual: !!manual,
      locked: false,
      cancelledByUser: false,
      scale: settings.appearance.interfaceScale / 100,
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
      if (!manual) await this.beforeBegin();
      if (generation !== this.generation || !this.active) return;
      operation = "target";
      this.trace("policy-acknowledged");
      this.trace("target-request");
      const started = performance.now();
      const target: NativeVoiceBegin = manual
        ? { ok: true, rect:manual, insertable:false, reason:"manual" }
        : pref.minutes > 2
        ? await this.native.beginVoice(session, pref.shortcut, pref.autoInsert, !!this.diagnostic, handsFree, pref.minutes)
        : handsFree
        ? await this.native.beginVoice(session, pref.shortcut, pref.autoInsert, !!this.diagnostic, true)
        : this.diagnostic
        ? await this.native.beginVoice(session, pref.shortcut, pref.autoInsert, true)
        : await this.native.beginVoice(session, pref.shortcut, pref.autoInsert);
      if (generation === this.generation) {
        if (target.operation) this.trace("native-operation", target.operation, target.nativeMs);
        this.trace("native-hold", target.diagnostic ?? "detail-unavailable", target.nativeMs);
        if (target.adapter) this.trace("target-adapter", target.adapter);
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
        } else this.rejectStart(code, voiceTargetMessage(code));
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
      if (pref.minutes > 2 && !knownModel(current.provider, current.model)) {
        this.rejectStart("unsupported-model", "Choose a supported transcription model in Voice typing before recording. Try " +
          (current.provider === "groq" ? "whisper-large-v3-turbo." : "gpt-4o-mini-transcribe."));
        return;
      }
      operation = "overlay";
      this.trace("overlay-preparing");
      // The trusted microphone permission check requires the capture window to be visible.
      if (this.view.show(target.rect) === false) return this.cancel(false, "", "overlay-failed");
      if (generation !== this.generation || !this.active) return;
      this.publish({ phase: "preparing", message: feedback(this.insertable ? "recording" : "reviewing").message });
      this.trace("overlay-shown");
      this.trace("microphone-request");
      this.prepareTimer = setTimeout(
        () => this.rejectStart("microphone-timeout", "The microphone did not start in time. Try again."),
        12_000,
      );
    } catch (error) {
      if (generation === this.generation) {
        const timeout = error instanceof Error && error.name === "RpcTimeoutError";
        const busy = error instanceof Error && error.message === "Busy";
        const message = operation === "policy"
          ? "TypeEase could not check your app settings. Restart TypeEase AI and try again."
          : timeout ? "The app did not answer in time. Try again."
          : busy ? voiceTargetMessage("busy") : "The voice shortcut is not ready. Use the Voice typing button instead.";
        this.rejectStart(operation + (timeout ? "-timeout" : busy ? "-busy" : "-failed"), message);
      }
    }
  }
  nativeEvent(event: NativeVoiceEvent): void {
    if (event.session === this.pendingTarget && event.phase === "cancelled") {
      this.pendingTarget = undefined;
      this.insertable = false;
      this.trace("native-cancelled", "target-changed");
      return;
    }
    if (event.session !== this.state.session || !this.active) {
      this.trace("event-rejected", "stale-registration");
      return;
    }
    const parsed = NativeHoldDiagnosticSchema.safeParse(event.reason);
    const reason = event.diagnostic ?? (parsed.success ? parsed.data : undefined);
    if (event.phase === "cancelled") {
      if (reason && interruptions.has(reason) && this.detach(reason)) return;
      this.trace("native-cancelled", reason ?? "detail-unavailable", event.nativeMs);
      if (this.holding) return;
      if (reason && interruptions.has(reason) && this.interrupt(reason, reason === "foreground-changed" ? windowSwitched :
        "Recording stopped because the editor lost focus. Nothing has been sent.")) return;
      this.rejectStart(
        reason ?? "native-session-invalidated",
        this.state.text
          ? "Recording stopped. Copy the text you want to keep."
          : reason ? voiceTargetMessage(reason) : "TypeEase lost track of your text field.",
      );
      return;
    }
    if (this.holding) return;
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
  private recordingAt = 0;

  private watch(ms: number, reason: "session-timeout" | "finalization-timeout" | "capture-timeout") {
    if (this.timer) clearTimeout(this.timer);
    const generation = this.generation;
    this.timer = setTimeout(() => {
      if (generation === this.generation && this.active)
        this.rejectStart(reason, reason === "finalization-timeout" ? "Recording did not finish. Try again." : "The recording took too long. Try again.");
    }, ms);
  }
  private locking?: string;
  async lock(session: string): Promise<boolean> {
    const pref = this.preferences;
    if (!this.active || !pref || this.handsFree || this.locking || session !== this.state.session ||
        this.state.phase !== "listening") return false;
    this.locking = session;
    try {
      const result = await this.native.voiceGesture(pref.shortcut, session, false, pref.handsFreeShortcut ?? "")
        .catch(() => "unknown");
      if (!this.active || session !== this.state.session || this.state.phase !== "listening") return false;
      if (result !== "latched") {
        // A release already won. Let its normal native event finalize the clip.
        if (!["released", "primary-released", "modifier-released"].includes(result))
          this.rejectStart("native-session-invalidated", "Hands-free mode could not start. The recording was cancelled.");
        return false;
      }
      this.handsFree = true;
      this.hold.retire();
      this.publish({ handsFree: true, locked: true, message: "Hands-free" });
      return true;
    } finally {
      if (this.locking === session) this.locking = undefined;
    }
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
    this.watch(this.preferences!.minutes > 2 ? 10000 : liveCapture.handoffMs, "finalization-timeout");
    if (!this.state.manual && (this.handsFree || this.limit)) {
      this.sealing = this.native.voiceGesture(this.preferences!.shortcut, session, true)
        .catch(() => "unknown").then(result => {
          if (!this.active || session !== this.state.session) return false;
          // The user already stopped. A focus change that wins this race only removes insertion.
          if (result === "sealed" || this.detached || (interruptions.has(result) && this.detach(result))) return true;
          this.rejectStart("native-session-invalidated", "Recording stopped. TypeEase lost track of your text field.");
          return false;
        });
    }
    this.publish({ phase: "stopping", message: this.limit === "size" ? "Size limit reached. Stopping…" : this.limit ? "Recording limit reached. Stopping…" : "Stopping…" });
    this.trace("stop-requested");
  }
  private async verifyHeld(session: string): Promise<boolean> {
    if (this.state.manual) return this.active && this.state.session === session;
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
      if (event.type === "segment") event.file.audio.fill(0);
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
        this.trace("recorder-started", event.restarts ? "clock-restarted" : undefined);
        if (!(await this.verifyHeld(event.session)) || !this.active || this.state.session !== event.session) return false;
        if (this.prepareTimer) clearTimeout(this.prepareTimer);
        this.prepareTimer = null;
        this.recordingAt = performance.now();
        const minutes = this.preferences!.minutes;
        if (minutes > 2) {
          if (this.timer) clearTimeout(this.timer);
          this.timer = setTimeout(() => {
            if (this.active && this.state.session === event.session && this.state.phase === "listening") {
              this.limit = "duration";
              this.stopRecording();
            }
          }, minutes * 60000 + 1000);
        } else this.watch(liveCapture.durationMs + liveCapture.handoffMs, "capture-timeout");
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
        permission: "Microphone access is unavailable. Check your microphone settings.",
        muted: "The microphone is muted. Unmute it and try again.",
        ended: "The microphone stopped. Check that it is connected and try again.",
        device: "No microphone found. Connect it again or choose another one in Voice typing.",
        recording: feedback("interrupted").message,
        empty: "No speech detected. Hold the shortcut and speak.",
      };
      if (event.fault) this.trace("capture-fault", event.fault);
      this.rejectStart("microphone-" + event.reason, messages[event.reason]);
      return;
    }
    if (event.type === "segment" || event.type === "finalized") {
      const seconds = this.preferences!.minutes * 60;
      if (seconds <= 120 || this.state.phase !== "stopping" || this.received) {
        if (event.type === "segment") event.file.audio.fill(0);
        return false;
      }
      const generation = this.generation;
      try {
        if (event.type === "segment") {
          this.files.push(validateSegment(event.session, seconds, event.file.endFrame, this.files.length, event.file));
          return true;
        }
        this.received = true;
        this.trace("recorder-finalized");
        if (this.sealing && (!(await this.sealing) || generation !== this.generation || !this.active)) return false;
        // Retire capture timers, keeping only the monitored original target until first delivery.
        if (this.insertable && this.preferences!.autoInsert && !this.limit && !this.holding)
          this.pendingTarget = event.session;
        this.finish(!!this.pendingTarget);
        let initialReview: Partial<PttState> | undefined;
        let initial = true;
        const capturedMs = event.stopFrame * 1000 / rate;
        // The limit watchdog has a grace interval. Never expect frames beyond the configured cap.
        const expectedMs = Math.min(seconds * 1000, this.stopAt - this.recordingAt);
        const shortfall = expectedMs - capturedMs > 500;
        const notice = shortfall
          ? "Some sound was lost. Check for missing words. "
          : this.limit ? "Limit reached. " : "";
        const job = this.job = this.voice.extended(event.session, patch => {
          if (generation !== this.generation || this.job !== job) return;
          if (initial && patch.phase === "review") {
            initialReview = patch;
            return;
          }
          if (patch.phase === "error" || patch.phase === "cancelled") this.releaseTarget();
          const message = patch.phase === "review" ? notice + patch.message : patch.message;
          this.publish({...patch,message});
          if (patch.phase === "review" || patch.phase === "error") this.view.show(this.rect);
          if (patch.phase === "error" || patch.phase === "cancelled") {
            this.job = undefined;
            this.voice.cancel();
            if (patch.phase === "cancelled") this.view.hide();
          }
        }, this.diagnostic);
        await job.run(()=>({session:event.session,seconds,stopFrame:event.stopFrame,files:this.files,
          reason:event.stopFrame === seconds * rate ? "duration":"stop", release:()=>this.clearFiles()}), this.holding);
        initial = false;
        if (generation !== this.generation || this.job !== job) return false;
        if (!initialReview) throw Error("Missing result");
        const text = job.firstDelivery();
        let reason = initialReview.message;
        if (text && !shortfall) {
          if (!["complete", "skipped"].includes(job.accounting.formatStatus)) this.trace("original-fallback");
          reason = await this.deliver(event.session, text);
          if (generation !== this.generation || this.job !== job) return false;
          if (!reason) {
            this.releaseTarget();
            job.dismiss();
            this.job = undefined;
            this.confirm("Inserted");
            return true;
          }
        }
        this.releaseTarget();
        this.publish({ ...initialReview, message: notice + reason });
        this.view.show(this.rect);
        return true;
      } catch {
        if (event.type === "segment") event.file.audio.fill(0);
        if (generation === this.generation) this.cancel(true, "The recording could not be used. Check your voice typing settings and try again.");
        return false;
      }
    }
    if (this.preferences!.minutes > 2 || this.state.phase !== "stopping" || this.received) {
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
    if (this.holding) {
      const held = this.voice.keep(event);
      if (!held.ok && held.recovery) this.keepClip(this.holding, held.recovery);
      else this.cancel(true, "Recording stopped. Start again in your text field.", "native-session-invalidated");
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
      if (original.recovery) this.keepClip(original.error + " Recording kept.", original.recovery);
      else this.cancel(true, original.error, "transcription-failed");
      return;
    }
    await this.useTranscript(event.session, original.text, pref, generation, false);
  }
  /** Offer a kept recording. Same review card and actions as the longer recording modes. */
  private keepClip(message: string, clip: VoiceRecovery): void {
    this.finish();
    const wake = clip.waitSeconds;
    this.publish({
      phase: "review",
      message,
      text: "",
      processed: undefined,
      recovery: {
        revision: (this.state.recovery?.revision ?? 0) + 1,
        gaps: [{ sequence: 0, range: "00:00–" + clock(clip.seconds), eligible: true, unknown: clip.uncertain }],
        available: false,
        busy: false,
        format: false,
        held: clip.held || undefined,
        waitSeconds: wake,
        expiresAt: clip.expiresAt,
      },
    });
    this.view.show(this.rect);
    clearTimeout(this.wakeTimer);
    if (!wake) return;
    const kept = this.state.recovery;
    this.wakeTimer = setTimeout(() => {
      if (kept && this.state.recovery === kept) this.publish({ recovery: { ...kept, waitSeconds: 0 } });
    }, wake * 1000);
  }
  private wakeTimer?: ReturnType<typeof setTimeout>;
  /** Transcribe a kept recording after an explicit choice. Its text is for review and Copy only. */
  private async retryClip(action: Extract<RecoveryAction, { action: "retry" }>, pref: Settings["voice"]): Promise<boolean> {
    const current = this.state.recovery;
    const gap = current?.gaps[0];
    if (!current || current.busy || !gap?.eligible || current.waitSeconds > 0 || !this.voice.recovery ||
        (gap.unknown && !action.confirmCharge)) return false;
    const generation = this.generation;
    this.publish({ message: "Transcribing…", recovery: { ...current, busy: true, revision: current.revision + 1 } });
    const answer = await this.voice.retry(action.session, action.confirmCharge);
    if (generation !== this.generation) return false;
    if (answer.ok) await this.useTranscript(action.session, answer.text, pref, generation, true);
    else if (answer.recovery) this.keepClip(answer.error + " Recording kept.", answer.recovery);
    else this.cancel(true, answer.error, "transcription-failed");
    return true;
  }
  /** Format and deliver one transcript. A recovered transcript is never inserted. */
  private async useTranscript(
    session: string,
    original: string,
    pref: Settings["voice"],
    generation: number,
    recovered: boolean,
  ): Promise<void> {
    this.original = original;
    this.publish({ text: original });
    this.trace("transcript-available");
    let text = original;
    if (pref.mode !== "original" || pref.output !== "preserve") {
      if (pref.mode === "custom" && !pref.instruction.trim()) {
        this.review("Add your custom instructions in Voice typing. You can copy your words as spoken.");
        return;
      }
      this.publish({ phase: "improving", message: pref.output === "preserve" ? "Formatting…" : "Processing…" });
      const timer = translationTimer(pref.output, message => {
        if (generation === this.generation && this.state.phase === "improving") this.publish({ message });
      });
      this.trace("format-start");
      this.formatRoute = JSON.stringify(this.settings().ai);
      const result = await this.voice.improve({
        session,
        mode: pref.mode,
        output: pref.output,
        instruction: pref.instruction,
      }).finally(() => clearTimeout(timer));
      if (generation !== this.generation) return;
      this.trace("format-end", result.ok ? undefined : result.formatIssue ?? "output-failed");
      if (!result.ok) {
        // Only the very first complete, same-language Smart result can use the original.
        // Delivery consumes the original target even on uncertain native outcomes.
        if (!recovered && optionalFormatting(pref) && pref.autoInsert && !this.state.manual && !this.limit) {
          this.trace("original-fallback");
          const reason = await this.deliver(session, original);
          if (generation !== this.generation) return;
          if (reason) this.review(reason);
          else {
            this.finish();
            this.confirm("Inserted");
          }
          return;
        }
        const eligible = fitsVoiceBudget(this.original, pref.output, this.voice.writingLimit);
        this.finish();
        if (!eligible) this.voice.cancel();
        this.publish({
          phase: "review",
          message: eligible
            ? failureMessage(pref.output, result.formatIssue)
            : "This text is too long to format. You can copy your words for five minutes.",
          recovery: {
            revision: (this.state.recovery?.revision ?? 0) + 1, translation: pref.output !== "preserve" || undefined,
            format: eligible && result.formatIssue !== "voice-route", busy: false, available: true,
            waitSeconds: 0, gaps: [], expiresAt: Date.now() + 300000,
          },
        });
        this.view.show(this.rect);
        this.reviewTimer = setTimeout(() => {
          if (generation !== this.generation || !this.state.recovery) return;
          this.cancel(false);
          this.publish({ phase: "error", message: "Five minutes are over. The text was deleted." });
          this.view.show(this.rect);
        }, 300000);
        return;
      }
      text = result.text;
      this.publish({ text, processed: pref.output === "preserve" ? "Improved text" : "Converted text" });
    }
    this.trace("processing-complete");
    if (recovered) {
      this.state = { ...this.state, recovery: undefined };
      this.review("Text recovered. Check it before you copy it.");
      return;
    }
    const reason = await this.deliver(session, text);
    if (generation !== this.generation) return;
    if (reason) this.review(pref.output === "preserve" ? reason : `Translation complete. ${reason}`);
    else {
      this.finish();
      this.confirm("Inserted");
    }
  }

  private async deliver(session: string, text: string): Promise<string> {
    const started = performance.now();
    let outcome = "review-only";
    try {
      return await this.tryDelivery(session, text, (reason) => { outcome = reason; });
    } finally {
      this.diagnostic?.("delivery", outcome, {
        transcriptUnits: text.length, recordingMs: Math.round(this.stopAt - this.recordingAt),
        elapsedMs: Math.round(performance.now() - started),
      });
    }
  }

  private async tryDelivery(session: string, text: string, report: (reason: string) => void): Promise<string> {
    const current = this.settings().voice;
    if (this.state.manual) return "Recordings you start here are not inserted. Copy your text.";
    if (!this.preferences?.autoInsert || !current.autoInsert) return feedback("disabled").message;
    if (current.mode !== this.preferences.mode || current.output !== this.preferences.output)
      return "Your output settings changed. Review the text before copying.";
    if (this.limit) return "Check the text before you copy it.";
    if (!current.enabled || !this.insertable || (this.job && this.pendingTarget !== session))
      return "Your text is ready. Copy your text, then paste it where you want it.";
    if (text.length > 12000) return "This text is too long to insert. Copy it instead.";
    this.publish({ phase: "inserting", message: feedback("inserting").message });
    try {
      report("insertion-unverified-check-target");
      const result = await this.native.insertVoice(session, text);
      report(result.reason);
      if (result.method) this.trace("delivery-method", result.method);
      if (result.reason === "editor-limits") return "This field cannot take the full text. Copy it instead.";
      if (result.inserted && result.reason === "inserted") {
        this.trace("inserted");
        return "";
      }
      if (!result.inserted) {
        if (result.reason === "target-changed") return "Your text field or cursor changed. Check it before you paste.";
        if (result.reason === "input-not-applied")
          return "This app didn’t accept the text and your field looks unchanged. Copy the text instead.";
        if (result.reason === "input-interrupted")
          return "Your text field lost focus while TypeEase was typing. Part of the text may be there. Check it before you copy.";
        if (result.reason === "copy-only") return "The original cursor is no longer verified. Copy your text instead.";
        if (result.reason === "clipboard-not-restorable")
          return "TypeEase couldn’t preserve everything on your clipboard. Copy the text when you’re ready.";
        if (result.reason === "clipboard-busy") return "Your clipboard was busy. Copy the text when you’re ready.";
        if (result.reason === "clipboard-changed") return "Your clipboard changed. Copy the text when you’re ready.";
        if (result.reason === "clipboard-or-target-changed")
          return "TypeEase couldn’t safely paste into this field while protecting your clipboard. Check the field before copying.";
        if (result.reason === "helper-unavailable") return "The Windows helper is unavailable. Copy your text instead.";
      }
    } catch { /* Delivery may have taken place. Never retry. */ }
    return feedback("uncertain").message;
  }

  private pendingTarget?: string;
  private releaseTarget() {
    const id = this.pendingTarget;
    this.pendingTarget = undefined;
    if (id) void this.native.cancelVoice(id).catch(() => undefined);
  }
  private finish(retain = false) {
    if (!retain) this.releaseTarget();
    if (!this.active) return;
    this.active = false;
    this.hold.retire();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.prepareTimer) clearTimeout(this.prepareTimer);
    this.prepareTimer = null;
    if (!retain && this.state.session && !this.state.manual) {
      const session = this.state.session;
      const cleanup = this.native.cancelVoice(session);
      void cleanup.then(
        () => this.diagnostic?.("hold-cleanup", "acknowledged", { session }),
        () => this.diagnostic?.("hold-cleanup", "unconfirmed", { session }),
      );
    }
  }
  private formatRoute = "";
  private reviewTimer?: ReturnType<typeof setTimeout>;
  async recover(action: RecoveryAction) {
    if (this.job) return this.job.recover(action);
    const { recovery, session, phase } = this.state;
    const pref = this.preferences;
    if (
      !recovery ||
      phase !== "review" ||
      action.session !== session ||
      action.revision !== recovery.revision ||
      !pref
    )
      return false;
    if (action.action === "discard") {
      this.cancel(false);
      return true;
    }
    if (action.action === "abort" && recovery.busy && recovery.gaps.length) {
      // retryClip() publishes the kept recording again as soon as the request ends.
      this.voice.abortRetry();
      return true;
    }
    if (action.action === "retry") return this.retryClip(action, pref);
    if (action.action === "abort" && recovery.busy) {
      this.voice.suspend();
      this.publish({
        message: "Cancelled. You can still copy your words.",
        recovery: { ...recovery, busy: false, revision: recovery.revision + 1 },
      });
      return true;
    }
    if (
      action.action !== "format" ||
      !action.confirmCharge ||
      !recovery.format ||
      recovery.busy ||
      this.copyRequest
    )
      return false;
    const settings = this.settings();
    if (!settings.voice.enabled || this.formatRoute !== JSON.stringify(settings.ai)) {
      this.publish({ message: "Your AI settings changed. You can still copy your words." });
      return false;
    }
    const attempt = { ...recovery, busy: true, revision: recovery.revision + 1 };
    this.publish({ message: attempt.translation ? "Translating again…" : "Formatting again…", recovery: attempt });
    this.voice.suspend();
    const result = await this.voice.improve({
      session,
      mode: pref.mode,
      output: pref.output,
      instruction: pref.instruction,
    });
    if (this.state.recovery !== attempt) return false;
    const next = { ...attempt, busy: false, revision: attempt.revision + 1, format: !result.ok };
    if (result.ok)
      this.publish({
        message: "Done. Check the text before you copy it.",
        recovery: next,
        text: result.text,
        processed: pref.output === "preserve" ? "Improved text" : "Converted text",
      });
    else this.publish({ message: failureMessage(pref.output, result.formatIssue), recovery: next });
    return true;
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
    clearTimeout(this.reviewTimer);
    this.publish({ recovery: undefined, phase: "completed", message, text: "", processed: undefined });
    this.view.show(this.rect);
    this.hideTimer = setTimeout(() => {
      if (generation !== this.generation) return;
      this.trace("overlay-dismissed");
      this.cancel(false);
    }, 500);
  }
  cancel(visible = false, message = "", reason = "controller-cancel-requested"): void {
    // A second terminal callback must not replace the first error or reopen
    // a dismissed card. A fresh gesture owns a new session.
    if (visible && !this.active && (this.state.phase === "error" || this.state.phase === "cancelled")) return;
    if (this.job && visible && reason === "overlay-cancel" && this.state.phase === "improving") {
      this.job.cancelFormatting();
      return;
    }
    this.job?.dismiss();
    this.job = undefined;
    this.clearFiles();
    // finish() retires this session synchronously. Late cleanup cannot replace its first reason.
    if (this.active && !this.holding) this.trace("session-cancelled", reason);
    this.holding = "";
    clearTimeout(this.reviewTimer);
    clearTimeout(this.wakeTimer);
    this.state = { ...this.state, recovery: undefined };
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
      const cancelledByUser = (reason === "overlay-cancel" || reason === "hands-free-discard") &&
        ["preparing", "listening", "transcribing"].includes(this.state.phase);
      this.publish({ phase: "cancelled", cancelledByUser, message, text: "", processed: undefined });
      if (cancelledByUser) {
        this.hideTimer = setTimeout(() => {
          this.hideTimer = null;
          this.view.hide();
        }, 450);
      } else this.view.hide();
    }
  }
  reveal() {
    if (this.job && this.state.phase === "review" && !this.state.recovery?.busy) {
      const r = this.job.read();
      return r?.original ? {original:r.marked,result:r.formatted ?? ""} : null;
    }
    if (this.state.recovery?.busy || this.active || this.state.phase !== "review" || !this.original)
      return null;
    return { original: this.original, result: this.state.processed ? this.state.text : "" };
  }
  async copy(original = false): Promise<boolean> {
    if (this.job && this.state.phase === "review") {
      const job = this.job;
      const revision = job.view?.revision;
      const ok = await job.copy(this.state.session,original || !this.state.processed ? "original":"formatted");
      if (job === this.job && revision === job.view?.revision) {
        if (ok && !job.view?.gaps.length) {
          job.dismiss();
          this.job = undefined;
          this.confirm("Copied");
        } else this.publish({message:ok ? "Text copied. You can still retry the missing parts." : "Copy failed. Try again in a moment."});
      }
      return ok;
    }
    const text = original ? this.original : this.state.text;
    if (
      this.state.recovery?.busy ||
      this.state.phase !== "review" ||
      !text ||
      this.active ||
      this.copyRequest ||
      this.hideTimer
    )
      return false;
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
      this.publish({ message: "Copy failed. Try again. " + this.state.message });
    return ok;
  }
}
