import init from "sql.js";
import { readFileSync, writeFileSync, mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { HistoryRepository } from "../../src/main/storage/history-repo";
import { UsageRepository } from "../../src/main/storage/usage-repo";
import type { TypeEaseDb } from "../../src/main/storage/db";
import assert from "node:assert/strict";
async function benchmark() {
  const SQL = await init();
  for (const size of [100, 1000, 10000, 50000, 100000]) {
    const db = new SQL.Database();
    const store = { db, markDirty() {} } as unknown as TypeEaseDb;
    const history = new HistoryRepository(store);
    const usage = new UsageRepository(store);
    db.run(readFileSync("src/main/storage/migrations/001_init.sql", "utf8"));
    db.run(
      "WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM nums WHERE n < ?) INSERT INTO history_entries(id,created_at,app_id,mode,input_language,original_text,result_text) SELECT 'h'||n,? - n%10*86400000,'app'||(n%5),'improve','en','Blue seven '||n,'Report '||n FROM nums",
      [size, Date.now()],
    );
    db.run(
      "INSERT INTO usage_events(created_at,app_id,action,input_language,word_count) SELECT created_at,app_id,action,input_language,2 FROM history_entries",
    );
    db.run("UPDATE history_entries SET result_text = 'रिपोर्ट bhejo ' || result_text");
    const result: Record<string, number> = { size, rss: process.memoryUsage().rss };
    const measure = function (name: string, fn: () => unknown, count = 1) {
      const times = [];
      for (let i = 0; i < count; i++) {
        const start = performance.now();
        fn();
        times.push(performance.now() - start);
      }
      result[name] = +times.sort((a, b) => a - b)[Math.floor(count / 2)].toFixed(2);
    };
    const opts = { limit: 50, offset: 0 };
    measure("load", () => assert.equal(history.list(opts).entries.length, 50));
    measure("search", () => assert.equal(history.list({ ...opts, query: "Blue" }).total, size), 5);
    for (const query of ["रिपोर्ट", "bhejo"]) {
      measure(query, () => assert.equal(history.list({ ...opts, query }).total, size), 5);
    }
    measure("filter", () => assert.equal(history.list({ ...opts, filterAppId: "app1" }).total, size / 5), 5);
    measure("page", () => history.list({ ...opts, offset: size - 50 }), 5);
    measure("stats", () => assert.equal(usage.getStats().wordsImproved, size * 2), 5);
    const dir = mkdtempSync(join(tmpdir(), "typeease-sql-"));
    const file = join(dir, "fixture.sqlite");
    measure("save", () => writeFileSync(file, db.export()));
    unlinkSync(file);
    rmdirSync(dir);
    measure("remove", () => assert(history.deleteById("h1")));
    measure("prune", () => history.applyRetention("7d"));
    assert(history.count() < size - 1);
    console.log(JSON.stringify(result));
    db.close();
  }
}
void benchmark();
