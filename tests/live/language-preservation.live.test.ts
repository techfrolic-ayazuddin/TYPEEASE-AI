/**
 * Opt-in LIVE tests against the real OpenAI API (cost: a few cents with gpt-6-luna).
 *
 *   PowerShell:  $env:RUN_LIVE_AI_TESTS=1; $env:OPENAI_API_KEY="sk-..."; npx vitest run tests/live
 *
 * Skipped unless RUN_LIVE_AI_TESTS=1 and OPENAI_API_KEY are set, so `npm test` never needs a key or spends
 * credits. Checks language/script preservation (≥ 95 % of fixtures), the four modes, translation, and that
 * outputs contain no commentary.
 */
import { describe, expect, it } from "vitest";
import OpenAI from "openai";
import fixtures from "../fixtures/language-cases.json";
import { OpenAIProvider } from "../../src/main/ai/providers/openai-provider";
import { AIService } from "../../src/main/ai/ai-service";
import { MODELS } from "../../src/main/ai/config/models";
import { detectLanguage } from "../../src/main/language/detector";
import { checkScript } from "../../src/main/language/script-guard";
import type { GenerateEvent, GenerateRequest } from "../../src/main/ai/types";
import type { OutputLanguage, WritingMode } from "../../src/shared/ai/types";

const enabled = process.env.RUN_LIVE_AI_TESTS === "1" && Boolean(process.env.OPENAI_API_KEY);
const tier = process.env.LIVE_MODEL_TIER === "quality" ? "quality" : "fast";

const client = enabled
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: 20_000 })
  : null;
const provider = new OpenAIProvider(async () => ({ client: client!, model: MODELS[tier] }));
const silent = { info: () => undefined, warn: () => undefined };
const service = new AIService({ provider: () => provider, modelId: () => MODELS[tier].id, logger: silent });

async function run(text: string, mode: WritingMode = "improve", outputLanguage: OutputLanguage = "same") {
  const d = detectLanguage(text);
  const request: GenerateRequest = {
    text,
    mode,
    variation: null,
    inputLanguage: d.language,
    inputScript: d.script,
    languageConfident: !d.uncertain,
    outputLanguage,
  };
  let done: Extract<GenerateEvent, { type: "done" }> | null = null;
  let deltas = 0;
  for await (const event of service.generate(request, new AbortController().signal)) {
    if (event.type === "delta") deltas++;
    if (event.type === "done") done = event;
  }
  return { done: done!, deltas, detection: d };
}

const COMMENTARY = /^(here(?:'s| is)|sure|certainly|of course)\b|improved (text|version)\s*:/i;
const longEnough = (fixtures.cases as Array<{ text: string; uncertain?: boolean }>).filter(
  (c) => !c.uncertain,
);

describe.skipIf(!enabled)(`LIVE OpenAI (${MODELS[tier].id})`, () => {
  it("preserves language and script for ≥ 95 % of the fixtures, without commentary", async () => {
    let preserved = 0;
    const failures: string[] = [];
    for (const c of longEnough) {
      const { done, detection } = await run(c.text);
      const guard = checkScript({
        input: c.text,
        inputLanguage: detection.language,
        inputScript: detection.script,
        target: detection.language,
        explicitTarget: false,
        output: done.text,
      });
      const ok = guard.ok && !done.warning && !COMMENTARY.test(done.text);
      if (ok) preserved++;
      else failures.push(`${(c as { id?: string }).id}: ${guard.reason ?? done.warning ?? "commentary"}`);
    }
    console.log(`preserved ${preserved}/${longEnough.length}`, failures);
    expect(preserved / longEnough.length).toBeGreaterThanOrEqual(0.95);
  }, 600_000);

  it("streams the four modes for the Stage 5 examples", async () => {
    for (const text of [
      "I am not understand this task please explain me again.",
      "Mujhe kal office aane me thoda late ho sakta hai.",
      "मुझे यह काम समझ नहीं आ रहा है।",
      "Sir, maine website ka frontend complete kar diya hai but backend integration abhi pending hai.",
    ]) {
      for (const mode of ["improve", "grammar", "professional", "friendly"] as const) {
        const { done, deltas } = await run(text, mode);
        console.log(mode, "|", text, "→", done.text, done.warning ?? "");
        expect(deltas).toBeGreaterThan(0);
        expect(done.text.length).toBeGreaterThan(0);
        expect(done.warning ?? null).toBeNull();
      }
    }
  }, 600_000);

  it("translates only into the chosen language", async () => {
    const { done } = await run("I am not understand this task please explain me again.", "improve", "hi");
    expect(detectLanguage(done.text).language).toBe("hi");
    const hinglish = await run(
      "I am not understand this task please explain me again.",
      "improve",
      "hinglish",
    );
    expect(detectLanguage(hinglish.done.text).script).toBe("latin");
  }, 120_000);
});

describe.skipIf(enabled)("LIVE OpenAI (skipped)", () => {
  it("needs RUN_LIVE_AI_TESTS=1 and OPENAI_API_KEY", () => {
    expect(enabled).toBe(false);
  });
});
