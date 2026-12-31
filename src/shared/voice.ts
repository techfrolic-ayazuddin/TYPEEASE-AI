/** Voice contracts: bounded audio, independent preferences and review-only output. */
import { z } from "zod";
import { approvedVoiceShortcut, DEFAULT_VOICE_SHORTCUT } from "./voice-shortcut";
import { VoiceSpokenSchema, VoiceOutputSchema } from "./voice-languages";

import { liveCapture } from "./capture-policy";
export const MAX_VOICE_BYTES = liveCapture.bytes;
export const MAX_VOICE_MS = liveCapture.durationMs;
export const VoiceModeSchema = z.enum([
  "original",
  "improve",
  "professional",
  "friendly",
  "concise",
  "custom",
]);
export const VoiceSettingsSchema = z
  .object({
    minutes: z.union([z.literal(2), z.literal(5), z.literal(10), z.literal(15)]).default(2),
    enabled: z.boolean().default(false),
    holdMs: z.number().int().min(200).max(350).default(300),
    showOverlay: z.boolean().default(true),
    autoInsert: z.boolean().default(false),
    feedbackSound: z.boolean().default(false),
    instruction: z.string().trim().max(2000).default(""),
    deviceId: z.string().max(512).default(""),
    language: VoiceSpokenSchema.default("auto"),
    output: VoiceOutputSchema.default("preserve"),
    spokenCommands: z.boolean().default(false),
    mode: VoiceModeSchema.default("original"),
    provider: z.enum(["openai", "groq"]).default("openai"),
    model: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-zA-Z0-9._/-]+$/)
      .default("gpt-4o-mini-transcribe"),
    shortcut: z
      .string()
      .refine(key => !key || approvedVoiceShortcut(key) || /^Control\+Alt\+[A-Z]$/.test(key))
      .default(DEFAULT_VOICE_SHORTCUT),
    handsFreeShortcut: z.string().refine(key => !key || approvedVoiceShortcut(key)).optional(),
  })
  .strict();
export type VoiceSettings = z.infer<typeof VoiceSettingsSchema>;
export const VoiceAudioSchema = z
  .object({
    session: z.string().uuid(),
    audio: z.instanceof(Uint8Array).refine((a) => a.byteLength >= 64 && a.byteLength <= MAX_VOICE_BYTES),
    duration: z
      .number()
      .min(200)
      .max(MAX_VOICE_MS + 1000),
  })
  .strict();
export const VoiceImproveSchema = z
  .object({
    session: z.string().uuid(),
    mode: VoiceModeSchema,
    instruction: z.string().trim().max(2000),
    output: VoiceOutputSchema,
  })
  .strict()
  .refine((p) => p.mode !== "custom" || p.instruction.length > 0);
export type VoiceAudio = z.infer<typeof VoiceAudioSchema>;
export type VoiceImprove = z.infer<typeof VoiceImproveSchema>;
/** A finished recording held in main-process memory. Its audio never goes back to a renderer. */
export interface VoiceRecovery {
  session: string;
  seconds: number;
  /** Nothing has been sent yet: recording ended because the user switched windows. */
  held: boolean;
  /** An earlier request may have been billed. Retry needs an explicit confirmation. */
  uncertain: boolean;
  waitSeconds: number;
  expiresAt: number;
}
export const VoiceRetrySchema = z.object({ session: z.string().uuid(), confirmCharge: z.boolean() }).strict();
export type VoiceRetry = z.infer<typeof VoiceRetrySchema>;
/** "focus" ends capture and keeps the clip for a decision. "discard" (lock, sleep, shutdown) wipes it. */
export type VoiceSuspendReason = "focus" | "discard";
/** Fixed start failures the panel may show as they are. Anything else is a microphone problem. */
export const voiceStartErrors = [
  "Finish the active recording first.",
  "Finish the active dictation first.",
  "Copy or discard the finished dictation first.",
  "Retry or discard the kept recording first.",
  "Enable voice typing first.",
  "Open voice typing before recording.",
  "Voice overlay unavailable.",
] as const;
export function optionalFormatting({ mode, output }: Pick<VoiceSettings, "mode" | "output">) {
  return mode === "improve" && output === "preserve";
}
export const voiceResponseCodes = ["voice-length", "voice-empty", "voice-refusal", "voice-upstream", "voice-incomplete", "voice-envelope", "voice-validation", "voice-route"] as const;
export type VoiceIssue = (typeof voiceResponseCodes)[number] | import("./ai/errors").AIErrorKind;
export type VoiceResult =
  | { ok: true; text: string; warning?: string }
  | { ok: false; error: string; recovery?: VoiceRecovery; formatIssue?: VoiceIssue };
export interface VoiceAPI {
  arm(): Promise<{ session: string; overlay?: boolean }>;
  transcribe(payload: VoiceAudio): Promise<VoiceResult>;
  /** Send the kept recording again. Only ever called from an explicit click. */
  retry(payload: VoiceRetry): Promise<VoiceResult>;
  recovery(): Promise<VoiceRecovery | null>;
  improve(payload: VoiceImprove): Promise<VoiceResult>;
  cancel(): Promise<void>;
  copy(which: "original" | "result"): Promise<boolean>;
  shortcutStatus(): Promise<string>;
  onOpen(callback: () => void): () => void;
  onSuspend(callback: (reason: VoiceSuspendReason) => void): () => void;
}
