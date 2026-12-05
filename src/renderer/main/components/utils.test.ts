import { describe, expect, it } from "vitest";
import { cn, formatCompactNumber, greetingFor } from "./utils";

describe("cn", () => {
  it("merges conditional classes and resolves conflicting utilities", () => {
    expect(cn("px-2 text-sm", false && "hidden", "px-4")).toBe("text-sm px-4");
  });

  it("keeps custom font-size tokens separate from text colors", () => {
    expect(cn("text-body text-fg", "text-fg-muted")).toBe("text-body text-fg-muted");
    expect(cn("text-body", "text-small")).toBe("text-small");
  });
});

describe("formatCompactNumber", () => {
  it("formats thousands and millions", () => {
    expect(formatCompactNumber(0)).toBe("0");
    expect(formatCompactNumber(1500)).toBe("1.5k");
    expect(formatCompactNumber(2_000_000)).toBe("2M");
  });
});

describe("greetingFor", () => {
  it("greets by time of day", () => {
    expect(greetingFor(new Date(2026, 0, 1, 9))).toBe("Good morning");
    expect(greetingFor(new Date(2026, 0, 1, 14))).toBe("Good afternoon");
    expect(greetingFor(new Date(2026, 0, 1, 20))).toBe("Good evening");
  });
});
