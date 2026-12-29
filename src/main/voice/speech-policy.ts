import type { VoiceSettings } from "../../shared/voice";
import { liveCapture, segmentBytes } from "../../shared/capture-policy";

// Reviewed direct file subset. No model discovery, implicit migration or live streaming.
const files = {
  version: 1,
  formats: ["audio/webm", "audio/wav"],
  directBytes: 25_000_000,
  fileTranscription: true,
  streamingEnabled: false,
  requestMs: 60_000,
  cancellation: "abort-signal",
  concurrency: 1,
  maxWorkers: 2,
  rateLimit: "stop-on-429",
  response: "json",
  liveVerified: false,
} as const;
export const speechPolicy = {
  openai: {
    ...files,
    models: ["gpt-4o-mini-transcribe", "gpt-4o-transcribe", "whisper-1"],
    timestamps: ["whisper-1"],
    language: "language",
    minimumMs: 0,
    billingFloorMs: 0,
  },
  groq: {
    ...files,
    models: ["whisper-large-v3", "whisper-large-v3-turbo"],
    timestamps: ["whisper-large-v3", "whisper-large-v3-turbo"],
    language: "language",
    minimumMs: 10,
    billingFloorMs: 10_000,
  },
} as const;
export function knownModel(provider: unknown, model: unknown) {
  return (
    (provider === "groq" || provider === "openai") &&
    typeof model === "string" &&
    (speechPolicy[provider].models as readonly string[]).includes(model)
  );
}
export function wavPolicy(settings: VoiceSettings) {
  if (!settings.enabled || !knownModel(settings.provider, settings.model))
    throw new Error("Unsupported segmented transcription settings");
  const policy = speechPolicy[settings.provider];
  if (segmentBytes > policy.directBytes || !policy.formats.includes("audio/wav"))
    throw new Error("Unsupported segment format");
  return policy;
}
export const failures = [
  "credentials",
  "authentication",
  "rate-limit",
  "rejected",
  "provider",
  "network",
  "invalid-response",
  "empty",
  "incomplete",
  "timeout",
  "deadline",
  "cancelled",
  "blocked",
  "too-short",
  "invalid-audio",
] as const;
export type Failure = (typeof failures)[number];
export class SpeechError extends Error {
  constructor(
    readonly category: Failure,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export function fileRoute(settings: VoiceSettings, mime: string, durationMs: number, bytes: number) {
  if (!settings.enabled || !Number.isFinite(durationMs) || !Number.isSafeInteger(bytes) || bytes < 1)
    throw new Error("Invalid recording");
  if (
    mime === "audio/webm" &&
    durationMs >= 200 &&
    durationMs <= liveCapture.durationMs + 1000 &&
    bytes <= liveCapture.bytes
  )
    return "single";
  if (mime === "audio/wav" && durationMs > 0 && durationMs <= 60000 && bytes <= segmentBytes) {
    const policy = wavPolicy(settings);
    if (durationMs < policy.minimumMs) throw new SpeechError("too-short", "Audio below minimum duration.");
    return "segment";
  }
  throw new Error("Unsupported recording");
}
