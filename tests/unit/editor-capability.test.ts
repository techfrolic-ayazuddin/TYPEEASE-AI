import { describe, expect, it } from "vitest";
import { captureFeedback, feedback, refusalFeedback, writingFeedback } from "../../src/shared/editor-capability";
import { validateLength } from "../../src/shared/popup/types";

describe("operation-specific editor guidance", () => {
  it.each([
    ["selected", "capture-available"], ["empty", "capture-unavailable"],
    ["reading", "read-only-action"], ["review", "replace-recheck"],
    ["recording", "record-eligible"], ["inserting", "insert-recheck"],
    ["disabled", "copy-only"], ["excluded", "restricted"], ["unknown", "unknown"],
    ["changed", "target-changed"], ["clipboard", "failed"], ["uncertain", "write-uncertain"],
  ] as const)("classifies %s", (reason, kind) => {
    expect(feedback(reason).kind).toBe(kind);
  });
  it("does not reuse the first control's capability for another field in the same app", () => {
    const text = "Please review these notes.";
    expect(writingFeedback(text).kind).toBe("capture-available");
    expect(writingFeedback(text, true).kind).toBe("read-only-action");
    expect(captureFeedback("password-field").kind).toBe("restricted");
    expect(captureFeedback("password-status-unverified").kind).toBe("unknown");
    expect(captureFeedback("private exception").message).not.toMatch(/password|private/);
  });
  it.each(["one two three", "short", "    a b c    ", "कल फिर आएंगे", "kal fir aana", "hi team चलें", "a b " + "x".repeat(3997)])("uses the writing threshold %#", (text) => {
    expect(writingFeedback(text).kind === "capture-available").toBe(validateLength(text) === "ok");
    if (validateLength(text) === "too-short") expect(writingFeedback(text).message).toContain("3 words and 12 characters");
  });
  it("defaults to inspection when a write may already have happened", () => {
    expect(refusalFeedback("selection-changed").kind).toBe("target-changed");
    expect(refusalFeedback("unsupported").kind).toBe("copy-only");
    for (const reason of [undefined, "timeout", "input-blocked", "helper-error", "replace-not-applied"])
      expect(refusalFeedback(reason).kind).toBe("write-uncertain");
  });
});
