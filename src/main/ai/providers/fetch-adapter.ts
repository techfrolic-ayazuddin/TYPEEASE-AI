/**
 * TypeEase AI - Shared pieces for the native fetch-based adapters (Gemini, Anthropic).
 * Both stream plain text (open-model style) and reuse the shared prompts + tolerant cleanup; the language
 * badge comes from on-device detection and the script guard validates the result (same as the chat provider).
 */
export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface FetchConnection {
  fetchFn: FetchLike;
  /** Base URL without a trailing slash (e.g. https://api.anthropic.com/v1). */
  baseURL: string;
  apiKey: string;
  modelId: string;
  maxOutputTokensCap: number;
}

/** Stream text deltas to the popup, holding back a leading code fence / quote (see extractPlainText). */
export class TextStreamer {
  private raw = "";
  private emitted = "";
  private held = false;

  constructor(
    private readonly input: string,
    private readonly clean: (output: string, input: string) => string,
  ) {}

  /** Add a chunk; returns the new delta to stream (or ""). */
  push(chunk: string): string {
    this.raw += chunk;
    if (!this.held && this.raw.trimStart().length < 8 && /^[\s`"'{[]*$/.test(this.raw)) return "";
    this.held = true;
    const clean = this.clean(this.raw, this.input);
    if (clean.length > this.emitted.length && clean.startsWith(this.emitted)) {
      const delta = clean.slice(this.emitted.length);
      this.emitted = clean;
      return delta;
    }
    this.emitted = clean;
    return "";
  }

  get final(): string {
    return this.clean(this.raw, this.input);
  }

  get hasContent(): boolean {
    return this.raw.trim().length > 0;
  }
}
