import { captureFeedback } from "../../shared/editor-capability";
/**
 * TypeEase AI - Selection coordination in the main process (Stage 2 + 3).
 *
 *   helper selection.available ─▶ policy + pause/disabled checks ─▶ de-duplicate ─▶ session ─▶ Improve button
 *   button click ─▶ helper selection.capture ─▶ result          (Ctrl+Alt+Space ─▶ selection.detected ─▶ result)
 *   helper selection.probe ─▶ Compatibility Lab (last 20 attempts, memory only)
 *   helper foreground.changed / pointer.down ─▶ cancel stale sessions, dismiss the button
 *
 * No AI processing. Captured text is kept in memory only (latest capture) and, in development builds,
 * shown in the Selection Debug panel. It is never written to logs, settings, files or history.
 */
import { app, type BrowserWindow } from "electron";
import { IpcChannels } from "../../shared/types/channels";
import type {
  CaptureStrategy,
  DetectionAttempt,
  SelectionAvailable,
  SelectionCaptureSummary,
  SelectionDebugState,
  SelectionDetected,
  SelectionProbe,
} from "../../shared/types/helper";
import type { Settings } from "../../shared/settings/settings";
import type { HelperSupervisor } from "../helper/helper-supervisor";
import type { SelectionButtonWindow } from "../windows/selection-button-window";
import type { PopupController } from "../popup/popup-controller";
import { logger } from "../utils/logging";
import { detectionStatus } from "./detection-state";
import type { PolicyEngine } from "./policy-engine";
import { SessionTracker } from "./selection-session";

const MAX_RECENT = 20;
const MAX_ATTEMPTS = 20;

export interface SelectionCoordinatorOptions {
  helper: HelperSupervisor;
  button: SelectionButtonWindow;
  policy: PolicyEngine;
  getSettings: () => Settings;
  /** Called for every application seen by detection or capture (names only). */
  onAppSeen: (process: string, name: string) => void;
  /** Stage 4 floating assistant. */
  popup: PopupController;
}

export class SelectionCoordinator {
  private latest: SelectionDebugState["latest"] = null;
  private recent: SelectionCaptureSummary[] = [];
  private attempts: DetectionAttempt[] = [];
  private strategy: CaptureStrategy = "auto";
  private mainWindow: BrowserWindow | null = null;
  private readonly sessions = new SessionTracker();
  private policyGeneration = 0;
  private policyInvalidatedAt = 0;
  /** Mouse-up point of the selection the button belongs to (popup fallback anchor). */
  private lastAnchor: SelectionAvailable["anchor"] | null = null;

  constructor(private readonly options: SelectionCoordinatorOptions) {
    const { helper } = options;
    helper.on("selection-available", (available) => this.onAvailable(available));
    // Capture shortcut: same floating assistant, anchored at the selection rectangle or the cursor.
    helper.on("selection-detected", (capture) => this.record(capture, true));
    helper.on("selection-probe", (probe) => this.onProbe(probe));
    helper.on("pointer-down", (point) => {
      options.button.handlePointerDown(point);
      options.popup.handlePointerDown(point);
    });
    helper.on("foreground-changed", (foreground) => {
      this.onForegroundChanged(foreground.windowHandle);
      options.popup.handleForegroundChange(foreground.windowHandle);
    });
  }

  attachWindow(window: BrowserWindow): void {
    this.mainWindow = window;
  }

  get captureStrategy(): CaptureStrategy {
    return this.strategy;
  }

  /** Developer knob (Selection Debug panel): force UIA-only or clipboard-only capture. */
  setStrategy(strategy: CaptureStrategy): void {
    this.strategy = strategy;
  }

  debugState(): SelectionDebugState {
    return { latest: this.latest, recent: this.recent, strategy: this.strategy };
  }

  clear(): void {
    this.latest = null;
    this.recent = [];
  }

  detectionAttempts(): DetectionAttempt[] {
    return this.attempts;
  }

  clearAttempts(): void {
    this.attempts = [];
    this.pushAttempts();
  }

  /** Pause/disable/show-button changed: dismiss any visible button that is no longer allowed. */
  invalidatePolicy(): void {
    this.policyGeneration++;
    this.policyInvalidatedAt = Date.now();
    this.dismiss();
    this.latest = null;
  }

  onStateChanged(): void {
    const settings = this.options.getSettings();
    if (
      detectionStatus(settings.selection, Date.now()).status !== "active" ||
      !settings.selection.showButton
    ) {
      this.dismiss();
    }
  }

  /**
   * Floating Improve button clicked: capture now and open the floating assistant (Stage 4) at the
   * selection. A failed capture opens the assistant in its error state with Retry.
   */
  async activateButton(): Promise<void> {
    const generation = this.policyGeneration;
    const { button, helper, popup } = this.options;
    const anchor = this.lastAnchor;
    const targetWindow = this.sessions.current?.windowHandle ?? null;
    button.setState({ kind: "busy" });
    try {
      const capture = await helper.capture("button");
      if (generation !== this.policyGeneration) return;
      if (!this.record(capture, false)) return;
      button.hide();
      if (capture.status === "ok") popup.open(capture, anchor);
      else
        popup.openError(
          captureFeedback(capture.failure?.code).message,
          anchor,
          targetWindow,
          () => void this.retryCapture(anchor, targetWindow),
        );
    } catch (error) {
      if (generation !== this.policyGeneration) return;
      logger.warn("Selection button capture failed", { error: String(error) });
      button.hide();
      popup.openError(
        "Capture is unavailable. Try again in a moment.",
        anchor,
        targetWindow,
        () => void this.retryCapture(anchor, targetWindow),
      );
    } finally {
      this.sessions.forget();
    }
  }

  /** Retry from the popup's error state: capture again (the target app still has focus). */
  private async retryCapture(
    anchor: SelectionAvailable["anchor"] | null,
    targetWindow: string | null,
  ): Promise<void> {
    const generation = this.policyGeneration;
    try {
      const capture = await this.options.helper.capture("button");
      if (generation !== this.policyGeneration) return;
      if (!this.record(capture, false)) return;
      if (capture.status === "ok") this.options.popup.open(capture, anchor);
      else
        this.options.popup.openError(
          captureFeedback(capture.failure?.code).message,
          anchor,
          targetWindow,
          () => void this.retryCapture(anchor, targetWindow),
        );
    } catch {
      if (generation !== this.policyGeneration) return;
      this.options.popup.openError(
        "Capture is unavailable. Try again in a moment.",
        anchor,
        targetWindow,
        () => void this.retryCapture(anchor, targetWindow),
      );
    }
  }

  // ---------------------------------------------------------------------------

  private onAvailable(available: SelectionAvailable): void {
    const settings = this.options.getSettings();
    const status = detectionStatus(settings.selection, Date.now()).status;
    const reject = (reason: string) => this.updateAttempt(available.probeId, "rejected", reason);

    // The helper already applied the same rules; these checks guard against races with a config change.
    if (status !== "active") return reject(status === "paused" ? "paused" : "assistant-disabled");
    if (!settings.selection.showButton) return reject("button-off");
    if (!this.options.policy.allowsAutoDetection(available.app.processName)) return reject("app-disabled");

    const decision = this.sessions.offer(
      {
        windowHandle: available.app.windowHandle,
        processId: available.app.processId,
        fingerprint: available.fingerprint,
      },
      Date.now(),
      this.options.button.isVisible,
    );
    if (decision !== "show") {
      this.updateAttempt(available.probeId, "duplicate", decision);
      return;
    }

    this.lastAnchor = available.anchor;
    this.options.popup.handleNewSelection();
    logger.debug("Selection available", {
      gesture: available.gesture,
      confidence: available.confidence,
      process: available.app.processName,
      mode: available.mode,
      latencyMs: available.latencyMs,
    });
    this.options.button.showFor(available); // Re-positions the single button window; never a second one.
  }

  private onForegroundChanged(windowHandle: string): void {
    if (this.sessions.isStaleFor(windowHandle)) this.dismiss();
  }

  private dismiss(): void {
    this.sessions.end();
    this.options.button.hide();
  }

  private onProbe(probe: SelectionProbe): void {
    if (probe.app) this.options.onAppSeen(probe.app.processName, probe.app.appName ?? probe.app.processName);
    this.addAttempt({
      id: `p${probe.probeId}`,
      kind: "probe",
      at: Date.now(),
      appName: probe.app?.appName ?? null,
      processName: probe.app?.processName ?? null,
      method: probe.method ?? null,
      textLength: probe.textLength ?? null,
      latencyMs: probe.latencyMs,
      isEditable: probe.isEditable ?? null,
      result: probe.result,
      reason: probe.reason ?? null,
      mode: probe.mode ?? null,
      trigger: probe.gesture,
      preview: !app.isPackaged ? (probe.preview ?? null) : null,
    });
  }

  private record(capture: SelectionDetected, fromHotkey: boolean): boolean {
    // A native hotkey notification can arrive after rules are removed and re-added.
    // The helper stamps capture start, not completion. Fail closed for malformed old messages.
    if (
      fromHotkey &&
      this.policyInvalidatedAt > 0 &&
      !(Date.parse(capture.timestamp) > this.policyInvalidatedAt)
    )
      return false;
    // Recheck current policy after native capture: settings can change while RPC is in flight.
    // Pause only stops automatic detection. Every capture reaching this point was asked for by the user.
    const enabled = this.options.getSettings().selection.enabled;
    if (
      capture.status === "ok" &&
      (!enabled ||
        !capture.app ||
        this.options.policy.resolve(capture.app.processName).mode === "disabled")
    ) {
      this.dismiss();
      return false;
    }
    const receivedAt = Date.now();
    // Metadata only in logs: never the text.
    logger.info("Selection captured", {
      trigger: capture.trigger,
      status: capture.status,
      method: capture.method,
      failure: capture.failure?.code,
      process: capture.app?.processName,
      textLength: capture.textLength,
      latencyMs: capture.latencyMs,
    });

    if (capture.app)
      this.options.onAppSeen(capture.app.processName, capture.app.appName ?? capture.app.processName);
    const { text, ...summary } = capture;
    this.recent = [{ ...summary, receivedAt }, ...this.recent].slice(0, MAX_RECENT);
    this.latest = { ...capture, receivedAt };
    this.addAttempt({
      id: `c${capture.captureId}-${receivedAt}`,
      kind: "capture",
      at: receivedAt,
      appName: capture.app?.appName ?? null,
      processName: capture.app?.processName ?? null,
      method: capture.method ?? null,
      textLength: capture.textLength ?? null,
      latencyMs: capture.latencyMs,
      isEditable: capture.isEditable ?? null,
      result: capture.status === "ok" ? "captured" : "failed",
      reason: capture.failure?.code ?? null,
      mode: null,
      trigger: capture.trigger,
      preview: !app.isPackaged && text ? preview(text) : null,
    });

    if (fromHotkey) this.onHotkeyCapture(capture, enabled);

    // The text only reaches the main renderer in development builds, for the Selection Debug panel.
    if (!app.isPackaged && this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(IpcChannels.SELECTION_DETECTED, this.latest);
    }
    return true;
  }

  /**
   * First press: open the popup without taking focus. Pressing again for the same selection moves the keyboard into
   * the popup (the same when there is nothing new to capture, so its buttons stay reachable).
   */
  private onHotkeyCapture(capture: SelectionDetected, enabled: boolean): void {
    const { button, popup } = this.options;
    const hint = this.options.getSettings().selection.captureShortcut;
    if (popup.isVisible && popup.current.keyboard) return; // Already there. Escape leads back.
    if (capture.status === "ok") {
      button.hide();
      if (popup.continues(capture)) void popup.enterKeyboard();
      else popup.open(capture, null, hint);
    } else if (popup.isVisible) {
      void popup.enterKeyboard();
    } else if (enabled) {
      button.hide();
      popup.openError(captureFeedback(capture.failure?.code).message, null, capture.app?.windowHandle ?? null, null, {
        pid: capture.app?.processId ?? null,
        keyboardHint: hint,
      });
    }
  }

  private addAttempt(attempt: DetectionAttempt): void {
    this.attempts = [attempt, ...this.attempts].slice(0, MAX_ATTEMPTS);
    this.pushAttempts();
  }

  private updateAttempt(probeId: number, result: DetectionAttempt["result"], reason: string): void {
    const id = `p${probeId}`;
    this.attempts = this.attempts.map((a) => (a.id === id ? { ...a, result, reason } : a));
    this.pushAttempts();
  }

  private pushAttempts(): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(IpcChannels.DIAGNOSTICS_CHANGED, this.attempts);
    }
  }
}

/** ≤ 40 characters, single line (development diagnostics only). */
export function preview(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length <= 40 ? oneLine : `${oneLine.slice(0, 39)}…`;
}
