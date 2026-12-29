/**
 * TypeEase AI - JSON-RPC 2.0 envelope and method contract for TypeEase.Agent.exe.
 * Transport: newline-delimited JSON over the child's stdin/stdout. See docs/ipc-protocol.md.
 */
import { z } from "zod";
import {
  type AppMode,
  AutoDetectStatusSchema,
  CaptureStrategySchema,
  ForegroundChangedSchema,
  SelectionProbeSchema,
  HotkeyStatusSchema,
  SelectionAvailableSchema,
  SelectionDetectedSchema,
} from "../../shared/types/helper";

/**
 * 2 = Stage 3: per-app rules, detection limits, selection.probe, foreground.changed.
 * 3 = Stage 4: clipboard.copy. 4 = Stage 6: text.replace, selection.detected carries runtimeId.
 * 5 = window.focus, for using the popup with the keyboard.
 */
export const PROTOCOL_VERSION = 5;

export const HelperMethods = {
  // Electron -> helper requests
  PING: "ping",
  CONFIG_UPDATE: "config.update",
  CAPTURE_HOTKEY: "hotkey.configure",
  SELECTION_CAPTURE: "selection.capture",
  SHUTDOWN: "shutdown",
  CLIPBOARD_COPY: "clipboard.copy",
  TEXT_REPLACE: "text.replace",
  WINDOW_FOCUS: "window.focus",
  // Helper -> Electron notifications
  READY: "ready",
  LOG: "log",
  SELECTION_DETECTED: "selection.detected",
  SELECTION_AVAILABLE: "selection.available",
  POINTER_DOWN: "pointer.down",
  SELECTION_PROBE: "selection.probe",
  FOREGROUND_CHANGED: "foreground.changed",
} as const;

const IdSchema = z.union([z.number(), z.string().max(64), z.null()]);

export const RpcErrorSchema = z.object({
  code: z.number().int(),
  message: z.string().max(1000),
  data: z.unknown().optional(),
});

/** Any message the helper may write to stdout. */
export const IncomingMessageSchema = z.union([
  z.object({ jsonrpc: z.literal("2.0"), id: IdSchema, result: z.unknown() }).strict(),
  z.object({ jsonrpc: z.literal("2.0"), id: IdSchema, error: RpcErrorSchema }).strict(),
  z
    .object({ jsonrpc: z.literal("2.0"), method: z.string().min(1).max(64), params: z.unknown().optional() })
    .strict(),
]);
export type IncomingMessage = z.infer<typeof IncomingMessageSchema>;

export const ReadyParamsSchema = z.object({
  version: z.string().max(32),
  pid: z.number().int().positive(),
  protocolVersion: z.number().int(),
  isElevated: z.boolean(),
});

export const LogParamsSchema = z.object({
  level: z.enum(["debug", "info", "warn", "error"]),
  message: z.string().max(1000),
  data: z.record(z.string(), z.unknown()).optional(),
});

export const PointerDownParamsSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  button: z.enum(["left", "right", "middle"]),
});

export const PingResultSchema = z.object({
  pong: z.literal(true),
  version: z.string(),
  pid: z.number().int(),
  uptimeMs: z.number().int().nonnegative(),
  hotkeyRegistered: z.boolean(),
  autoDetectActive: z.boolean(),
});

export const ClipboardCopyResultSchema = z.object({
  copied: z.boolean(),
  length: z.number().int().nonnegative(),
});

/** Keyboard focus moved between the popup and the captured editor, or a stable reason why it did not. */
export const WindowFocusResultSchema = z.object({
  moved: z.boolean(),
  reason: z.string().max(64).nullable().optional(),
});
export type WindowFocusResult = z.infer<typeof WindowFocusResultSchema>;

export const ShutdownResultSchema = z.object({ stopping: z.literal(true) });

/** Stage 6: the result of a text.replace request. */
export const ReplaceOutcomeSchema = z.enum([
  "applied",
  "selection-changed",
  "target-changed",
  "elevated-target",
  "unsupported",
  "failed",
  "cancelled",
]);
export type ReplaceOutcome = z.infer<typeof ReplaceOutcomeSchema>;

export const TextReplaceResultSchema = z.object({
  outcome: ReplaceOutcomeSchema,
  method: z.enum(["paste", "typing"]).nullable().optional(),
  clipboardRestore: z.enum(["restored", "skipped-user-changed", "failed"]).nullable().optional(),
  reason: z.string().max(64).nullable().optional(),
});
export type TextReplaceResult = z.infer<typeof TextReplaceResultSchema>;

/** Parameters of a text.replace request (built in main from the stored capture; never from the renderer). */
export interface TextReplaceRequest {
  targetWindow: string;
  targetPid: number;
  expected: string;
  replacement: string;
  method: "uia" | "clipboard";
  runtimeId: string | null;
  sessionId: number;
  allowTyping: boolean;
}

export const ConfigUpdateResultSchema = z.object({
  hotkey: HotkeyStatusSchema,
  autoDetect: AutoDetectStatusSchema,
  strategy: CaptureStrategySchema,
  appRules: z.number().int().nonnegative(),
});
export type ConfigUpdateResult = z.infer<typeof ConfigUpdateResultSchema>;

export const NotificationSchemas = {
  [HelperMethods.READY]: ReadyParamsSchema,
  [HelperMethods.LOG]: LogParamsSchema,
  [HelperMethods.SELECTION_DETECTED]: SelectionDetectedSchema,
  [HelperMethods.SELECTION_AVAILABLE]: SelectionAvailableSchema,
  [HelperMethods.POINTER_DOWN]: PointerDownParamsSchema,
  [HelperMethods.SELECTION_PROBE]: SelectionProbeSchema,
  [HelperMethods.FOREGROUND_CHANGED]: ForegroundChangedSchema,
} as const;

export interface HelperConfig {
  hotkey: { enabled: boolean; accelerator: string };
  selection: { strategy: z.infer<typeof CaptureStrategySchema> };
  autoDetect: { enabled: boolean };
  apps: { defaultMode: AppMode; rules: Array<{ process: string; mode: AppMode }> };
  detection: { minLength: number; maxLength: number; settleDelayMs: number; includePreview: boolean };
}
