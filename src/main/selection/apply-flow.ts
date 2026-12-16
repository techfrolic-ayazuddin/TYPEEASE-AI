/**
 * TypeEase AI - Apply flow (Stage 6).
 *
 * Builds a text.replace request from the stored capture (never from the renderer) and sends it to the
 * native helper, which performs every safety check and the actual Windows text replacement. Keeps an
 * in-memory tally of Apply outcomes for the current app session (no persistence, no text).
 */
import type { SelectionDetected } from "../../shared/types/helper";
import type { ReplaceOutcome, TextReplaceRequest, TextReplaceResult } from "../helper/protocol";

export interface ReplaceCapableHelper {
  replaceText(request: TextReplaceRequest): Promise<TextReplaceResult>;
}

type Logger = {
  info: (message: string, meta?: Record<string, string | number | boolean | null>) => void;
};

export type ApplyUsage = Record<ReplaceOutcome, number>;

export class ApplyFlow {
  private readonly usage: ApplyUsage = {
    applied: 0,
    "selection-changed": 0,
    "target-changed": 0,
    "elevated-target": 0,
    unsupported: 0,
    failed: 0,
    cancelled: 0,
  };

  constructor(
    private readonly helper: ReplaceCapableHelper,
    private readonly logger: Logger,
  ) {}

  /** The session-only usage counters (memory only; reset when the app restarts). */
  get counts(): Readonly<ApplyUsage> {
    return this.usage;
  }

  async apply(capture: SelectionDetected, replacement: string): Promise<TextReplaceResult> {
    const request = buildReplaceRequest(capture, replacement);
    if (!request) return { outcome: "failed", reason: "invalid-session" };

    // Older helpers can try typing after an unconfirmed paste. Never request a second write.
    const result = await this.helper.replaceText({ ...request, allowTyping: false });
    this.usage[result.outcome] += 1;
    // Lengths and outcomes only; never the selected or generated text.
    this.logger.info("Apply", {
      outcome: result.outcome,
      method: result.method ?? null,
      clipboardRestore: result.clipboardRestore ?? null,
      reason: result.reason ?? null,
      process: capture.app?.processName ?? null,
      captureMethod: request.method,
      expectedLength: request.expected.length,
      replacementLength: request.replacement.length,
    });
    return result;
  }
}

/**
 * Keep the leading and trailing line breaks of the original selection on the replacement, so replacing a
 * whole line (which often includes its newline, e.g. a triple-click) does not merge it with the next line.
 * The AI text itself is otherwise left untouched.
 */
export function preserveEdgeNewlines(expected: string, replacement: string): string {
  const lead = /^[\r\n]+/.exec(expected)?.[0] ?? "";
  const trail = /[\r\n]+$/.exec(expected)?.[0] ?? "";
  const core = replacement.replace(/^[\r\n]+/, "").replace(/[\r\n]+$/, "");
  return `${lead}${core}${trail}`;
}

/** Build a validated replace request, or null when the capture cannot be applied (fail closed). */
export function buildReplaceRequest(
  capture: SelectionDetected,
  replacement: string,
): TextReplaceRequest | null {
  const targetWindow = capture.app?.windowHandle;
  const expected = capture.text;
  if (!capture.app?.processId || !targetWindow || !expected || replacement.trim().length === 0) return null;
  // The helper caps replacements at 4,000 characters.
  if (replacement.length > 4000) return null;
  return {
    targetWindow,
    targetPid: capture.app.processId,
    expected,
    replacement: preserveEdgeNewlines(expected, replacement),
    method: capture.method === "clipboard" ? "clipboard" : "uia",
    runtimeId: capture.runtimeId ?? null,
    sessionId: capture.captureId,
    allowTyping: true,
  };
}
