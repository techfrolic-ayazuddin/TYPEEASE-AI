import { describe, expect, it } from "vitest";
import { AI_ERROR_COPY, AI_ERROR_KINDS, resolveAiErrorCopy } from "../../src/shared/ai/errors";

/**
 * Regression for the Stage 7 bug where every provider's auth error read "Update your OpenAI API key",
 * even when OpenRouter (or another provider) was active. Error copy must name the ACTIVE provider.
 */
describe("provider-specific error copy", () => {
  it("names the active provider in the auth error (not a hardcoded brand)", () => {
    const openrouter = resolveAiErrorCopy("auth", "OpenRouter");
    expect(openrouter.message).toContain("OpenRouter");
    expect(openrouter.message).not.toContain("OpenAI");

    const openai = resolveAiErrorCopy("auth", "OpenAI");
    expect(openai.message).toContain("OpenAI");
  });

  it("uses the provider name in the not-configured title and message", () => {
    const copy = resolveAiErrorCopy("not-configured", "Groq");
    expect(copy.title).toBe("Connect Groq to start");
    expect(copy.message).toContain("Groq");
  });

  it("names the provider in rate-limit and quota copy", () => {
    expect(resolveAiErrorCopy("rate-limit", "Anthropic Claude").message).toContain("Anthropic Claude");
    expect(resolveAiErrorCopy("quota", "DeepSeek").message).toContain("DeepSeek");
  });

  it("falls back to a neutral name and never leaves a {provider} placeholder", () => {
    for (const kind of AI_ERROR_KINDS) {
      for (const name of [null, undefined, "", "   "]) {
        const copy = resolveAiErrorCopy(kind, name);
        expect(copy.title, kind).not.toContain("{provider}");
        expect(copy.message, kind).not.toContain("{provider}");
      }
    }
  });

  it("keeps retry/settings flags from the base copy", () => {
    const base = AI_ERROR_COPY.auth;
    const resolved = resolveAiErrorCopy("auth", "OpenRouter");
    expect(resolved.retry).toBe(base.retry);
    expect(resolved.settings).toBe(base.settings);
  });

  it("no base copy hardcodes a specific provider brand", () => {
    for (const kind of AI_ERROR_KINDS) {
      expect(AI_ERROR_COPY[kind].title, kind).not.toContain("OpenAI");
      expect(AI_ERROR_COPY[kind].message, kind).not.toContain("OpenAI");
    }
  });
});
