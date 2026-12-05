import { describe, expect, it } from "vitest";
import { IncomingMessageSchema, NotificationSchemas, HelperMethods } from "../../src/main/helper/protocol";
import { MAX_SELECTION_LENGTH, SelectionDetectedSchema } from "../../src/shared/types/helper";

// Real payloads as written by TypeEase.Agent.exe (camelCase, nulls omitted).
const okCapture = {
  captureId: 3,
  status: "ok",
  trigger: "hotkey",
  text: "Hello world",
  textLength: 11,
  method: "uia",
  app: {
    processId: 1234,
    processName: "notepad.exe",
    executablePath: "C:\\Windows\\notepad.exe",
    windowClass: "Notepad",
    isElevated: false,
    windowHandle: "0x1A2B",
  },
  rect: { x: 10, y: 20, width: 300, height: 18 },
  isEditable: true,
  latencyMs: 42,
  timestamp: "2026-12-04T13:00:00.0000000+00:00",
};

describe("helper protocol schemas", () => {
  it("accepts responses, errors and notifications", () => {
    expect(IncomingMessageSchema.safeParse({ jsonrpc: "2.0", id: 1, result: { pong: true } }).success).toBe(
      true,
    );
    expect(
      IncomingMessageSchema.safeParse({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      }).success,
    ).toBe(true);
    expect(IncomingMessageSchema.safeParse({ jsonrpc: "2.0", method: "ready", params: {} }).success).toBe(
      true,
    );
  });

  it("rejects malformed envelopes", () => {
    for (const bad of [
      { id: 1, result: 1 },
      { jsonrpc: "2.0", id: 1, result: 1, extra: true },
      { jsonrpc: "2.0", method: "" },
      { jsonrpc: "2.0", id: { a: 1 }, result: 1 },
      "text",
    ]) {
      expect(IncomingMessageSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("validates selection.detected payloads", () => {
    expect(SelectionDetectedSchema.safeParse(okCapture).success).toBe(true);
    const failed = {
      captureId: 4,
      status: "failed",
      trigger: "button",
      failure: { code: "password-field", message: "x" },
      latencyMs: 3,
      timestamp: "t",
    };
    expect(SelectionDetectedSchema.safeParse(failed).success).toBe(true);
    expect(SelectionDetectedSchema.safeParse({ ...okCapture, method: "magic" }).success).toBe(false);
    expect(
      SelectionDetectedSchema.safeParse({ ...okCapture, text: "x".repeat(MAX_SELECTION_LENGTH + 1) }).success,
    ).toBe(false);
  });

  it("validates selection.available, pointer.down and ready notifications", () => {
    const available = {
      probeId: 1,
      gesture: "drag",
      app: okCapture.app,
      anchor: { x: 100, y: 200 },
      confidence: "confirmed",
      textLength: 5,
      latencyMs: 30,
      fingerprint: "0123456789abcdef",
      mode: "uia-auto",
    };
    expect(NotificationSchemas[HelperMethods.SELECTION_AVAILABLE].safeParse(available).success).toBe(true);
    expect(
      NotificationSchemas[HelperMethods.SELECTION_AVAILABLE].safeParse({ ...available, text: "leak" }).data,
    ).not.toHaveProperty("text");
    expect(
      NotificationSchemas[HelperMethods.POINTER_DOWN].safeParse({ x: 1, y: 2, button: "left" }).success,
    ).toBe(true);
    expect(
      NotificationSchemas[HelperMethods.READY].safeParse({
        version: "0.2.0",
        pid: 5,
        protocolVersion: 1,
        isElevated: false,
      }).success,
    ).toBe(true);
  });
});
