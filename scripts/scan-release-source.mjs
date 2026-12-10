import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
const result = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
  encoding: "utf8",
});
if (result.status !== 0) throw new Error("Cannot enumerate public candidate files");
const candidates = [...new Set(result.stdout.split("\0").filter(Boolean))];
const patterns = [
  ["private-key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["provider-key", /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{32,}/],
  ["github-token", /\bgh[pousr]_[A-Za-z0-9]{30,}/],
];
const findings = [];
let scanned = 0;
for (const file of candidates) {
  if (!/\.(?:[cm]?js|tsx?|json|ya?ml|md|cs|csproj|props|nsh|html|css|sql|ps1)$/.test(file)) continue;
  const content = readFileSync(file, "utf8");
  scanned++;
  for (const [kind, expression] of patterns) if (expression.test(content)) findings.push({ file, kind });
}
// Deliberately report locations/categories only; never print matching content.
console.log(
  JSON.stringify(
    {
      scanned,
      findings,
      scope: "git candidate source/config/docs, excludes ignored owner data and generated output",
      limitation: "pattern scan, not proof of absence",
    },
    null,
    2,
  ),
);
process.exitCode = findings.length ? 1 : 0;
