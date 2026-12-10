/** Explicit, one-shot, metadata-only native probe; no application profile, input or audio access. */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const helper = resolve(dirname(fileURLToPath(import.meta.url)), "../resources/native/TypeEase.Agent.exe");
// WinExe has no attached console. Supply real pipes instead of relying on the
// terminal handles inherited through npm/cmd/PowerShell, and wait for their drain.
export function collectDiagnostic(
  executable,
  args,
  {
    launch = spawn,
    output = (line) => console.log(line),
    error = (line) => console.error(line),
    timeoutMs = 25_000,
  } = {},
) {
  return new Promise((resolveResult) => {
    let child;
    try {
      child = launch(executable, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    } catch {
      error("Native diagnostic could not start.");
      resolveResult(1);
      return;
    }
    let stdout = "",
      size = 0,
      settled = false;
    const finish = (code, message) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (message) error(message);
      resolveResult(code);
    };
    const timer = setTimeout(() => {
      finish(1, "Native diagnostic timed out without a complete result.");
      child.kill();
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (settled) return;
      size += Buffer.byteLength(chunk);
      if (size > 65_536) {
        finish(1, "Native diagnostic output exceeded its limit.");
        child.kill();
        return;
      }
      stdout += chunk;
    });
    // Drain stderr but never echo raw native exception details or local paths.
    child.stderr.resume();
    child.on("error", () => finish(1, "Native diagnostic could not start."));
    child.on("close", (code) => {
      if (settled) return;
      if (code !== 0) {
        finish(
          1,
          `Native diagnostic failed (exit ${code ?? "unknown"}). Try npm.cmd run native:build after exiting TypeEase.`,
        );
        return;
      }
      if (!stdout.trim()) {
        finish(
          1,
          "Native diagnostic exited without JSON. Try npm.cmd run native:build after exiting TypeEase.",
        );
        return;
      }
      try {
        const report = JSON.parse(stdout);
        if (
          ![1, 2, 3].includes(report?.schema) ||
          typeof report.reason !== "string" ||
          report.insertionAuthorized !== false
        )
          throw new Error("Invalid diagnostic report");
        output(JSON.stringify(report, null, 2));
        finish(0);
      } catch {
        finish(1, "Native diagnostic returned an invalid JSON report.");
      }
    });
  });
}

export function diagnosticOptions(args) {
  if (args.length === 1 && args[0] === "--teams")
    return {
      nativeArgs: ["--voice-diagnostics", "--wait-for-teams"],
      timeoutMs: 60_000,
      prompt:
        "Waiting up to 45 seconds for Teams. Click the empty authorized self-chat composer and keep it focused for 10 seconds. No content will be read or inserted.",
    };
  if (args.length > 1 || (args.length === 1 && !/^(?:[3-9]|1[0-5])$/.test(args[0]))) return null;
  const delay = args[0] || "8";
  return {
    nativeArgs: ["--voice-diagnostics", "--delay-seconds", delay],
    timeoutMs: (Number(delay) + 10) * 1000,
    prompt: `Focus an empty disposable editor within ${delay} seconds and keep it focused for 7 more seconds. No content will be read or inserted.`,
  };
}

export async function main(args = process.argv.slice(2)) {
  const index = args.indexOf("--app-exe");
  const appExe = index === -1 ? undefined : args[index + 1];
  if (index !== -1 && (index !== args.length - 2 || !appExe || !isAbsolute(appExe) ||
      basename(appExe).toLowerCase() !== "typeease ai.exe" || !existsSync(appExe))) {
    console.error("Supply the full path to the installed or unpacked TypeEase AI.exe after --app-exe.");
    return 2;
  }
  const selected = appExe ? resolve(dirname(appExe), "resources/native/TypeEase.Agent.exe") : helper;
  const dll = resolve(dirname(selected), "TypeEase.Agent.dll");
  const options = diagnosticOptions(index === -1 ? args : args.slice(0, index));
  if (process.platform !== "win32" || !existsSync(selected) || !existsSync(dll)) {
    console.error("The selected Windows build is missing its native helper or DLL.");
    return 1;
  } else if (!options) {
    console.error("Usage: npm run voice:diagnose -- [3-15 | --teams] [--app-exe <full path>]");
    return 2;
  } else {
    console.error("Helper DLL SHA-256: " + createHash("sha256").update(readFileSync(dll)).digest("hex"));
    console.error(options.prompt);
    return collectDiagnostic(selected, options.nativeArgs, {
      timeoutMs: options.timeoutMs,
    });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = await main();
