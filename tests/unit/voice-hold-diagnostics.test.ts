import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createVoiceDiagnostics } from "../../src/main/voice/hold-diagnostics";

const run = "a".repeat(32);
const optIn = { TYPEEASE_VOICE_DIAGNOSTICS: "1", TYPEEASE_VOICE_DIAGNOSTIC_RUN: run };
const build = { packaged: true, fixture: false, electron: "45.6.1" };
let directory: string;
let path: string;
beforeEach(() => {
  vi.useFakeTimers();
  directory = mkdtempSync(join(tmpdir(), "typeease-trace-test-"));
  path = join(directory, "typeease-voice-" + run + ".jsonl");
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  rmSync(directory, { recursive: true, force: true });
});

describe("opt-in voice hold trace", () => {
  it("identifies Slack and the verified typing path without arbitrary app labels", () => {
    const trace = createVoiceDiagnostics(optIn, build, directory);
    trace?.("target-host", "slack");
    trace?.("delivery-method", "unicode-input");
    for (const reason of ["input-not-applied", "input-interrupted", "insertion-mismatch", "readback-unavailable", "target-changed-after-input"])
      trace?.("delivery", reason);
    trace?.("target-host", "private-editor-name");
    const data = readFileSync(path, "utf8");
    expect(data).toContain("slack");
    expect(data).toContain("unicode-input");
    for (const reason of ["input-not-applied", "input-interrupted", "insertion-mismatch", "readback-unavailable", "target-changed-after-input"])
      expect(data).toContain(reason);
    expect(data).not.toContain("private-editor-name");
  });
  it("records hold and media milestones without exposing the configured combination", () => {
    const trace = createVoiceDiagnostics(optIn, build, directory);
    const events = ["hold-claimed", "hold-retained", "hold-cleanup", "hold-rearmed", "stream-ready", "recorder-started"] as const;
    for (const step of events) trace?.(step, "Control+Space", { callback: 1 });
    const text = readFileSync(path, "utf8");
    expect(text).not.toContain("Control");
    expect(text.trim().split("\n").slice(1).map(line => JSON.parse(line).step)).toEqual(events);
  });
  it("records the phase of a recorder fault and nothing else", () => {
    const trace = createVoiceDiagnostics(optIn, build, directory);
    trace?.("recorder-started", "clock-restarted");
    trace?.("capture-fault", "gap");
    trace?.("capture-fault", "Error: private at C:/x.js:1:2");
    const text = readFileSync(path, "utf8");
    expect(text).not.toContain("private");
    expect(text.trim().split("\n").slice(1).map((line) => JSON.parse(line).code)).toEqual(["clock-restarted", "gap", "unknown"]);
  });
  it("keeps segment accounting content-free",()=>{
    const trace=createVoiceDiagnostics(optIn,build,directory);
    const context={sequence:2,durationMs:10.125,byteLength:368,finalizedUs:31,bufferedBytes:814,continuity:"contiguous" as const,audio:"private"};
    trace?.("segment-sealed",undefined,context);
    const text=readFileSync(path,"utf8");
    expect(text).not.toContain("private");
    expect(JSON.parse(text.trim().split("\n")[1])).toMatchObject({segment:2,durationMs:10.125,bytes:368,finalizedUs:31,bufferedBytes:814,continuity:"contiguous"});
  });
  it("creates no capture when disabled or given an invalid run identifier", () => {
    expect(createVoiceDiagnostics({}, build, directory)).toBeUndefined();
    expect(createVoiceDiagnostics({ ...optIn, TYPEEASE_VOICE_DIAGNOSTIC_RUN: "../private" }, build, directory)).toBeUndefined();
    expect(readdirSync(directory)).toEqual([]);
  });
  it("records a ready handshake, safe fields and a live pulse in parseable rows", () => {
    const trace = createVoiceDiagnostics(optIn, build, directory);
    trace?.("shortcut-callback", "private window title", { callback: 1 });
    const context = { callback: 1, attempt: 1, phase: "preparing" as const, elapsedMs: 340, transcript: "private" };
    trace?.("native-cancelled", "foreground-check-failed", context);
    vi.advanceTimersByTime(1000);
    const text = readFileSync(path, "utf8");
    const rows = text.trim().split("\n").map(line => JSON.parse(line));
    expect(rows.map(row => row.seq)).toEqual([1, 2, 3, 4]);
    expect(rows[0]).toMatchObject({ step: "diagnostic-ready", run, pid: process.pid, ...build });
    expect(rows[1]).toMatchObject({ step: "shortcut-callback", callback: 1, code: "unknown" });
    expect(rows[2]).toMatchObject({
      step: "native-cancelled", code: "foreground-check-failed", callback: 1, attempt: 1, elapsedMs: 340,
    });
    expect(rows[3].step).toBe("diagnostic-pulse");
    expect(text).not.toContain("private");
  });
  it("records same-attempt host and focus outcomes without retaining unknown host names", () => {
    const trace = createVoiceDiagnostics(optIn, build, directory);
    trace?.("target-host", "chrome", { attempt: 1 });
    trace?.("native-hold", "editor-focus-recovered", { attempt: 1 });
    trace?.("target-host", "private-editor.exe", { attempt: 2 });
    const rows = readFileSync(path, "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(rows.slice(1)).toMatchObject([
      { step: "target-host", code: "chrome", attempt: 1 },
      { step: "native-hold", code: "editor-focus-recovered", attempt: 1 },
      { step: "target-host", code: "unknown", attempt: 2 },
    ]);
  });
  it("does not replace a capture and keeps I/O failures out of the caller", () => {
    writeFileSync(path, "prior");
    expect(createVoiceDiagnostics(optIn, build, directory)).toBeUndefined();
    expect(readFileSync(path, "utf8")).toBe("prior");
    expect(createVoiceDiagnostics(optIn, build, join(directory, "missing"))).toBeUndefined();
  });
});
