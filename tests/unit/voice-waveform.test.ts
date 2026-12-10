import { describe, expect, it } from "vitest";
import { smoothVoiceLevel } from "../../src/renderer/voice/waveform";

describe("voice level display", () => {
  it("stays still at the recorder noise floor and never invents audio activity", () => {
    expect(smoothVoiceLevel(0, 0, 100)).toBe(0);
    expect(smoothVoiceLevel(0, 0.064, 100)).toBe(0);
  });
  it("rises smoothly and falls more slowly into silence", () => {
    const attack = smoothVoiceLevel(0, 1, 100);
    const second = smoothVoiceLevel(attack, 1, 100);
    const decay = smoothVoiceLevel(attack, 0, 100);
    expect(attack).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(attack);
    expect(second).toBeLessThan(1);
    expect(decay).toBeGreaterThan(0);
    expect(attack - decay).toBeLessThan(attack);
    expect(smoothVoiceLevel(decay, 0, 2000)).toBe(0);
  });
  it("responds to stronger input with a higher level and respects elapsed time", () => {
    expect(smoothVoiceLevel(0, 0.8, 100)).toBeGreaterThan(smoothVoiceLevel(0, 0.3, 100));
    expect(smoothVoiceLevel(0.2, 1, 0)).toBe(0.2);
    expect(smoothVoiceLevel(0.2, 1, -1)).toBe(0.2);
  });
});
