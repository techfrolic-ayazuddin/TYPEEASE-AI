/** File transcription adapters. No writing endpoints, retries, temporary files or raw error logging. */
import { z } from "zod";
import type { VoiceSettings } from "../../shared/voice";
import { MAX_VOICE_BYTES } from "../../shared/voice";
import { TRANSCRIPTION_ROUTES } from "../ai/providers/registry";
export interface Transcriber {
  transcribe(audio: Uint8Array, settings: VoiceSettings, signal: AbortSignal): Promise<string>;
}
export function transcriptionError(status: number): string {
  if (status === 401 || status === 403) return "The transcription key was rejected. Check Settings > AI.";
  if (status === 429)
    return "Transcription rate or credit limit reached. Check your provider account before retrying.";
  if (status === 400 || status === 404 || status === 422)
    return "Transcription model or audio was rejected. Check the model and record again.";
  if (status === 413) return "Audio exceeds the provider size limit. Record a shorter clip.";
  return "Transcription provider is unavailable. Try again later.";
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
    throw new Error("Invalid or oversized WebM audio. Record again.");
}
export class FileTranscriber implements Transcriber {
  constructor(
    private readonly key: (provider: string) => string | null,
    private readonly fetchFn: typeof fetch,
  ) {}
  async transcribe(audio: Uint8Array, settings: VoiceSettings, signal: AbortSignal): Promise<string> {
    validateWebm(audio);
    const key = this.key(settings.provider);
    if (!key) throw new Error("Save this transcription provider's API key in Settings > AI first.");
    const form = new FormData();
    form.append("file", new Blob([Uint8Array.from(audio).buffer], { type: "audio/webm" }), "voice.webm");
    form.append("model", settings.model);
    form.append("response_format", "json");
    if (settings.language !== "auto" && settings.language !== "mixed")
      form.append("language", settings.language);
    let response: Response;
    try {
      response = await this.fetchFn(TRANSCRIPTION_ROUTES[settings.provider], {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal,
      });
    } catch {
      throw new Error(
        signal.aborted
          ? "Transcription cancelled or timed out."
          : "Cannot reach the transcription provider. Check your connection.",
      );
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(transcriptionError(response.status));
    }
    // Read a bounded response rather than trusting Content-Length or an unbounded json().
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Transcription returned no text.");
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        length += part.value.byteLength;
        if (length > 128_000) throw new Error("Transcription response exceeds the review limit.");
        chunks.push(part.value);
      }
    } catch {
      throw new Error(
        length > 128_000
          ? "Transcription response exceeds the review limit."
          : "Could not read the transcription response. Record again.",
      );
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new Error("Transcription returned an invalid response.");
    }
    const data = z.object({ text: z.string().trim().min(1).max(12_000) }).safeParse(parsed);
    if (!data.success) throw new Error("Transcription returned no usable text.");
    return data.data.text;
  }
}
