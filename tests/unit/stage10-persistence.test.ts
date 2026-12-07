import { afterEach, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { closeDb, initDb } from "../../src/main/storage/db";
import { HistoryRepository } from "../../src/main/storage/history-repo";
import { UsageRepository } from "../../src/main/storage/usage-repo";

vi.mock("../../src/main/utils/logging", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));
let profile: string;
afterEach(() => {
  closeDb();
  if (profile) rmSync(profile, { recursive: true, force: true });
});
it("flushes inserts, deletion and clear before close and retries a failed save", async () => {
  profile = mkdtempSync(join(tmpdir(), "typeease-stage10-"));
  let store = await initDb(profile);
  let history = new HistoryRepository(store);
  const entry = { created_at: 1, app_id: "sample.exe", app_name: "Sample", mode: "grammar",
    variation_label: null, input_language: "en", output_language: "en", original_text: "sample",
    result_text: "Sample", action: "copied" as const };
  const id = history.insert(entry);
  history.insert(entry);
  new UsageRepository(store).record({ ...entry, word_count: 1 });
  const blocked = join(profile, "typeease.db.tmp");
  mkdirSync(blocked);
  expect(() => store.close()).toThrow();
  rmSync(blocked, { recursive: true });
  store.close();
  store.close();
  store = await initDb(profile);
  history = new HistoryRepository(store);
  expect(history.count()).toBe(2);
  expect(store.db.exec("SELECT count(*) FROM usage_events")[0].values[0][0]).toBe(1);
  expect(history.deleteById(id)).toBe(true);
  store.close();
  store = await initDb(profile);
  history = new HistoryRepository(store);
  expect(history.count()).toBe(1);
  history.clearAll();
  store.close();
  expect(new HistoryRepository(await initDb(profile)).count()).toBe(0);
});

it.runIf(process.env.TYPEEASE_TEST_BUILD === "1")("initializes from emitted production migration assets", async () => {
  profile = mkdtempSync(join(tmpdir(), "typeease-build-"));
  // Bundling the Emscripten wrapper breaks module.exports inside the compiled Electron main process.
  expect(readFileSync(resolve("out/main/index.js"), "utf8")).toContain('require("sql.js")');
  const migrations = resolve("out/main/migrations");
  expect(readFileSync(join(migrations, "001_init.sql"))).toEqual(readFileSync(resolve("src/main/storage/migrations/001_init.sql")));
  const store = await initDb(profile, migrations);
  expect(store.db.exec("PRAGMA user_version")[0].values[0][0]).toBe(1);
});
