import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
if (process.platform !== "win32" || process.arch !== "x64")
  throw new Error("Build the Windows x64 helper on Windows x64.");
// Separate from resources/native: never replace a running development helper.
// Multi-file keeps COM/UIA dependencies beside the executable; no trimming or runtime extraction.
const result = spawnSync(
  "dotnet",
  [
    "publish",
    "TypeEase.Agent.csproj",
    "-c",
    "Release",
    "-r",
    "win-x64",
    "--self-contained",
    "true",
    "-p:PublishSingleFile=false",
    "-p:PublishTrimmed=false",
    "-p:DebugType=None",
    "-p:DebugSymbols=false",
    "-p:PublishDir=../../../../release/native-win-x64/",
    "--nologo",
  ],
  {
    cwd: resolve(root, "native/TypeEase.Agent/src/TypeEase.Agent"),
    stdio: "inherit",
    shell: false,
  },
);
process.exit(result.status ?? 1);
