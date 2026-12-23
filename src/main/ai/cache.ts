/**
 * TypeEase AI - In-memory LRU cache for AI results (max 100 entries, 30 minute lifetime).
 * Keys are SHA-256 hashes of prompt version + model + mode + target language + text, so the cache never
 * holds the selection as a key. Nothing is written to disk; failed or warned results are never cached.
 */
import { createHash } from "node:crypto";
import type { Language, OutputLanguage, Script, WritingMode } from "../../shared/ai/types";

export const CACHE_MAX_ENTRIES = 100;
export const CACHE_TTL_MS = 30 * 60 * 1000;

export interface CachedResult {
  text: string;
  language: Language;
  script: Script;
}

export class LruCache<V> {
  private readonly entries = new Map<string, { value: V; expiresAt: number }>();

  constructor(
    private readonly max = CACHE_MAX_ENTRIES,
    private readonly ttlMs = CACHE_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    // Refresh recency.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
    while (this.entries.size > this.max) {
      const oldest = this.entries.keys().next().value as string;
      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

export function cacheKey(parts: {
  promptVersion: number;
  provider: string;
  modelId: string;
  mode: WritingMode;
  tone?: string | null;
  variation: string | null;
  outputLanguage: OutputLanguage;
  text: string;
  contentSubtype?: string;
  transliterationDirection?: string;
  customInstruction?: string;
  writingStyle?: unknown;
  spokenCommands?: boolean;
  voiceTransform?: "original" | "styled";
}): string {
  return createHash("sha256")
    .update(
      [
        parts.promptVersion,
        parts.provider,
        parts.modelId,
        // A variation replaces the mode's instruction (Stage 8), so the mode does not change the result.
        parts.variation ? "-" : parts.mode,
        parts.variation ?? "-",
        parts.mode === "change-tone" && !parts.variation ? (parts.tone ?? "polite") : "-",
        parts.contentSubtype ?? "",
        parts.transliterationDirection ?? "",
        parts.voiceTransform ?? "",
        parts.spokenCommands ? "spoken" : "",
        parts.customInstruction ?? "",
        JSON.stringify(parts.writingStyle ?? null),
        parts.writingStyle ? parts.mode : "",
        parts.outputLanguage,
        parts.text,
      ].join("\u0000"),
    )
    .digest("hex");
}
