/** Exercise diagnostic pipe transport with real subprocesses, without probing the desktop. */
import { spawn } from "node:child_process";
import { describe, expect, it, vi } from "vitest";

const script = "../../scripts/voice-diagnose.mjs";
const { collectDiagnostic, diagnosticOptions } = await import(script);
const report = { schema: 3, reason: "synthetic-test", insertionAuthorized: false };

function run(source: string, timeoutMs = 5000) {
  const output = vi.fn(),
    error = vi.fn();
  const launch = vi.fn((_file: string, _args: string[], options: Parameters<typeof spawn>[2]) =>
    spawn(process.execPath, ["-e", source], options),
  );
  return {
    output,
    error,
    launch,
    result: collectDiagnostic("synthetic", [], { launch, output, error, timeoutMs }),
  };
}

describe("voice diagnostic command transport", () => {
  it("selects explicit Teams waiting without combining it with a countdown", () => {
    expect(diagnosticOptions(["--teams"])).toMatchObject({
      nativeArgs: ["--voice-diagnostics", "--wait-for-teams"],
      timeoutMs: 60000,
    });
    expect(diagnosticOptions(["--teams", "15"])).toBeNull();
    expect(diagnosticOptions(["--unknown"])).toBeNull();
    expect(diagnosticOptions(["16"])).toBeNull();
  });
  it("preserves default and explicit bounded countdowns", () => {
    expect(diagnosticOptions([])).toMatchObject({
      nativeArgs: ["--voice-diagnostics", "--delay-seconds", "8"],
      timeoutMs: 18000,
    });
    expect(diagnosticOptions(["15"])).toMatchObject({
      nativeArgs: ["--voice-diagnostics", "--delay-seconds", "15"],
      timeoutMs: 25000,
    });
  });
  it("captures a split report through explicit pipes and prints readable JSON", async () => {
    const json = JSON.stringify(report);
    const f = run(
      `process.stdout.write(${JSON.stringify(json.slice(0, 12))}); setTimeout(() => process.stdout.write(${JSON.stringify(json.slice(12))}), 20)`,
    );
    expect(await f.result).toBe(0);
    expect(f.launch).toHaveBeenCalledWith("synthetic", [], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    expect(f.output).toHaveBeenCalledWith(JSON.stringify(report, null, 2));
    expect(f.error).not.toHaveBeenCalled();
  });
  it("fails visibly when a helper exits successfully without output", async () => {
    const f = run("");
    expect(await f.result).toBe(1);
    expect(f.error).toHaveBeenCalledWith(expect.stringContaining("without JSON"));
    expect(f.output).not.toHaveBeenCalled();
  });
  it.each(["not-json", "{}", '{"schema":1,"reason":"test","insertionAuthorized":true}'])(
    "rejects malformed or wrong reports: %s",
    async (value) => {
      const f = run(`process.stdout.write(${JSON.stringify(value)})`);
      expect(await f.result).toBe(1);
      expect(f.error).toHaveBeenCalledWith(expect.stringContaining("invalid JSON"));
      expect(f.output).not.toHaveBeenCalled();
    },
  );
  it("reports exit failure without forwarding raw stderr", async () => {
    const f = run("process.stderr.write('synthetic private detail'); process.exitCode=2");
    expect(await f.result).toBe(1);
    expect(f.error).toHaveBeenCalledWith(expect.stringContaining("exit 2"));
    expect(JSON.stringify(f.error.mock.calls)).not.toContain("private detail");
  });
  it("bounds output", async () => {
    const f = run("process.stdout.write('x'.repeat(70000))");
    expect(await f.result).toBe(1);
    expect(f.error).toHaveBeenCalledWith(expect.stringContaining("exceeded"));
    expect(f.output).not.toHaveBeenCalled();
  });
  it("terminates a stuck diagnostic with a visible timeout", async () => {
    const f = run("setInterval(() => {}, 1000)", 200);
    expect(await f.result).toBe(1);
    expect(f.error).toHaveBeenCalledWith(expect.stringContaining("timed out"));
  });
  it("reports failure to launch", async () => {
    const error = vi.fn();
    expect(await collectDiagnostic("missing-typeease-test-executable", [], { error })).toBe(1);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith("Native diagnostic could not start.");
  });
});
