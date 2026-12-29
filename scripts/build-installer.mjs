import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const policy = JSON.parse(readFileSync(resolve(root, "build/update-policy.json"), "utf8"));
if (policy.enabled !== false) throw new Error("Local test builds require production updates disabled.");
if (
  ["CSC_LINK", "WIN_CSC_LINK", "CSC_KEY_PASSWORD", "WIN_CSC_KEY_PASSWORD"].some((key) => process.env[key])
) {
  throw new Error("Use a separately reviewed signing workflow for signing credentials.");
}
const result = spawnSync(
  process.execPath,
  [
    resolve(root, "node_modules/electron-builder/cli.js"),
    "--win",
    "--x64",
    "--publish",
    "never",
    ...(process.argv.includes("--isolated") ? ["--config.directories.output=out/owner-installer"] : []),
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" },
    shell: false,
  },
);
process.exit(result.status ?? 1);
