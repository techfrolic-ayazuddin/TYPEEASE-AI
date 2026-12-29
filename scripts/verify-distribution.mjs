/** Inspect the actual local package and write reproducible artifact checksums. */
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const asar = require("@electron/asar");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const release = join(root, "release");
const output = process.argv[2] ? resolve(root, process.argv[2]) : release;
const resources = join(output, "win-unpacked/resources");
const archive = join(resources, "app.asar");
const entries = asar.listPackage(archive).map((name) => name.replaceAll("\\", "/").replace(/^\//, ""));
const hash = (data) => createHash("sha256").update(data).digest("hex");
function equalFile(source, target) {
  assert.equal(hash(readFileSync(source)), hash(readFileSync(target)), target);
}
function files(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(folder, entry.name)) : [join(folder, entry.name)],
  );
}
const required = [
  "out/main/index.js",
  "out/main/migrations/001_init.sql",
  "LICENSE",
  "node_modules/sql.js/dist/sql-wasm.js",
  ...["main", "popup", "selectionButton", "voice"].map((name) => `out/preload/${name}.js`),
  ...["main", "popup", "selection-button", "voice"].map((name) => `out/renderer/${name}/index.html`),
];
for (const name of required) assert(entries.includes(name), `Missing ${name}`);
for (const name of entries.filter((item) => item.startsWith("out/")))
  assert(/^out\/(main|renderer|preload)(\/|$)/.test(name), "Non-production output");
const forbidden =
  /(^|\/)(\.env(?:\..*)?|\.git|docs|tests|test-profile|profiles|secrets\.json|settings\.json|window-state\.json|.*\.(?:db|sqlite|pfx|p12|pem|key|log))($|\/)/i;
for (const name of entries) assert(!forbidden.test(name), `Unexpected packaged file: ${name}`);
for (const name of ["typescript", "vitest", "electron-builder", "electron-vite", "eslint"])
  assert(!entries.includes(`node_modules/${name}/package.json`), `Development dependency: ${name}`);
for (const file of ["main", "renderer", "preload"].flatMap((dir) => files(join(root, "out", dir)))) {
  const name = relative(root, file).replaceAll("\\", "/");
  if (name.endsWith(".map")) continue;
  assert.equal(
    hash(asar.extractFile(archive, name.replaceAll("/", sep))),
    hash(readFileSync(file)),
    `Stale bundle: ${name}`,
  );
}
for (const file of files(join(root, "resources")).filter((file) => file.endsWith(".png"))) {
  const name = relative(root, file);
  equalFile(file, join(resources, "app.asar.unpacked", name));
}
equalFile(join(root, "node_modules/sql.js/dist/sql-wasm.wasm"), join(resources, "sql-wasm.wasm"));
equalFile(join(root, "build/update-policy.json"), join(resources, "update-policy.json"));
assert.equal(JSON.parse(readFileSync(join(resources, "update-policy.json"))).enabled, false);
const nativeFiles = files(join(root, "release/native-win-x64")).filter((file) => !file.endsWith(".pdb"));
for (const file of nativeFiles)
  equalFile(file, join(resources, "native", relative(join(release, "native-win-x64"), file)));
for (const file of files(join(release, "licenses")))
  equalFile(file, join(resources, "licenses", relative(join(release, "licenses"), file)));
for (const name of [
  "TypeEase.Agent.exe",
  "TypeEase.Agent.dll",
  "coreclr.dll",
  "hostfxr.dll",
  "hostpolicy.dll",
  "System.Private.CoreLib.dll",
  "FlaUI.Core.dll",
  "FlaUI.UIA3.dll",
])
  assert(statSync(join(resources, "native", name)).size > 0, name);
const runtime = JSON.parse(readFileSync(join(resources, "native/TypeEase.Agent.runtimeconfig.json")));
assert(runtime.runtimeOptions.includedFrameworks?.length > 0, "Helper must include its runtime");
function amd64(file) {
  const bytes = readFileSync(file);
  assert.equal(bytes.readUInt16LE(0), 0x5a4d);
  const offset = bytes.readUInt32LE(0x3c);
  assert.equal(bytes.readUInt32LE(offset), 0x4550);
  assert.equal(bytes.readUInt16LE(offset + 4), 0x8664, file);
}
amd64(join(output, "win-unpacked/TypeEase AI.exe"));
amd64(join(resources, "native/TypeEase.Agent.exe"));
// Look for credential forms in bundled application text without printing a possible secret.
for (const name of entries.filter(
  (name) => /^(out|resources)\//.test(name) && /\.(js|json|html|css|sql)$/.test(name),
)) {
  const content = asar.extractFile(archive, name.replaceAll("/", sep)).toString("utf8");
  assert(
    !/(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{32,}|gh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----)/.test(
      content,
    ),
    `Credential-like content in ${name}`,
  );
}
for (const file of files(resources))
  assert(!forbidden.test(relative(resources, file).replaceAll("\\", "/")), "Unexpected resource file");
const manifest = JSON.parse(asar.extractFile(archive, "package.json").toString());
const version = JSON.parse(readFileSync(join(root, "package.json"))).version;
assert.equal(manifest.version, version);
const installer = `TypeEase-AI-Setup-${version}.exe`;
const data = readFileSync(join(output, installer));
const report = {
  version,
  installer,
  bytes: data.length,
  sha256: hash(data),
  archiveEntries: entries.length,
  nativeFiles: nativeFiles.length,
  required,
  productionResources: "passed",
  credentialPatternScan: "passed",
  signing: "unsigned local test build",
};
writeFileSync(join(output, `SHA256SUMS-v${version}.txt`), `${report.sha256}  ${installer}\n`);
writeFileSync(join(output, "distribution-verification.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
