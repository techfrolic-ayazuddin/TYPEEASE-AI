/**
 * TypeEase AI - Owns the Active / Paused / Disabled state: persists pauses, auto-resumes timed pauses
 * (also across restarts) and notifies listeners when the effective status changes.
 */
import { EventEmitter } from "node:events";
import type { Settings } from "../../shared/settings/settings";
import type { AppStatus, PauseAction } from "../../shared/types/ipc";
import { logger } from "../utils/logging";
import { detectionStatus, effectivePause, pauseFor } from "./detection-state";

type Mutate = (mutate: (draft: Settings) => Settings | void, reason: string) => Settings;

export class DetectionController extends EventEmitter<{ status: [AppStatus] }> {
  private timer: NodeJS.Timeout | null = null;
  private last: string | null = null;

  constructor(
    private readonly getSettings: () => Settings,
    private readonly mutate: Mutate,
  ) {
    super();
  }

  get status(): AppStatus {
    return detectionStatus(this.getSettings().selection, Date.now());
  }

  /** Call once at startup: clears an expired pause and schedules the auto-resume of a running one. */
  initialize(): void {
    const { pause } = this.getSettings().selection;
    if (effectivePause(pause, Date.now()).mode !== pause.mode) {
      this.mutate((draft) => {
        draft.selection.pause = { mode: "none", until: null };
      }, "expired pause cleared");
    }
    this.refresh();
  }

  pause(action: PauseAction): AppStatus {
    this.mutate((draft) => {
      draft.selection.pause = pauseFor(action, Date.now());
    }, `pause:${action}`);
    logger.info(action === "resume" ? "Detection resumed" : "Detection paused", { action });
    return this.status;
  }

  setEnabled(enabled: boolean): AppStatus {
    this.mutate(
      (draft) => {
        draft.selection.enabled = enabled;
        if (enabled) draft.selection.pause = { mode: "none", until: null };
      },
      enabled ? "enabled" : "disabled",
    );
    logger.info(enabled ? "Selection assistance enabled" : "Selection assistance disabled");
    return this.status;
  }

  /** Re-evaluate after any settings change (also called internally by the timer). */
  refresh(): void {
    const { pause } = this.getSettings().selection;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (pause.mode === "timed" && pause.until !== null && pause.until > Date.now()) {
      // setTimeout max is ~24.8 days; re-check periodically for longer delays.
      const delay = Math.min(pause.until - Date.now() + 50, 2 ** 31 - 1);
      this.timer = setTimeout(() => {
        if (effectivePause(this.getSettings().selection.pause, Date.now()).mode === "none") {
          this.mutate((draft) => {
            draft.selection.pause = { mode: "none", until: null };
          }, "auto-resume");
          logger.info("Detection resumed automatically");
        }
        this.refresh();
      }, delay);
    }

    const status = this.status;
    const key = JSON.stringify(status);
    if (key !== this.last) {
      this.last = key;
      this.emit("status", status);
    }
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
  }
}
