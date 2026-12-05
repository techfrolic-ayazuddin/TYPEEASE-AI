/**
 * TypeEase AI - Pure helpers for locating and restarting the native helper (no Electron imports; unit tested).
 */
import { join } from "node:path";

export const HELPER_EXE = "TypeEase.Agent.exe";

/** Restart delay for the n-th consecutive failure: 0.5s, 1s, 2s, 4s ... capped at 30s. */
export function restartDelayMs(consecutiveFailures: number): number {
  return Math.min(500 * 2 ** Math.max(0, consecutiveFailures - 1), 30_000);
}

/** Candidate executable locations, most specific first. */
export function helperExecutableCandidates(opts: {
  isPackaged: boolean;
  appPath: string;
  resourcesPath: string;
  override?: string;
}): string[] {
  const candidates: string[] = [];
  if (!opts.isPackaged && opts.override) candidates.push(opts.override);
  if (opts.isPackaged) {
    // electron-builder: resources/** is unpacked from the asar archive (see electron-builder.yml).
    candidates.push(join(opts.resourcesPath, "app.asar.unpacked", "resources", "native", HELPER_EXE));
  } else {
    // `npm run native:build` publishes here; `dotnet build` output is the fallback.
    candidates.push(join(opts.appPath, "resources", "native", HELPER_EXE));
    for (const config of ["Debug", "Release"]) {
      candidates.push(
        join(
          opts.appPath,
          "native",
          "TypeEase.Agent",
          "src",
          "TypeEase.Agent",
          "bin",
          config,
          "net10.0-windows",
          "win-x64",
          HELPER_EXE,
        ),
      );
    }
  }
  return candidates;
}
