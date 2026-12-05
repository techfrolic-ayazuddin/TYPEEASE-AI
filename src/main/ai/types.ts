/**
 * TypeEase AI - AI provider contract (main process only).
 *
 * The popup controller talks to one AIProvider (the AIService, which wraps the configured provider with
 * caching, timeouts, retries and the script guard). Providers stream typed events and must stop with
 * GenerationCancelledError as soon as their AbortSignal fires. Provider SDKs never leave src/main/ai.
 */
import type { Language, OutputLanguage, Script, Variation, WritingMode } from "../../shared/ai/types";

export interface GenerateRequest {
  text: string;
  mode: WritingMode;
  /** Deterministic mock variations only (Stage 4); real variations arrive in a later stage. */
  variation: Variation | null;
  /** Local detection result (layer 1). "unknown" lets the model identify the language. */
  inputLanguage: Language;
  inputScript: Script;
  languageConfident: boolean;
  outputLanguage: OutputLanguage;
  /** Retry after a script-guard failure: stronger language-preservation instructions. */
  strictLanguage?: boolean;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export type GenerateEvent =
  | { type: "start"; note: string | null }
  /** The model's identification of the INPUT language (layer 2). */
  | { type: "language"; language: Language; script: Script }
  | { type: "delta"; text: string }
  /** A retry replaces everything streamed so far (script-guard or transient-failure retry). */
  | { type: "restart"; reason: "language" | "transient" }
  | {
      type: "done";
      text: string;
      /** Set when the result is shown despite a check failure (e.g. "Language may have changed"). */
      warning?: string | null;
      language?: Language;
      script?: Script;
      usage?: TokenUsage | null;
    };

export class GenerationCancelledError extends Error {
  constructor() {
    super("Generation cancelled");
    this.name = "GenerationCancelledError";
  }
}

export interface AIProvider {
  readonly id: string;
  /** Whether the variation chips are backed by this provider (mock only for now). */
  readonly supportsVariations: boolean;
  generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent>;
}
