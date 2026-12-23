// Run on an isolated Windows desktop after building the three fixtures in PERFORMANCE-BASELINE.md.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const electron = require("electron");
const smoke = process.argv.includes("--smoke");
const seconds = smoke ? 15 : 28800;
const label = "soak" + Date.now();
const env = {
  ...process.env,
  PERF_LABEL: label,
  PERF_SECONDS: String(seconds),
  PERF_START: String(Date.now()),
};
for (const k of ["ELECTRON_RUN_AS_NODE", "PERF_BASE", "PERF_REUSE", "PERF_DEV"]) delete env[k];
function run(id, exe, args, timeout) {
  const file = "out/" + label + "-" + id + ".log";
  const fd = fs.openSync(file, "wx");
  const child = spawn(exe, args, { env, timeout, windowsHide: true, stdio: ["ignore", fd, fd] });
  fs.closeSync(fd);
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => {
      if (code !== 0) reject(Error(file + " failed, exit " + code));
      else resolve(fs.readFileSync(file, "utf8"));
    });
  });
}
async function exercise() {
  if (smoke) return;
  for (let hour = 0; hour < 8; hour++) {
    await wait(Math.max(0, Number(env.PERF_START) + hour * 3600000 + 30000 - Date.now()));
    assert.match(
      await run("audio" + hour, electron, ["out/perf-audio.cjs", "--stress"], 1200000),
      /\["completed"\]/,
    );
    assert.match(await run("windows" + hour, electron, ["out/main/windows.cjs"], 130000), /completed/);
    await run(
      "recovery" + hour,
      process.execPath,
      ["node_modules/vitest/vitest.mjs", "run", "dictation-recovery"],
      180000,
    );
  }
}
async function desktop() {
  await run("desktop", electron, ["tests/performance/desktop.cjs"], (seconds + 80) * 1000);
  const rows = fs
    .readFileSync("out/" + label + ".jsonl", "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse);
  const idle = rows.filter((r) => r.phase === "idle");
  assert(!rows.some((r) => r.phase === "timeout"));
  assert(rows.some((r) => r.phase === "helperExit" && r.code === 0));
  assert.equal(rows.at(-1).phase, "exit");
  assert(idle.at(-1).ms - rows.find((r) => r.phase === "tray").ms >= seconds * 1000);
  assert(idle.every((r) => r.windows === 2 && r.counters.length === r.metrics.length + 1));
  console.log(label, idle.length, "idle samples. Review trends before acceptance.");
}
Promise.all([desktop(), exercise()]).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
