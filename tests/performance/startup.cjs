const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { basename } = require("node:path");
delete process.env.ELECTRON_RUN_AS_NODE;
const pairs = process.argv.includes("--pairs");
for (let j = 0; j < (pairs ? 10 : 5); j++) {
  const baseline = pairs ? j % 4 === 0 || j % 4 === 3 : !!process.env.PERF_BASE;
  let reuse = "";
  for (let k = 0; k < 2; k++) {
    const i = (pairs ? Math.floor(j / 2) : j) * 2 + k;
    const label = (process.env.PERF_PREFIX || "") + (pairs ? "match" : "") + (baseline ? "pre" : "post") + i;
    execFileSync(require("electron"), ["tests/performance/desktop.cjs"], {
      env: {
        ...process.env,
        PERF_BASE: baseline ? "1" : "",
        PERF_LABEL: label,
        PERF_SECONDS: "2",
        PERF_START: String(Date.now()),
        PERF_REUSE: i % 2 ? reuse : "",
      },
      timeout: 60000,
    });
    const rows = readFileSync("out/" + label + ".jsonl", "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    reuse = basename(rows.findLast((r) => r.phase === "entry").profile);
    console.log(
      label,
      rows.slice(-10).map((r) => [r.phase, r.ms]),
    );
  }
}
