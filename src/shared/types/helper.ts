/**
 * TypeEase AI - Native helper payloads shared by the main process (validation) and the renderer (types).
 * Mirrors native/TypeEase.Agent/src/TypeEase.Agent/Ipc/Messages.cs and Selection/SelectionModels.cs.
 * Full contract: docs/ipc-protocol.md.
 */
import { z } from "zod";

export const MAX_SELECTION_LENGTH = 100_000;

/** Stage 3 per-app detection modes. */
export const AppModeSchema = z.enum(["uia-auto", "clipboard-auto", "hotkey-only", "disabled"]);
export type AppMode = z.infer<typeof AppModeSchema>;

/** Default length limits for automatic detection and capture. */
export const DEFAULT_MIN_SELECTION_LENGTH = 2;
export const DEFAULT_MAX_SELECTION_LENGTH = 4_000;

export const CaptureStrategySchema = z.enum(["auto", "uia-only", "clipboard-only"]);
export type CaptureStrategy = z.infer<typeof CaptureStrategySchema>;

export const AppIdentitySchema = z.object({
  windowHandle: z.string().max(32),
  processId: z.number().int().nonnegative(),
  processName: z.string().max(260),
  executablePath: z.string().max(4096).optional(),
  windowClass: z.string().max(256),
  isElevated: z.boolean().optional(),
  /** Product name from the executable (e.g. "Google Chrome"). */
  appName: z.string().max(260).optional(),
});
export type AppIdentity = z.infer<typeof AppIdentitySchema>;

const RectSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
});
export type ScreenRect = z.infer<typeof RectSchema>;

export const FailureSchema = z.object({ code: z.string().max(64), message: z.string().max(500) });

export const SelectionDetectedSchema = z.object({
  captureId: z.number().int().nonnegative(),
  status: z.enum(["ok", "failed"]),
  trigger: z.enum(["hotkey", "button", "debug"]),
  text: z.string().max(MAX_SELECTION_LENGTH).optional(),
  textLength: z.number().int().nonnegative().optional(),
  method: z.enum(["uia", "clipboard"]).optional(),
  app: AppIdentitySchema.optional(),
  rect: RectSchema.optional(),
  isEditable: z.boolean().optional(),
  /** UI Automation runtime id of the focused element (Stage 6: re-verified before Apply). Not a secret. */
  runtimeId: z.string().max(256).optional(),
  /** On "failed": the reason. On "ok": an optional warning (e.g. clipboard-restore-failed). */
  failure: FailureSchema.optional(),
  clipboard: z
    .object({
      restoreStatus: z.enum(["restored", "skipped-user-changed", "failed"]),
      preservedFormats: z.number().int().nonnegative(),
      skippedFormats: z.number().int().nonnegative(),
    })
    .optional(),
  latencyMs: z.number().int().nonnegative(),
  timestamp: z.string().max(64),
});
export type SelectionDetected = z.infer<typeof SelectionDetectedSchema>;

export const SelectionAvailableSchema = z.object({
  probeId: z.number().int().nonnegative(),
  gesture: z.enum(["drag", "double-click", "triple-click"]),
  app: AppIdentitySchema,
  rect: RectSchema.optional(),
  anchor: z.object({ x: z.number().int(), y: z.number().int() }),
  confidence: z.enum(["confirmed", "likely"]),
  textLength: z.number().int().nonnegative().optional(),
  latencyMs: z.number().int().nonnegative(),
  /** Hash of window + text (never the text); used to de-duplicate. */
  fingerprint: z.string().min(1).max(64),
  mode: AppModeSchema,
});
export type SelectionAvailable = z.infer<typeof SelectionAvailableSchema>;

/** One automatic-detection attempt (Compatibility Lab). preview: ≤ 40 chars, development builds only. */
export const SelectionProbeSchema = z.object({
  probeId: z.number().int().nonnegative(),
  gesture: z.enum(["drag", "double-click", "triple-click"]),
  app: AppIdentitySchema.optional(),
  mode: AppModeSchema.optional(),
  result: z.enum(["shown", "rejected", "duplicate"]),
  reason: z.string().max(64).optional(),
  method: z.enum(["uia", "clipboard"]).optional(),
  textLength: z.number().int().nonnegative().optional(),
  isEditable: z.boolean().optional(),
  latencyMs: z.number().int().nonnegative(),
  preview: z.string().max(40).optional(),
  timestamp: z.string().max(64),
});
export type SelectionProbe = z.infer<typeof SelectionProbeSchema>;

export const ForegroundChangedSchema = z.object({
  windowHandle: z.string().max(32),
  processId: z.number().int().nonnegative(),
});

export const HotkeyStatusSchema = z.object({
  enabled: z.boolean(),
  accelerator: z.string().max(64),
  registered: z.boolean(),
  errorCode: z.string().max(64).optional(),
  error: z.string().max(500).optional(),
});
export type HotkeyStatus = z.infer<typeof HotkeyStatusSchema>;

export const AutoDetectStatusSchema = z.object({
  enabled: z.boolean(),
  active: z.boolean(),
  error: z.string().max(500).optional(),
});
export type AutoDetectStatus = z.infer<typeof AutoDetectStatusSchema>;

export type HelperState =
  | "unavailable" // executable not found (not built)
  | "stopped"
  | "starting"
  | "connected"
  | "disconnected" // exited or stopped answering; a restart is scheduled
  | "failed"; // gave up after repeated crashes

export interface HelperStatus {
  state: HelperState;
  pid: number | null;
  version: string | null;
  lastError: string | null;
  restarts: number;
  nextRestartInMs: number | null;
  connectedAt: number | null;
  hotkey: HotkeyStatus | null;
  autoDetect: AutoDetectStatus | null;
  strategy: CaptureStrategy;
}

/** Capture metadata kept for the debug panel's recent list. Never contains text. */
export type SelectionCaptureSummary = Omit<SelectionDetected, "text"> & { receivedAt: number };

export interface SelectionDebugState {
  /** Latest capture including its text. Held in memory only. */
  latest: (SelectionDetected & { receivedAt: number }) | null;
  recent: SelectionCaptureSummary[];
  strategy: CaptureStrategy;
}

/** Compatibility Lab entry: a probe or a capture, metadata plus an optional ≤ 40-char preview. */
export interface DetectionAttempt {
  id: string;
  kind: "probe" | "capture";
  at: number;
  appName: string | null;
  processName: string | null;
  method: "uia" | "clipboard" | null;
  textLength: number | null;
  latencyMs: number;
  isEditable: boolean | null;
  result: "shown" | "rejected" | "duplicate" | "captured" | "failed";
  reason: string | null;
  mode: AppMode | null;
  trigger: string;
  /** Development builds only. */
  preview: string | null;
}

/** One row in Settings → Apps. */
export interface AppRuleRow {
  process: string;
  /** Further programs of the same app. A change to this row applies to them as well. */
  also: string[];
  name: string;
  mode: AppMode;
  defaultMode: AppMode;
  source: "default" | "user" | "unknown";
  /** Security-blocked (terminals, password managers): cannot be changed. */
  locked: boolean;
  lockReason: string | null;
  note: string | null;
  lastSeen: number | null;
}
