import type { TransliterationDirection } from "../../shared/ai/transliteration";
import type { ContentSubtype } from "../../shared/ai/content-actions";
/**
 * TypeEase AI - AI provider contract (main process only).
 *
 * The popup controller talks to one AIProvider (the AIService, which wraps the configured provider with
 * caching, timeouts, retries and the script guard). Providers stream typed events and must stop with
 * GenerationCancelledError as soon as their AbortSignal fires. Provider SDKs never leave src/main/ai.
 */
import type { Language, OutputLanguage, Script, Tone, Variation, WritingMode } from "../../shared/ai/types";

import type { WritingStyle } from "../../shared/settings/writing-style";

export interface GenerateRequest {
  /** The user pressed Retry after a rejected key: send one real request despite the block. Never set automatically. */
  reconnect?: boolean;
  /** Main-owned voice intent; original converts only, styled combines conversion and writing. */
  spokenCommands?: boolean;
  voiceTransform?: "original" | "styled";
  transliterationDirection?: TransliterationDirection;
  contentSubtype?: ContentSubtype;
  customInstruction?: string;
  writingStyle?: WritingStyle;
  text: string;
  mode: WritingMode;
  tone?: Tone;
  /** Stage 8: a variation replaces the mode's style instruction (see prompts/variations.ts). */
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

/** One "More variations" result, normalized from any provider's answer (Stage 8). */
export interface Alternative {
  /** Stable within one answer: "variation-1", "variation-2". */
  id: string;
  /** "Alternative 1", "Alternative 2". */
  label: string;
  text: string;
  /** Set by AIService when the script guard could not confirm the language. */
  warning?: string | null;
}

export interface AIProvider {
  readonly id: string;
  readonly singlePass?: boolean;
  readonly routeIdentity?: string;
  /** Whether the variation chips are backed by this provider (true for every real provider since Stage 8). */
  readonly supportsVariations: boolean;
  generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent>;
  /**
   * Stage 8 "More variations": `count` alternative results in ONE request (not streamed). Must honour the
   * signal (throw GenerationCancelledError) and return validated alternatives (see parseAlternatives).
   */
  generateAlternatives?(request: GenerateRequest, count: number, signal: AbortSignal): Promise<Alternative[]>;
}
