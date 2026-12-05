/**
 * TypeEase AI - Builds the native helper configuration from settings, policy and detection state. Pure.
 */
import type { Settings } from "../../shared/settings/settings";
import { type CaptureStrategy, DEFAULT_MAX_SELECTION_LENGTH } from "../../shared/types/helper";
import { DEFAULT_HOTKEY, type HelperConfig } from "../helper/protocol";
import { detectionStatus } from "./detection-state";
import type { PolicyEngine } from "./policy-engine";

/** Wait after the mouse is released before reading the final selection. */
export const SETTLE_DELAY_MS = 250;

export function buildHelperConfig(
  settings: Settings,
  policy: PolicyEngine,
  strategy: CaptureStrategy,
  options: { includePreview: boolean; now: number },
): HelperConfig {
  const selection = settings.selection;
  const state = detectionStatus(selection, options.now);
  return {
    // The shortcut is manual, so it keeps working while automatic detection is paused; "disabled" turns it off.
    hotkey: { enabled: selection.enabled && selection.hotkeyEnabled, accelerator: DEFAULT_HOTKEY },
    selection: { strategy },
    autoDetect: { enabled: state.status === "active" && selection.showButton },
    apps: policy.helperApps(),
    detection: {
      minLength: selection.minLength,
      maxLength: DEFAULT_MAX_SELECTION_LENGTH,
      settleDelayMs: SETTLE_DELAY_MS,
      includePreview: options.includePreview,
    },
  };
}
