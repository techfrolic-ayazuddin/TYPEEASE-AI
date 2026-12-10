/** Development fixture cannot reach a provider and leaves normal/packaged transcription unchanged. */
import { describe, expect, it } from "vitest";
import { developmentVoiceFixture, VOICE_FIXTURE_TEXT } from "../../src/main/voice/development-fixture";
import { VoiceSettingsSchema } from "../../src/shared/voice";

describe("development insertion transcript", () => {
  it("requires exact opt-in and is unavailable in packaged builds", () => {
    expect(developmentVoiceFixture(true, "1")).toBeUndefined();
    expect(developmentVoiceFixture(false, undefined)).toBeUndefined();
    expect(developmentVoiceFixture(false, "true")).toBeUndefined();
  });
  it("returns a deterministic Unicode multiline transcript without credentials", async () => {
    const fixture = developmentVoiceFixture(false, "1")!;
    const settings = VoiceSettingsSchema.parse({ mode: "original", output: "preserve" });
    expect(await fixture.transcribe(new Uint8Array(), settings, new AbortController().signal)).toBe(
      VOICE_FIXTURE_TEXT,
    );
    expect(VOICE_FIXTURE_TEXT).toContain("\n");
    expect(VOICE_FIXTURE_TEXT).toContain("😀");
  });
  it.each([
    { mode: "concise", output: "preserve" },
    { mode: "original", output: "hi" },
  ])("rejects writing/conversion before a provider could run: %j", async (settings) => {
    await expect(
      developmentVoiceFixture(false, "1")!.transcribe(
        new Uint8Array(),
        VoiceSettingsSchema.parse(settings),
        new AbortController().signal,
      ),
    ).rejects.toThrow("Original mode and Preserve output");
  });
  it("rejects cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      developmentVoiceFixture(false, "1")!.transcribe(
        new Uint8Array(),
        VoiceSettingsSchema.parse({}),
        controller.signal,
      ),
    ).rejects.toThrow("cancelled");
  });
});
