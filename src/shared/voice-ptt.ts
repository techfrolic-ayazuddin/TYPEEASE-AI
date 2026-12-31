/** Dedicated background voice contract. Audio can only complete a main-authorized held session. */
import { segment } from "./audio-segments";
import { z } from "zod";
import { VoiceAudioSchema } from "./voice";
import { captureFaults } from "./capture-policy";
export type PttPhase =
  | "idle"
  | "preparing"
  | "listening"
  | "stopping"
  | "transcribing"
  | "improving"
  | "inserting"
  | "review"
  | "completed"
  | "cancelled"
  | "error";
export interface PttState {
  session: string;
  phase: PttPhase;
  message: string;
  text: string;
  processed?: "Converted text" | "Improved text";
  deviceId: string;
  theme: "dark" | "light";
  reduceMotion: boolean;
  feedbackSound: boolean;
  handsFree?: boolean;
  minutes?: number;
  manual?: boolean;
  locked?: boolean;
  scale?: number;
  cancelledByUser?: boolean;
  recovery?: import("./recovery").RecoveryView;
}
export const PttEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("segment"), session: z.string().uuid(), file: segment }).strict(),
  z.object({ type: z.literal("finalized"), session: z.string().uuid(), stopFrame: z.number().int().positive().max(14400000) }).strict(),
  z.object({ type: z.literal("tracks-ended"), session: z.string().uuid() }).strict(),
  z.object({ type: z.literal("limit"), reason: z.enum(["duration", "size"]), session: z.string().uuid() }).strict(),
  z.object({ type: z.literal("stream-ready"), session: z.string().uuid() }).strict(),
  z.object({
    type: z.literal("listening"), session: z.string().uuid(),
    /** How often the input clock moved before Listening. Diagnostic only. */
    restarts: z.number().int().positive().max(1000).optional(),
  }).strict(),
  z.object({ type: z.literal("audio"), ...VoiceAudioSchema.shape }).strict(),
  z
    .object({
      type: z.literal("error"),
      session: z.string().uuid(),
      reason: z.enum(["permission", "device", "recording", "empty", "muted", "ended"]),
      fault: z.enum(captureFaults).optional(),
    })
    .strict(),
]);
export type PttEvent = z.infer<typeof PttEventSchema>;
export function overlayState(state: PttState): PttState {
  return { ...state, text: "" };
}
export interface ReviewText { original: string; result: string }
export interface PttAPI {
  state(): Promise<PttState>;
  recover?(action:import("./recovery").RecoveryAction):Promise<boolean>;
  report(event: PttEvent): Promise<boolean | void>;
  lock(session: string): Promise<boolean>;
  stop(session: string): Promise<void>;
  cancel(session: string): Promise<void>;
  reveal(session: string): Promise<ReviewText | null>;
  copy(session: string, original?: boolean): Promise<boolean>;
  onState(cb: (state: PttState) => void): () => void;
}
export const NativeHoldDiagnosticSchema = z.enum([
  "primary-released", "modifier-released", "primary-state-unconfirmed", "modifier-state-unconfirmed",
  "injected-input", "extra-key-down", "hands-free-discard", "foreground-changed",
  "busy", "keys-not-held", "extra-modifier", "no-foreground", "app-policy",
  "focus-monitor-init", "key-monitor-init", "target-check-failed", "monitor-ready",
  "focus-monitor-veto", "key-monitor-veto", "key-released", "foreground-check-failed", "lifetime-expired",
  "controller-cancel-requested", "editor-anchor-missing", "editor-anchor-outside-host",
  "editor-anchor-process-mismatch", "editor-process-unverified", "native-focus-changed",
  "editor-anchor-recovered", "editor-review-only",
  "editor-focus-recovered", "editor-focus-unverified", "editor-writeability-unverified",
  "editor-recheck-failed", "editor-changed-during-setup",
]);
export const VoiceGestureSchema = z.union([
  z.enum(["held", "latched", "sealed", "released", "partial", "unknown"]),
  NativeHoldDiagnosticSchema,
]);
export type VoiceGesture = z.infer<typeof VoiceGestureSchema>;
export const NativeVoiceEventSchema = z
  .object({
    session: z.string().uuid(),
    phase: z.enum(["released", "cancelled"]),
    nativeMs: z.number().int().nonnegative().optional(),
    reason: z.string().max(80),
    diagnostic: NativeHoldDiagnosticSchema.optional(),
  })
  .strict();
export type NativeVoiceEvent = z.infer<typeof NativeVoiceEventSchema>;
export const NativeVoiceBeginSchema = z
  .object({
    ok: z.boolean(),
    operation: z.enum(["shortcut-check", "focus-monitor-init", "key-monitor-init", "editor-validation",
      "adapter-setup", "editor-recheck", "editor-verified"]).optional(),
    nativeMs: z.number().int().nonnegative().optional(),
    reason: z.string().max(100),
    diagnostic: NativeHoldDiagnosticSchema.optional(),
    host: z.enum(["chatgpt-desktop", "chrome", "edge", "firefox", "brave", "teams", "slack", "word", "notepad", "other"]).optional(),
    adapter: z.enum(["none", "native-edit", "notepad-rich-edit", "uia-text", "hosted-uia-text", "word-nativeom"]).optional(),
    insertable: z.boolean(),
    rect: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).strict(),
  })
  .strict();
export type NativeVoiceBegin = z.infer<typeof NativeVoiceBeginSchema>;
export const NativeVoiceInsertSchema = z
  .object({ inserted: z.boolean(), reason: z.string().max(100), method: z.enum(["direct-edit", "unicode-input", "guarded-paste"]).optional() })
  .strict();
