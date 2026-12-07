import { describe, expect, it, vi } from "vitest";
import { ApplyFlow, buildReplaceRequest, preserveEdgeNewlines } from "../../src/main/selection/apply-flow";
import type { TextReplaceRequest, TextReplaceResult } from "../../src/main/helper/protocol";
import type { SelectionDetected } from "../../src/shared/types/helper";

function capture(overrides: Partial<SelectionDetected> = {}): SelectionDetected {
  return {
    captureId: 7,
    status: "ok",
    trigger: "button",
    text: "old text here",
    textLength: 13,
    method: "uia",
    runtimeId: "42.7.1",
    app: {
      windowHandle: "0x1A2B",
      processId: 10,
      processName: "notepad.exe",
      windowClass: "Notepad",
      appName: "Notepad",
    },
    ...overrides,
  } as SelectionDetected;
}

const silentLogger = { info: () => undefined };

describe("buildReplaceRequest", () => {
  it("builds a request from the stored capture (never from the renderer)", () => {
    const request = buildReplaceRequest(capture(), "new improved text");
    expect(request).toEqual<TextReplaceRequest>({
      targetWindow: "0x1A2B",
      targetPid: 10,
      expected: "old text here",
      replacement: "new improved text",
      method: "uia",
      runtimeId: "42.7.1",
      sessionId: 7,
      allowTyping: true,
    });
  });

  it("carries the clipboard method and a missing runtime id", () => {
    const request = buildReplaceRequest(capture({ method: "clipboard", runtimeId: undefined }), "x y z");
    expect(request).toMatchObject({ method: "clipboard", runtimeId: null });
  });

  it("keeps the selection's edge newlines so a whole-line replacement does not merge lines", () => {
    expect(buildReplaceRequest(capture({ text: "old line\r\n" }), "new line")?.replacement).toBe(
      "new line\r\n",
    );
    expect(preserveEdgeNewlines("line\n", "fixed line")).toBe("fixed line\n");
    expect(preserveEdgeNewlines("\n\nindented", "fixed")).toBe("\n\nfixed");
    expect(preserveEdgeNewlines("no breaks", "fixed")).toBe("fixed");
    // A multi-line selection keeps the AI's internal line breaks untouched.
    expect(preserveEdgeNewlines("a\nb\n", "x\ny")).toBe("x\ny\n");
  });

  it("fails closed for an unusable capture", () => {
    expect(buildReplaceRequest(capture({ app: undefined }), "new text")).toBeNull();
    expect(buildReplaceRequest(capture({ text: undefined }), "new text")).toBeNull();
    expect(buildReplaceRequest(capture(), "   ")).toBeNull();
    expect(buildReplaceRequest(capture(), "x".repeat(4001))).toBeNull();
  });
});

describe("ApplyFlow", () => {
  it("sends the request to the helper and returns its result", async () => {
    const replaceText = vi.fn<(r: TextReplaceRequest) => Promise<TextReplaceResult>>().mockResolvedValue({
      outcome: "applied",
      method: "paste",
      clipboardRestore: "restored",
    });
    const flow = new ApplyFlow({ replaceText }, silentLogger);
    const result = await flow.apply(capture(), "new improved text");
    expect(result.outcome).toBe("applied");
    expect(replaceText).toHaveBeenCalledWith(
      expect.objectContaining({ targetWindow: "0x1A2B", expected: "old text here" }),
    );
  });

  it("does not call the helper for an invalid session", async () => {
    const replaceText = vi.fn();
    const flow = new ApplyFlow({ replaceText }, silentLogger);
    const result = await flow.apply(capture({ text: undefined }), "new text");
    expect(result.outcome).toBe("failed");
    expect(replaceText).not.toHaveBeenCalled();
  });

  it("keeps per-session outcome counts in memory", async () => {
    const outcomes: TextReplaceResult["outcome"][] = ["applied", "applied", "selection-changed", "failed"];
    let i = 0;
    const flow = new ApplyFlow({ replaceText: async () => ({ outcome: outcomes[i++] }) }, silentLogger);
    for (const _ of outcomes) await flow.apply(capture(), "new text here");
    expect(flow.counts.applied).toBe(2);
    expect(flow.counts["selection-changed"]).toBe(1);
    expect(flow.counts.failed).toBe(1);
  });

  it("logs outcomes and lengths only, never the text", async () => {
    const lines: Array<Record<string, unknown>> = [];
    const flow = new ApplyFlow(
      { replaceText: async () => ({ outcome: "applied", method: "paste", clipboardRestore: "restored" }) },
      { info: (_m, meta) => lines.push(meta ?? {}) },
    );
    await flow.apply(capture(), "the new improved text");
    const logged = JSON.stringify(lines);
    expect(logged).toContain('"outcome":"applied"');
    expect(logged).toContain('"replacementLength":21');
    expect(logged).not.toContain("old text here");
    expect(logged).not.toContain("improved");
  });
});
