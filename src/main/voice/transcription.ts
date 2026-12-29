/** File transcription adapters. No writing endpoints, retries, temporary files or raw error logging. */
import { validateSegment, validateSegments } from "../../shared/audio-segments";
import { SpeechError, fileRoute } from "./speech-policy";
import { z } from "zod";
import type { VoiceSettings } from "../../shared/voice";
import { MAX_VOICE_BYTES } from "../../shared/voice";
import { TRANSCRIPTION_ROUTES } from "../ai/providers/registry";
export interface Transcriber {
  transcribe(audio: Uint8Array, settings: VoiceSettings, signal: AbortSignal): Promise<string>;
}
export function transcriptionError(status: number): string {
  if (status === 401 || status === 403) return "Your API key was not accepted. Check it in Settings → AI.";
  if (status === 429)
    return "Too many requests, or no credit left. Check your account with the provider before you try again.";
  if (status === 400 || status === 404 || status === 422)
    return "The provider did not accept this model or recording. Check the model in Voice typing and record again.";
  if (status === 413) return "The recording is too long for this provider. Record a shorter one.";
  return "The provider has a problem right now. Try again later.";
}
export function validateWebm(audio: Uint8Array): void {
  if (
    audio.byteLength < 64 ||
    audio.byteLength > MAX_VOICE_BYTES ||
    audio[0] !== 0x1a ||
    audio[1] !== 0x45 ||
    audio[2] !== 0xdf ||
    audio[3] !== 0xa3
  )
    throw new SpeechError("invalid-audio", "The recording could not be used. Record again.");
}
export class FileTranscriber implements Transcriber {
  constructor(
    private readonly key: (provider: string) => string | null,
    private readonly fetchFn: typeof fetch,
  ) {}
  async transcribe(audio: Uint8Array, settings: VoiceSettings, signal: AbortSignal): Promise<string> {
    validateWebm(audio);
    return this.send(audio, settings, signal, "webm");
  }
  async transcribeSegment(
    batch: { session: string; seconds: number; stopFrame: number; files: unknown },
    sequence: number,
    settings: VoiceSettings,
    signal: AbortSignal,
    onDispatch: () => void,
  ) {
    const file = validateSegments(batch.session, batch.seconds, batch.stopFrame, batch.files)[sequence];
    if (!file || file.sequence !== sequence) throw new Error("Missing segment");
    return this.transcribeFile(batch, sequence, file, settings, signal, onDispatch);
  }
  async transcribeFile(
    batch: { session: string; seconds: number; stopFrame: number },
    sequence: number,
    input: unknown,
    settings: VoiceSettings,
    signal: AbortSignal,
    onDispatch: () => void,
  ) {
    const file = validateSegment(batch.session, batch.seconds, batch.stopFrame, sequence, input);
    fileRoute(settings, file.mime, file.durationMs, file.byteLength);
    return this.send(file.audio, settings, signal, "wav", onDispatch);
  }
  private async send(
    audio: Uint8Array,
    settings: VoiceSettings,
    signal: AbortSignal,
    format: "webm" | "wav",
    onDispatch?: () => void,
  ) {
    if (signal.aborted) throw new SpeechError("cancelled", "The request was cancelled or took too long.");
    const key = this.key(settings.provider);
    if (!key)
      throw new SpeechError(
        "credentials",
        "Save an API key for this provider in Settings → AI first.",
      );
    const form = new FormData();
    form.append(
      "file",
      new Blob([audio.buffer instanceof ArrayBuffer ? new Uint8Array(audio.buffer, audio.byteOffset, audio.byteLength) : Uint8Array.from(audio)], { type: "audio/" + format }),
      "voice." + format,
    );
    form.append("model", settings.model);
    form.append("response_format", "json");
    if (settings.language !== "auto" && settings.language !== "mixed")
      form.append("language", settings.language);
    if (signal.aborted) throw new SpeechError("cancelled", "The request was cancelled or took too long.");
    onDispatch?.();
    let response: Response;
    try {
      response = await this.fetchFn(TRANSCRIPTION_ROUTES[settings.provider], {
        method: "POST",
        redirect: "error",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal,
      });
    } catch {
      throw new SpeechError(
        "network",
        signal.aborted
          ? "The request was cancelled or took too long."
          : "The provider could not be reached. Check your internet connection.",
      );
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      const status = response.status;
      const delay = response.headers?.get("retry-after");
      throw new SpeechError(
        status === 429
          ? "rate-limit"
          : status === 401 || status === 403
            ? "authentication"
            : status >= 500 || status === 408
              ? "provider"
              : "rejected",
        transcriptionError(status),
        status === 429 && delay
          ? /^\d{1,9}$/.test(delay)
            ? Number(delay)
            : Number.isFinite(Date.parse(delay))
              ? Math.max(0, Math.ceil((Date.parse(delay) - Date.now()) / 1000))
              : undefined
          : undefined,
      );
    }
    if (response.status === 206) {
      await response.body?.cancel().catch(() => undefined);
      throw new SpeechError("incomplete", "The provider sent only part of the text. Try again.");
    }
    // Read a bounded response rather than trusting Content-Length or an unbounded json().
    const reader = response.body?.getReader();
    if (!reader) throw new Error("No speech was found in this recording.");
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        length += part.value.byteLength;
        if (length > 128_000) throw new Error("The answer of the provider is too long.");
        chunks.push(part.value);
      }
    } catch {
      throw new Error(
        length > 128_000
          ? "The answer of the provider is too long."
          : "The answer of the provider could not be read. Record again.",
      );
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    } catch {
      throw new Error("The provider sent an answer that could not be read. Try again.");
    }
    if (signal.aborted) throw new SpeechError("cancelled", "The request was cancelled or took too long.");
    const envelope = z.object({
      text: z.string().trim().max(12000),
      error: z.null().optional(),
      status: z.enum(["completed", "complete", "success"]).optional(),
      incomplete: z.literal(false).optional(),
      complete: z.literal(true).optional(),
      incomplete_details: z.null().optional(),
      finish_reason: z.enum(["stop", "completed"]).optional(),
    });
    if (
      parsed &&
      typeof parsed === "object" &&
      (("status" in parsed && parsed.status === "incomplete") ||
        ("incomplete" in parsed && parsed.incomplete === true) ||
        ("complete" in parsed && parsed.complete === false) ||
        ("finish_reason" in parsed && parsed.finish_reason === "length"))
    )
      throw new SpeechError("incomplete", "The provider sent only part of the text. Try again.");
    const data = envelope.safeParse(parsed);
    if (data.success && !data.data.text)
      throw new SpeechError("empty", "No speech was found in this recording.");
    if (!data.success) throw new Error("No speech was found in this recording.");
    return data.data.text;
  }
}
