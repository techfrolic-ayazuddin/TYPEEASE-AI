/**
 * TypeEase AI - Active / Paused / Disabled state for automatic detection. Pure and unit tested.
 */
import type { PauseState } from "../../shared/settings/settings";
import type { AppStatus } from "../../shared/types/ipc";

export type PauseAction = "15m" | "1h" | "manual" | "resume";

export const PAUSE_DURATIONS_MS = { "15m": 15 * 60_000, "1h": 60 * 60_000 } as const;

export function pauseFor(action: PauseAction, now: number): PauseState {
  switch (action) {
    case "15m":
    case "1h":
      return { mode: "timed", until: now + PAUSE_DURATIONS_MS[action] };
    case "manual":
      return { mode: "manual", until: null };
    case "resume":
      return { mode: "none", until: null };
  }
}

/** A timed pause that has run out counts as "none". */
export function effectivePause(pause: PauseState, now: number): PauseState {
  return pause.mode === "timed" && (pause.until === null || pause.until <= now)
    ? { mode: "none", until: null }
    : pause;
}

export function detectionStatus(selection: { enabled: boolean; pause: PauseState }, now: number): AppStatus {
  if (!selection.enabled) return { status: "disabled", pauseMode: "none", pausedUntil: null };
  const pause = effectivePause(selection.pause, now);
  if (pause.mode === "none") return { status: "active", pauseMode: "none", pausedUntil: null };
  return { status: "paused", pauseMode: pause.mode, pausedUntil: pause.until };
}
