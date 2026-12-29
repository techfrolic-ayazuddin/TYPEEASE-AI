import { describe, expect, it } from "vitest";
import { canRegenerate, popupReducer, type PopupEvent } from "../../src/shared/popup/state";
import {
  INITIAL_POPUP_STATE,
  isShortText,
  PopupActionSchema,
  type PopupState,
  validateLength,
} from "../../src/shared/popup/types";
import { diffWords, tokenize } from "../../src/shared/popup/diff";
import {
  OUTSIDE_CLICK_GRACE_MS,
  onForegroundChange,
  shouldDismissOnPointerDown,
} from "../../src/main/popup/dismiss-policy";
import { LANGUAGE_LABEL, resolveOutputLanguage } from "../../src/shared/ai/types";

const run = (events: PopupEvent[], start: PopupState = INITIAL_POPUP_STATE) =>
  events.reduce(popupReducer, start);

const open = (original: string, sessionId = 1): PopupEvent => ({
  type: "open",
  sessionId,
  original,
  inputLanguage: "en",
  inputScript: "latin",
  languageUncertain: false,
  variationsAvailable: true,
  appName: "Notepad",
  placement: "below",
  reduceMotion: false,
});

const TEXT = "Please review this sentence for me.";

describe("selection length rules", () => {
  it("needs at least one word and at most 4,000 characters (B18)", () => {
    for (const nothing of ["", "   ", "42", "12:30 – 14:00", "→ ✓"]) expect(validateLength(nothing)).toBe("too-short");
    for (const word of ["hello", "a", "नमस्ते", "你好", "Please check this"]) expect(validateLength(word)).toBe("ok");
    expect(validateLength("x ".repeat(2001))).toBe("too-long");
    expect(validateLength("word ".repeat(799) + "end")).toBe("ok");
  });
});

describe("short text (B18)", () => {
  it("recognises single words and short phrases, also without spaces between words", () => {
    for (const text of ["recieve", "hello world", "a b c", "misunderstanding responsibilities", "कल मिलेंगे", "你好"])
      expect(isShortText(text), text).toBe(true);
    for (const text of ["Please check this", "मुझे कल छुट्टी चाहिए", "我今天去了商店买了很多东西"])
      expect(isShortText(text), text).toBe(false);
  });

  it("waits for the user's choice instead of rewriting a single word", () => {
    const s = run([{ ...open("recieve"), defaultMode: "professional" } as PopupEvent]);
    expect(s).toMatchObject({ phase: "choose-action", mode: "grammar", shortText: true, outputLanguage: "same" });
    expect(canRegenerate(s)).toBe(true);
    expect(run([open(TEXT)])).toMatchObject({ phase: "loading", shortText: false });
  });
});

describe("popup reducer", () => {
  it("open → loading → streaming → result", () => {
    let s = run([open(TEXT)]);
    expect(s).toMatchObject({ visible: true, phase: "loading", original: TEXT, appName: "Notepad" });
    s = run(
      [
        { type: "generation-started", note: null },
        { type: "delta", text: "Please " },
      ],
      s,
    );
    expect(s.phase).toBe("streaming");
    expect(s.output).toBe("Please ");
    s = run(
      [
        { type: "delta", text: "review." },
        { type: "done", text: "Please review." },
      ],
      s,
    );
    expect(s).toMatchObject({ phase: "result", output: "Please review." });
  });

  it("opens in too-short / too-long without generating", () => {
    expect(run([open("42")]).phase).toBe("too-short");
    expect(run([open("x".repeat(4001))]).phase).toBe("too-long");
    const s = run([open("42"), { type: "generation-started", note: null }]);
    expect(s.phase).toBe("too-short");
  });

  it("errors carry a message and allow retry", () => {
    const s = run([open(TEXT), { type: "failed", kind: "server", message: "boom", canRetry: true }]);
    expect(s).toMatchObject({ phase: "error", error: "boom", canRetry: true });
    expect(canRegenerate(s)).toBe(true);
    const e = run([
      {
        type: "open-error",
        sessionId: 2,
        message: "Couldn't read",
        canRetry: true,
        placement: "above",
        reduceMotion: false,
      },
    ]);
    expect(e).toMatchObject({ visible: true, phase: "error", placement: "above" });
  });

  it("ignores stale deltas after the result", () => {
    const s = run([open(TEXT), { type: "done", text: "Done." }, { type: "delta", text: "late" }]);
    expect(s.output).toBe("Done.");
  });

  it("a refresh in place keeps mode, pin, Show Changes and output language", () => {
    const s = run([
      open(TEXT),
      { type: "set-mode", mode: "professional" },
      { type: "toggle-pin" },
      { type: "toggle-changes" },
      { type: "set-output-language", language: "hi" },
      open("Another sentence to improve now.", 2),
    ]);
    expect(s).toMatchObject({
      sessionId: 2,
      mode: "professional",
      pinned: true,
      showChanges: true,
      outputLanguage: "hi",
    });
    expect(s.output).toBe("");
  });

  it("a fresh open after hiding resets the options", () => {
    const s = run([
      open(TEXT),
      { type: "toggle-pin" },
      { type: "closing" },
      { type: "hidden" },
      open(TEXT, 2),
    ]);
    expect(s.pinned).toBe(false);
    expect(s.mode).toBe("improve");
  });

  it("set-mode clears the variation; variations toggle", () => {
    let s = run([open(TEXT), { type: "set-variation", variation: "polite" }]);
    expect(s.variation).toBe("polite");
    s = run([{ type: "set-mode", mode: "friendly" }], s);
    expect(s).toMatchObject({ mode: "friendly", variation: null });
  });

  it("copied only applies to a result; selection-invalid keeps the result", () => {
    expect(run([open(TEXT), { type: "copied" }]).copied).toBe(false);
    const s = run([
      open(TEXT),
      { type: "done", text: "Done." },
      { type: "copied" },
      { type: "selection-invalid" },
    ]);
    expect(s).toMatchObject({ copied: true, selectionValid: false, output: "Done." });
  });

  it("apply transitions: applying → applied / blocked / failed, and reset on a new generation", () => {
    const done = run([open(TEXT), { type: "done", text: "Done." }]);
    const applying = popupReducer(done, { type: "apply-started" });
    expect(applying.applyStatus).toBe("applying");
    expect(popupReducer(applying, { type: "applied" }).applyStatus).toBe("applied");
    const blocked = popupReducer(applying, {
      type: "apply-blocked",
      message: "Selection changed in the app.",
    });
    expect(blocked).toMatchObject({ applyStatus: "blocked", applyMessage: "Selection changed in the app." });
    const failed = popupReducer(applying, {
      type: "apply-failed",
      message: "Couldn't apply here.",
    });
    expect(failed).toMatchObject({ applyStatus: "failed", copied: false });
    // apply events are ignored unless we are mid-apply.
    expect(popupReducer(done, { type: "applied" }).applyStatus).toBe("idle");
    // A new generation clears any apply state.
    expect(popupReducer(blocked, { type: "generation-started", note: null }).applyStatus).toBe("idle");
  });

  it("closing then hidden returns to the initial state", () => {
    const s = run([open(TEXT), { type: "closing" }]);
    expect(s.closing).toBe(true);
    expect(run([{ type: "hidden" }], s)).toMatchObject({ visible: false, phase: "hidden", original: "" });
  });
});

describe("language badge and output language", () => {
  it("labels and resolves languages", () => {
    expect(LANGUAGE_LABEL.hinglish).toBe("Hinglish");
    expect(resolveOutputLanguage("same", "hi")).toBe("hi");
    expect(resolveOutputLanguage("en", "hinglish")).toBe("en");
  });
});

describe("Show Changes diff", () => {
  it("marks added and removed words; same + added reproduces the revised text exactly", () => {
    const original = "I am not understand this task.";
    const revised = "I do not understand this task.";
    const parts = diffWords(original, revised);
    // Removed words before a replacement lose their own trailing space (the view adds one), so the
    // original is reproduced up to whitespace; the revised text is reproduced exactly.
    expect(
      parts
        .filter((p) => p.type !== "added")
        .map((p) => p.text)
        .join("")
        .replace(/\s+/g, " "),
    ).toBe(original.replace("am ", "am"));
    expect(
      parts
        .filter((p) => p.type !== "removed")
        .map((p) => p.text)
        .join(""),
    ).toBe(revised);
    expect(parts.find((p) => p.type === "removed")?.text.trim()).toBe("am");
    expect(parts.find((p) => p.type === "added")?.text.trim()).toBe("do");
  });

  it("handles identical, empty and Devanagari text", () => {
    expect(diffWords("same text", "same text").every((p) => p.type === "same")).toBe(true);
    expect(diffWords("", "new")).toEqual([{ type: "added", text: "new" }]);
    const hi = diffWords("मुझे थोड़ा लेट", "मुझे थोड़ी देर");
    expect(hi[0]).toEqual({ type: "same", text: "मुझे " });
    expect(tokenize("a  b").join("")).toBe("a  b");
  });
});

describe("dismiss policy", () => {
  const ctx = { visible: true, closing: false, pinned: false, dragging: false, shownAt: 1000, now: 2000 };

  it("closes on an outside click after the grace period", () => {
    expect(shouldDismissOnPointerDown(ctx, false)).toBe(true);
    expect(shouldDismissOnPointerDown({ ...ctx, now: 1000 + OUTSIDE_CLICK_GRACE_MS - 1 }, false)).toBe(false);
  });

  it("never closes for clicks inside, while pinned, dragging or already closing", () => {
    expect(shouldDismissOnPointerDown(ctx, true)).toBe(false);
    expect(shouldDismissOnPointerDown({ ...ctx, pinned: true }, false)).toBe(false);
    expect(shouldDismissOnPointerDown({ ...ctx, dragging: true }, false)).toBe(false);
    expect(shouldDismissOnPointerDown({ ...ctx, closing: true }, false)).toBe(false);
    expect(shouldDismissOnPointerDown({ ...ctx, visible: false }, false)).toBe(false);
  });

  it("closes on Alt+Tab to another window; a pinned popup only invalidates", () => {
    expect(onForegroundChange(ctx, "0x10", "0x20")).toBe("close");
    expect(onForegroundChange({ ...ctx, pinned: true }, "0x10", "0x20")).toBe("invalidate");
    expect(onForegroundChange(ctx, "0x10", "0x10")).toBe("ignore");
    expect(onForegroundChange({ ...ctx, visible: false }, "0x10", "0x20")).toBe("ignore");
  });
});

describe("popup actions (renderer → main)", () => {
  it("accepts the known actions", () => {
    for (const action of [
      { type: "set-mode", mode: "grammar" },
      { type: "set-variation", variation: null },
      { type: "set-output-language", language: "hinglish" },
      { type: "copy" },
      { type: "apply" },
      { type: "resize", height: 240 },
      { type: "drag", phase: "move", screenX: -1200, screenY: 40 },
    ]) {
      expect(PopupActionSchema.safeParse(action).success).toBe(true);
    }
  });

  it("rejects unknown actions, extra fields and bad values (Apply carries no text; no replace channel)", () => {
    for (const action of [
      { type: "apply", text: "x" },
      { type: "replace", text: "x" },
      { type: "copy", text: "anything" },
      { type: "set-mode", mode: "translate" },
      { type: "resize", height: Number.POSITIVE_INFINITY },
      { type: "drag", phase: "fly", screenX: 0, screenY: 0 },
    ]) {
      expect(PopupActionSchema.safeParse(action).success).toBe(false);
    }
  });
});
