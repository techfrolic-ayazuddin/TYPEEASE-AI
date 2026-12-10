/** Resolve Electron through its official lazy installer before electron-vite reads path.txt. */
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function developmentEnvironment(env) {
  const childEnv = { ...env };
  // This variable is set by some Node-based hosts. Electron must start in application mode.
  delete childEnv.ELECTRON_RUN_AS_NODE;
  return childEnv;
}

export function prepareElectron({ load = require, exists = existsSync, read = readFileSync, probe = spawnSync, env = process.env } = {}) {
  if (env.ELECTRON_EXEC_PATH || env.ELECTRON_OVERRIDE_DIST_PATH) {
    throw new Error("Unset ELECTRON_EXEC_PATH and ELECTRON_OVERRIDE_DIST_PATH to use the project's pinned Electron runtime.");
  }
  // Unlike require.resolve(), this invokes Electron's supported install.js if its binary is absent.
  const executable = load("electron");
  const expected = load("electron/package.json").version;
  if (typeof executable !== "string" || !exists(executable)) {
    throw new Error("Electron binary is missing. Run npx install-electron --no, then retry npm run dev.");
  }
  const installed = read(join(dirname(executable), "version"), "utf8").trim().replace(/^v/, "");
  if (installed !== expected) throw new Error(`Electron binary version ${installed} differs from pinned ${expected}. Run npx install-electron --no.`);
  const result = probe(executable, ["-p", "process.versions.electron"], {
    env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", timeout: 15000, windowsHide: true,
  });
  if (result.error || result.status !== 0 || result.stdout?.trim() !== expected) {
    throw new Error(`Electron ${expected} failed its runtime check. Run npx install-electron --no and retry; check the installer's error if downloading fails.`);
  }
  return { executable, version: expected, env: developmentEnvironment(env) };
}

function main() {
  try {
    const runtime = prepareElectron();
    console.log(`[dev] Electron ${runtime.version} runtime verified.`);
    const cli = join(dirname(require.resolve("electron-vite/package.json")), "bin", "electron-vite.js");
    const child = spawn(process.execPath, [cli, "dev", ...process.argv.slice(2)], {
      cwd: root, env: runtime.env, stdio: "inherit", windowsHide: true,
    });
    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
    child.once("error", () => { console.error("[dev] Could not start electron-vite."); process.exitCode = 1; });
    child.once("exit", code => { process.exitCode = code ?? 1; });
  } catch (error) {
    console.error(`[dev] ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
