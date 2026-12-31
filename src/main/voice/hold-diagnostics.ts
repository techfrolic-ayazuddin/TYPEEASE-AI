import { voiceResponseCodes } from "../../shared/voice";
import { AI_ERROR_KINDS } from "../../shared/ai/errors";
import { failures, knownModel } from "./speech-policy";
import { randomUUID } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureFaults } from "../../shared/capture-policy";
import type { PttPhase } from "../../shared/voice-ptt";

const steps = [
  "batch-start",
  "segment-dispatch",
  "segment-result",
  "batch-cancel",
  "batch-complete",
  "batch-duplicate",
  "batch-cleanup",
  "format-dispatch",
  "format-result",
  "segment-sealed", "segment-cleanup", "event-rejected", "capture-limit", "stop-requested", "recorder-finalized", "processing-complete", "state-transition", "tracks-ended",
  "hold-claimed", "hold-retained", "hold-rearmed", "hold-cleanup", "stream-ready", "recorder-started",
  "native-operation", "overlay-focus", "diagnostic-ready", "diagnostic-pulse", "app-ready", "runtime-ready",
  "helper-readiness", "voice-enabled", "shortcut-registration", "shortcut-callback", "activation-guard",
  "activation-dispatch-failed", "controller-arming", "controller-rejected", "session-created", "shortcut",
  "policy-acknowledged", "target-request", "target-returned", "native-hold", "target-host", "hold-threshold",
  "overlay-preparing", "overlay-shown", "overlay-renderer", "microphone-request", "microphone-ready",
  "native-cancelled", "session-cancelled", "released", "listening", "failed",
  "target-adapter", "delivery-method", "delivery", "audio-received", "transcript-available", "inserted", "copy-available",
  "format-start", "format-end", "original-fallback",
  "capture-fault",
  "released-before-listening", "processing", "copied", "copy-failed", "overlay-dismissed",
] as const;
export type VoiceDiagnosticStep = (typeof steps)[number];
export type VoiceDiagnosticTrace = (
  step: VoiceDiagnosticStep,
  code?: string,
  context?: {
    provider?: string;
    model?: string;
    queueDepth?: number;
    completed?: number;
    requestMs?: number;
    stopToFinalMs?: number;
    sequence?: number;
    durationMs?: number;
    byteLength?: number;
    finalizedUs?: number;
    bufferedBytes?: number;
    continuity?: "contiguous";
    callback?: number;
    attempt?: number;
    phase?: PttPhase;
    elapsedMs?: number;
    session?: string;
    nativeMs?: number;
    transcriptUnits?: number;
    recordingMs?: number;
  },
) => void;

// Keep the disk format independent of electron-log formatting and rotation. The vocabulary is closed
// even when diagnostics receive a code from an IPC result.
const codes = new Set<string>([
  ...voiceResponseCodes, ...AI_ERROR_KINDS,
  ...failures,
  ...captureFaults,
  "clock-restarted", "microphone-muted", "microphone-ended",
  "none", "native-edit", "notepad-rich-edit", "uia-text", "hosted-uia-text", "word-nativeom",
  "direct-edit", "unicode-input", "guarded-paste", "clipboard-not-restorable", "clipboard-changed", "clipboard-busy",
  "editor-limits", "target-changed", "copy-only", "clipboard-or-target-changed", "helper-unavailable", "insertion-unverified-check-target",
  "input-not-applied", "input-interrupted", "insertion-mismatch", "readback-unavailable", "target-changed-after-input", "clipboard-restore-failed", "inserted", "review-only",
  "partial",
  "complete",
  "failed",
  "cancelled",
  "duplicate",
  "released",
  "capacity", "discarded", "hands-free", "push-to-talk", "duplicate-stop", "unexpected-audio", "duration", "size", "capture-timeout", "finalization-timeout",
  "hold-retained", "acknowledged", "unconfirmed",
  "primary-released", "modifier-released", "primary-state-unconfirmed", "modifier-state-unconfirmed",
  "injected-input", "extra-key-down", "hands-free-discard", "foreground-changed", "overlay-focused", "shortcut-check", "editor-validation", "adapter-setup",
  "editor-recheck", "editor-verified", "session-timeout",
  "connected", "not-connected", "enabled", "disabled", "paused", "waiting-for-helper",
  "registered", "unavailable", "register-error", "unregistered", "allowed", "stopped", "quitting",
  "window-destroyed", "window-focused", "stale-registration", "helper-not-ready",
  "active-session", "empty-shortcut", "arm-failed", "insertable", "copy-only", "rejected",
  "stop-before-listening", "unexpected-release", "overlay-hidden", "overlay-unresponsive",
  "overlay-navigation", "overlay-cancel", "settings-changed", "lock", "sleep", "shutdown",
  "loaded", "load-failed", "process-gone", "closed",
  "busy", "target-unavailable", "target-or-monitor-unavailable", "released-or-target-changed",
  "password-field", "password-status-unverified", "read-only-field", "editable-range-unverified",
  "accessibility-timeout", "target-changed", "unsafe-or-unsupported-field", "adapter-unavailable", "adapter-timeout",
  "word-document-unverified", "word-native-document-focus-unverified", "word-nativeom-unavailable",
  "word-protected-read-only-or-inactive", "word-range-protection-unverified", "word-document-or-pane-changed",
  "unknown", "unrecognized-target-veto", "helper-disconnected", "policy-timeout", "policy-busy", "policy-failed",
  "target-timeout", "target-busy", "target-failed", "overlay-timeout", "overlay-busy", "overlay-failed",
  "microphone-timeout", "microphone-permission", "microphone-device", "microphone-recording", "microphone-empty",
  "native-session-invalidated", "released-before-listening", "transcription-failed", "output-failed",
  "plan-login", "plan-model", "timeout",
  "keys-not-held", "extra-modifier", "no-foreground", "app-policy", "app-protected", "app-elevated", "own-window", "focus-monitor-init", "key-monitor-init",
  "target-check-failed", "monitor-ready", "focus-monitor-veto", "key-monitor-veto", "key-released",
  "foreground-check-failed", "lifetime-expired", "detail-unavailable", "controller-cancel-requested",
  "editor-anchor-missing", "editor-anchor-outside-host", "editor-anchor-process-mismatch",
  "editor-anchor-recovered", "editor-review-only",
  "editor-process-unverified", "native-focus-changed", "editor-focus-recovered", "editor-focus-unverified",
  "editor-writeability-unverified", "editor-recheck-failed", "editor-changed-during-setup",
  "chatgpt-desktop", "chrome", "edge", "firefox", "brave", "teams", "slack", "word", "notepad", "other",
]);
const phases = new Set<PttPhase>([
  "idle", "preparing", "listening", "stopping", "transcribing", "improving",
  "inserting", "review", "completed", "cancelled", "error",
]);
const nonnegativeInteger = (value: number | undefined) =>
  value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

export function createVoiceDiagnostics(
  env: NodeJS.ProcessEnv,
  build: { packaged: boolean; fixture: boolean; electron: string },
  directory = tmpdir(),
): VoiceDiagnosticTrace | undefined {
  if (env.TYPEEASE_VOICE_DIAGNOSTICS !== "1") return;
  const run = env.TYPEEASE_VOICE_DIAGNOSTIC_RUN ?? randomUUID().replaceAll("-", "");
  if (!/^[a-f0-9]{32}$/.test(run)) return;

  const path = join(directory, `typeease-voice-${run}.jsonl`);
  const started = performance.now();
  let seq = 0;
  let writable = true;
  const trace: VoiceDiagnosticTrace = (step, code, context) => {
    if (!writable || !steps.includes(step)) return;
    if (seq >= 20000) {
      writable = false;
      return;
    }
    const row =
      JSON.stringify({
        seq: ++seq,
        sinceReadyMs: Math.round(performance.now() - started),
        step,
        code: code === undefined || codes.has(code) ? code : "unknown",
        callback: nonnegativeInteger(context?.callback),
        attempt: nonnegativeInteger(context?.attempt),
        session:
          context?.session &&
          /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(context.session)
            ? context.session
            : undefined,
        stopToFinalMs: nonnegativeInteger(context?.stopToFinalMs),
        provider:
          context?.provider === "groq" || context?.provider === "openai" ? context.provider : undefined,
        model: knownModel(context?.provider, context?.model) ? context?.model : undefined,
        queueDepth: nonnegativeInteger(context?.queueDepth),
        completed: nonnegativeInteger(context?.completed),
        requestMs: nonnegativeInteger(context?.requestMs),
        segment: nonnegativeInteger(context?.sequence),
        durationMs:
          context?.durationMs !== undefined &&
          context.durationMs > 0 &&
          context.durationMs <= 60000 &&
          Number.isInteger(context.durationMs * 16)
            ? context.durationMs
            : undefined,
        bytes: nonnegativeInteger(context?.byteLength),
        finalizedUs: nonnegativeInteger(context?.finalizedUs),
        bufferedBytes: nonnegativeInteger(context?.bufferedBytes),
        continuity: context?.continuity === "contiguous" ? "contiguous" : undefined,
        transcriptUnits: nonnegativeInteger(context?.transcriptUnits),
        recordingMs: nonnegativeInteger(context?.recordingMs),
        nativeMs: nonnegativeInteger(context?.nativeMs),
        phase: context?.phase && phases.has(context.phase) ? context.phase : undefined,
        elapsedMs: nonnegativeInteger(context?.elapsedMs),
        ...(seq === 1 && { run, pid: process.pid, ...build }),
      }) + "\n";
    try {
      if (seq === 1) writeFileSync(path, row, { flag: "wx", mode: 0o600 });
      else appendFileSync(path, row, { flag: "a" });
    } catch {
      // Keep the diagnostic independent of the recording path. A missing pulse marks collection incomplete.
      writable = false;
    }
  };
  trace("diagnostic-ready");
  if (!writable) return;
  const pulse = setInterval(() => {
    if (performance.now() - started >= 600_000) writable = false;
    trace("diagnostic-pulse");
    if (!writable) clearInterval(pulse);
  }, 1000);
  pulse.unref();
  return trace;
}
