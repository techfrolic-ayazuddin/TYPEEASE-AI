/**
 * TypeEase AI - Rebuild the native helper before `npm run dev` when its sources changed.
 * Publishes native/TypeEase.Agent to resources/native (the path the supervisor uses in development).
 * Never blocks development: if .NET is missing or the build fails, the app starts and reports the
 * helper as "Not installed" in the UI.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const project = join(root, "native", "TypeEase.Agent", "src", "TypeEase.Agent");
const output = join(root, "resources", "native");
const exe = join(output, "TypeEase.Agent.exe");

function newestSourceTime(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "bin" || entry.name === "obj") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) newest = Math.max(newest, newestSourceTime(full));
    else if (/\.(cs|csproj|txt|json|manifest)$/i.test(entry.name)) newest = Math.max(newest, statSync(full).mtimeMs);
  }
  return newest;
}

if (process.platform !== "win32") {
  console.log("[native] Skipping helper build (Windows only).");
  process.exit(0);
}

const force = process.argv.includes("--force");
if (!force && existsSync(exe) && statSync(exe).mtimeMs >= newestSourceTime(project)) {
  console.log("[native] TypeEase.Agent.exe is up to date.");
  process.exit(0);
}

console.log("[native] Building TypeEase.Agent.exe ...");
const result = spawnSync(
  "dotnet",
  // PublishDir is relative to the project on purpose: MSBuild publish transforms break on paths that
  // contain an apostrophe (such as Project's), relative paths avoid that.
  ["publish", "TypeEase.Agent.csproj", "-c", "Release", "-p:PublishDir=../../../../resources/native/", "--nologo", "-v", "q"],
  { stdio: "inherit", shell: false, cwd: project },
);
if (result.status !== 0) {
  console.warn("[native] Helper build failed or .NET 10 SDK not found. The app will start without the helper.");
  process.exit(force ? 1 : 0);
}
console.log(`[native] Published to ${output}`);
process.exit(0);
