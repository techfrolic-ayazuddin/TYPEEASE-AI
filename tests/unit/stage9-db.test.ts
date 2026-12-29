/**
 * Stage 9 tests: DB initialization, migrations, HistoryRepository, UsageRepository,
 * privacy gating, retention, dashboard stats, and performance.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import initSqlJs, { type Database } from "sql.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let SQL: Awaited<ReturnType<typeof initSqlJs>>;

async function makeDb(): Promise<Database> {
  if (!SQL) {
    const wasmBinary = readFileSync(join("node_modules/sql.js/dist/sql-wasm.wasm"));
    SQL = await initSqlJs({ wasmBinary: wasmBinary.buffer as ArrayBuffer });
  }
  return new SQL.Database();
}

function applySchema(db: Database): void {
  const sql = readFileSync(
    join("src/main/storage/migrations/001_init.sql"),
    "utf8",
  );
  db.run(sql);
}

// ---------------------------------------------------------------------------
// DB / migrations
// ---------------------------------------------------------------------------

describe("DB schema migration", () => {
  it("creates all three tables on a fresh database", async () => {
    const db = await makeDb();
    applySchema(db);

    const tables = db
      .exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      [0]?.values.map((r) => String(r[0])) ?? [];

    expect(tables).toContain("history_entries");
    expect(tables).toContain("usage_events");
    expect(tables).toContain("history_fts");
    db.close();
  });

  it("PRAGMA user_version starts at 0 before runMigrations sets it", async () => {
    // The SQL file itself does not set user_version; db.ts's runMigrations sets it after applying the SQL.
    const db = await makeDb();
    const v = db.exec("PRAGMA user_version")[0]?.values[0]?.[0];
    expect(v).toBe(0);
    db.close();
  });

  it("history_entries has correct columns", async () => {
    const db = await makeDb();
    applySchema(db);
    const cols = db
      .exec("PRAGMA table_info(history_entries)")
      [0]?.values.map((r) => String(r[1])) ?? [];
    for (const col of [
      "id", "created_at", "app_id", "app_name", "mode", "variation_label",
      "input_language", "output_language", "original_text", "result_text", "action",
    ]) {
      expect(cols).toContain(col);
    }
    db.close();
  });

  it("usage_events has no text columns", async () => {
    const db = await makeDb();
    applySchema(db);
    const cols = db
      .exec("PRAGMA table_info(usage_events)")
      [0]?.values.map((r) => String(r[1])) ?? [];
    expect(cols).not.toContain("original_text");
    expect(cols).not.toContain("result_text");
    expect(cols).not.toContain("text");
    db.close();
  });
});

// ---------------------------------------------------------------------------
// HistoryRepository
// ---------------------------------------------------------------------------

describe("HistoryRepository", () => {
  let db: Database;

  beforeEach(async () => {
    db = await makeDb();
    applySchema(db);
  });

  afterEach(() => db.close());

  async function getRepo() {
    // Import lazily so the module resolves after the WASM is ready.
    const { HistoryRepository } = await import("../../src/main/storage/history-repo");
    const store = {
      db,
      close: () => {},
      save: () => {},
      markDirty: () => {},
    };
    return new HistoryRepository(store as never);
  }

  it("inserts and retrieves a history entry", async () => {
    const repo = await getRepo();
    const id = repo.insert({
      created_at: Date.now(),
      app_id: "notepad.exe",
      app_name: "Notepad",
      mode: "improve",
      variation_label: null,
      input_language: "en",
      output_language: "en",
      original_text: "hello world",
      result_text: "Hello, World!",
      action: "applied",
    });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const entry = repo.getById(id);
    expect(entry).not.toBeNull();
    expect(entry?.original_text).toBe("hello world");
    expect(entry?.result_text).toBe("Hello, World!");
    expect(entry?.mode).toBe("improve");
  });

  it.each([
    ["Hindi vowel signs", "कल मीटिंग है", "मीटिंग"],
    ["Hindi prefix", "कल मीटिंग है", "मीटि"],
    ["Hindi conjunct", "कृपया प्रस्ताव भेजें", "प्रस्ताव"],
    ["Hindi nukta, typed composed", "मुझे ज़रूरत है", "\u095bरूरत"],
    ["Bengali", "আগামীকাল বৈঠক আছে", "বৈঠক"],
    ["Tamil", "நாளை கூட்டம் உள்ளது", "கூட்டம்"],
    ["Hinglish", "kal meeting hai", "meet"],
    ["Latin accent", "Un résumé précis", "résumé"],
  ])("finds %s with full-text search (B10)", async (_name, text, query) => {
    const repo = await getRepo();
    const entry = { created_at: Date.now(), app_id: "notepad.exe", app_name: "Notepad", mode: "improve", variation_label: null,
      input_language: "hi", output_language: "hi", action: "applied" as const };
    repo.insert({ ...entry, original_text: text, result_text: "first" });
    repo.insert({ ...entry, original_text: "unrelated words only", result_text: "second" });
    expect(repo.list({ query, limit: 10, offset: 0 }).entries.map((e) => e.original_text)).toEqual([text]);
  });

  it("keeps search syntax harmless when marks are allowed", async () => {
    const repo = await getRepo();
    for (const query of ['"', "* OR *", "मीटिंग\" OR \"x", "NEAR/2", "-", "original_text:x", "\u0901\u093f"])
      expect(() => repo.list({ query, limit: 10, offset: 0 })).not.toThrow();
  });

  it("lists entries in descending created_at order", async () => {
    const repo = await getRepo();
    const base = Date.now() - 10_000;
    for (let i = 0; i < 5; i++) {
      repo.insert({
        created_at: base + i * 1000,
        app_id: "notepad.exe", app_name: "Notepad", mode: "improve",
        variation_label: null, input_language: "en", output_language: "en",
        original_text: `text ${i}`, result_text: `improved ${i}`, action: "applied",
      });
    }
    const result = repo.list({ limit: 10, offset: 0 });
    expect(result.entries).toHaveLength(5);
    expect(result.entries[0].original_text).toBe("text 4");
    expect(result.total).toBe(5);
  });

  it("paginates correctly", async () => {
    const repo = await getRepo();
    for (let i = 0; i < 15; i++) {
      repo.insert({
        created_at: Date.now() - i * 1000,
        app_id: "a.exe", app_name: "A", mode: "improve", variation_label: null,
        input_language: "en", output_language: "en",
        original_text: `t${i}`, result_text: `r${i}`, action: "applied",
      });
    }
    const page1 = repo.list({ limit: 10, offset: 0 });
    const page2 = repo.list({ limit: 10, offset: 10 });
    expect(page1.entries).toHaveLength(10);
    expect(page1.hasMore).toBe(true);
    expect(page2.entries).toHaveLength(5);
    expect(page2.hasMore).toBe(false);
  });

  it("deletes an entry by id", async () => {
    const repo = await getRepo();
    const id = repo.insert({
      created_at: Date.now(), app_id: "a.exe", app_name: "A", mode: "improve",
      variation_label: null, input_language: "en", output_language: "en",
      original_text: "del me", result_text: "del result", action: "applied",
    });
    expect(repo.count()).toBe(1);
    repo.deleteById(id);
    expect(repo.count()).toBe(0);
    expect(repo.getById(id)).toBeNull();
  });

  it("clearAll removes all entries", async () => {
    const repo = await getRepo();
    for (let i = 0; i < 5; i++) {
      repo.insert({
        created_at: Date.now(), app_id: "a.exe", app_name: "A", mode: "improve",
        variation_label: null, input_language: "en", output_language: "en",
        original_text: `t${i}`, result_text: `r${i}`, action: "applied",
      });
    }
    repo.clearAll();
    expect(repo.count()).toBe(0);
  });

  it("combines full-text search with mode, app, language, date and pagination", async () => {
    const repo = await getRepo();
    const now = Date.now();
    const entry = { created_at: now, app_id: "sample.exe", app_name: "Sample", mode: "rewrite",
      variation_label: null, input_language: "en", output_language: "en",
      original_text: "needle", result_text: "needle", action: "copied" as const };
    const first = repo.insert(entry);
    const second = repo.insert({ ...entry, created_at: now - 1 });
    for (const change of [{ mode: "improve" }, { app_id: "other.exe" }, { input_language: "fr" },
      { created_at: now - 3 * 86_400_000 }, { original_text: "other", result_text: "other" }])
      repo.insert({ ...entry, ...change });
    const filters = { query: "needle", filterMode: "rewrite", filterAppId: "sample.exe", filterLanguage: "en", filterDays: 1, limit: 1 };
    expect(repo.list({ ...filters, offset: 0 })).toMatchObject({ total: 2, hasMore: true, entries: [{ id: first }] });
    expect(repo.list({ ...filters, offset: 1 })).toMatchObject({ total: 2, hasMore: false, entries: [{ id: second }] });
  });

  it("filters by mode", async () => {
    const repo = await getRepo();
    repo.insert({
      created_at: Date.now(), app_id: "a.exe", app_name: "A", mode: "grammar",
      variation_label: null, input_language: "en", output_language: "en",
      original_text: "fix", result_text: "fixed", action: "applied",
    });
    repo.insert({
      created_at: Date.now(), app_id: "a.exe", app_name: "A", mode: "improve",
      variation_label: null, input_language: "en", output_language: "en",
      original_text: "imp", result_text: "improved", action: "applied",
    });
    const result = repo.list({ filterMode: "grammar", limit: 50, offset: 0 });
    expect(result.total).toBe(1);
    expect(result.entries[0].mode).toBe("grammar");
  });

  it("gates writes without clearing saved edits or storing unrelated fields", async () => {
    const repo = await getRepo();
    const action = {
      action: "copied" as const, original: "first", result: "edited", mode: "grammar",
      variationLabel: null, inputLanguage: "en", outputLanguage: "same",
      appId: "test", appName: "Test", wordCount: 1, secret: "UnrelatedCanary",
    };
    repo.recordEdit(action, true);
    repo.recordEdit({ ...action, original: "DisabledCanary" }, false);
    repo.recordEdit({ ...action, storeText: false, original: "ExcludedCanary" }, true);
    expect(repo.count()).toBe(1);
    repo.recordEdit({ ...action, original: "second" }, true);
    expect(db.exec("SELECT original_text FROM history_entries ORDER BY rowid")[0]?.values).toEqual([["first"], ["second"]]);
    expect(JSON.stringify(db.exec("SELECT * FROM history_fts"))).not.toContain("Canary");
    expect(JSON.stringify(db.exec("SELECT * FROM history_entries"))).not.toContain("Canary");
  });

  it.each([7, 30, 90] as const)("expires only entries strictly older than %i days", async (days) => {
    const repo = await getRepo();
    const clock = vi.spyOn(Date, "now").mockReturnValue(2_000_000_000_000);
    try {
      for (const delta of [-1, 0, 1]) {
        repo.insert({
          created_at: Date.now() - days * 86_400_000 + delta, app_id: "test", app_name: "Test",
          mode: "grammar", variation_label: null, input_language: "en", output_language: "same",
          original_text: String(delta), result_text: "edited", action: "copied",
        });
      }
      repo.applyRetention((days + "d") as "7d" | "30d" | "90d");
      expect(db.exec("SELECT original_text FROM history_entries ORDER BY rowid")[0]?.values).toEqual([["0"], ["1"]]);
      expect(db.exec("SELECT count(*) FROM history_fts")[0]?.values).toEqual([[2]]);
    } finally {
      clock.mockRestore();
    }
  });

  it("applyRetention deletes old entries", async () => {
    const repo = await getRepo();
    const old = Date.now() - 10 * 86_400_000; // 10 days ago
    repo.insert({
      created_at: old, app_id: "a.exe", app_name: "A", mode: "improve",
      variation_label: null, input_language: "en", output_language: "en",
      original_text: "old", result_text: "old result", action: "applied",
    });
    repo.insert({
      created_at: Date.now(), app_id: "a.exe", app_name: "A", mode: "improve",
      variation_label: null, input_language: "en", output_language: "en",
      original_text: "new", result_text: "new result", action: "applied",
    });
    repo.applyRetention("7d");
    expect(repo.count()).toBe(1);
    expect(repo.list({ limit: 10, offset: 0 }).entries[0].original_text).toBe("new");
  });

  it("applyRetention('forever') keeps all entries", async () => {
    const repo = await getRepo();
    const old = Date.now() - 365 * 86_400_000;
    repo.insert({
      created_at: old, app_id: "a.exe", app_name: "A", mode: "improve",
      variation_label: null, input_language: "en", output_language: "en",
      original_text: "very old", result_text: "result", action: "applied",
    });
    repo.applyRetention("forever");
    expect(repo.count()).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// UsageRepository (privacy: no text ever)
// ---------------------------------------------------------------------------

describe("UsageRepository", () => {
  let db: Database;

  beforeEach(async () => {
    db = await makeDb();
    applySchema(db);
  });

  afterEach(() => db.close());

  async function getRepo() {
    const { UsageRepository } = await import("../../src/main/storage/usage-repo");
    const store = { db, close: () => {}, save: () => {}, markDirty: () => {} };
    return new UsageRepository(store as never);
  }

  it("records a usage event and usage_events never contains text", async () => {
    const repo = await getRepo();
    repo.record({
      created_at: Date.now(),
      app_id: "notepad.exe",
      mode: "improve",
      input_language: "en",
      action: "applied",
      word_count: 10,
    });
    // Verify the row was inserted
    const rows = db.exec("SELECT * FROM usage_events");
    expect(rows[0]?.values).toHaveLength(1);
    // Verify no text column in schema
    const cols = db.exec("PRAGMA table_info(usage_events)")[0]?.values.map((r) => String(r[1])) ?? [];
    expect(cols).not.toContain("original_text");
    expect(cols).not.toContain("result_text");
  });

  it("getStats returns zeroes on empty DB", async () => {
    const repo = await getRepo();
    const stats = repo.getStats();
    expect(stats.totalImprovements).toBe(0);
    expect(stats.thisWeek).toBe(0);
    expect(stats.wordsImproved).toBe(0);
    expect(stats.topLanguage).toBeNull();
    expect(stats.languageBreakdown).toEqual([]);
  });

  it("getStats counts only applied events for totalImprovements", async () => {
    const repo = await getRepo();
    repo.record({ created_at: Date.now(), app_id: "a.exe", mode: "improve", input_language: "en", action: "applied", word_count: 5 });
    repo.record({ created_at: Date.now(), app_id: "a.exe", mode: "improve", input_language: "en", action: "copied", word_count: 3 });
    repo.record({ created_at: Date.now(), app_id: "a.exe", mode: "improve", input_language: "en", action: "shown" });
    const stats = repo.getStats();
    expect(stats.totalImprovements).toBe(1);
  });

  it("keeps snapshots isolated and expires stats on writes, Monday and retention", async () => {
    const repo = await getRepo();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 27, 23, 59));
      expect(repo.getStats().thisWeek).toBe(0);
      repo.record({ created_at: Date.now(), app_id: "a.exe", mode: "improve", input_language: "hi", action: "applied" });
      const stats = repo.getStats();
      expect(stats.thisWeek).toBe(1);
      stats.languageBreakdown.length = 0;
      expect(repo.getStats().languageBreakdown).toHaveLength(1);
      vi.setSystemTime(new Date(2026, 11, 28, 0, 1));
      expect(repo.getStats()).toMatchObject({ totalImprovements: 1, thisWeek: 0 });
      repo.pruneOlder(0);
      expect(repo.getStats().totalImprovements).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("getStats computes top language", async () => {
    const repo = await getRepo();
    for (let i = 0; i < 3; i++) {
      repo.record({ created_at: Date.now(), app_id: "a.exe", mode: "improve", input_language: "hi", action: "applied", word_count: 2 });
    }
    repo.record({ created_at: Date.now(), app_id: "a.exe", mode: "improve", input_language: "en", action: "applied", word_count: 2 });
    const stats = repo.getStats();
    expect(stats.topLanguage).toBe("hi");
  });

  it("getRecentActivity with history disabled returns no text previews", async () => {
    const repo = await getRepo();
    repo.record({ created_at: Date.now(), app_id: "notepad.exe", mode: "improve", input_language: "en", action: "applied", word_count: 5 });
    const result = repo.getRecentActivity(false);
    expect(result.historyEnabled).toBe(false);
    expect(result.items.every((i) => !("original_preview" in i) || i.original_preview === undefined)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Privacy gating: history OFF → history_entries empty, usage_events accumulates
// ---------------------------------------------------------------------------

describe("Privacy: history toggle", () => {
  it("history OFF: no entries in history_entries, usage_events still records", async () => {
    const db = await makeDb();
    applySchema(db);
    const { HistoryRepository } = await import("../../src/main/storage/history-repo");
    const { UsageRepository } = await import("../../src/main/storage/usage-repo");
    const store = { db, close: () => {}, save: () => {}, markDirty: () => {} };
    const historyRepo = new HistoryRepository(store as never);
    const usageRepo = new UsageRepository(store as never);

    // Simulate: keepHistory = false → main process does NOT call historyRepo.insert
    // but it still calls usageRepo.record
    usageRepo.record({
      created_at: Date.now(), app_id: "a.exe", mode: "improve",
      input_language: "en", action: "applied", word_count: 10,
    });

    expect(historyRepo.count()).toBe(0);
    expect(db.exec("SELECT count(*) FROM usage_events")[0]?.values[0]?.[0]).toBe(1);
    db.close();
  });
});

// ---------------------------------------------------------------------------
// Performance: 10,000 entries, FTS4 search < 500 ms
// ---------------------------------------------------------------------------

describe("Performance", () => {
  it("FTS4 search over 10,000 entries completes in under 500ms", async () => {
    const db = await makeDb();
    applySchema(db);
    const { HistoryRepository } = await import("../../src/main/storage/history-repo");
    const store = { db, close: () => {}, save: () => {}, markDirty: () => {} };
    const repo = new HistoryRepository(store as never);

    const seedStart = performance.now();
    // Seed 10,000 entries in a transaction for speed
    const words = ["improve", "grammar", "translate", "formal", "casual", "concise", "natural"];
    db.run("BEGIN");
    for (let i = 0; i < 10_000; i++) {
      const mode = words[i % words.length];
      repo.insert({
        created_at: Date.now() - i * 1000,
        app_id: "notepad.exe", app_name: "Notepad",
        mode,
        variation_label: null,
        input_language: i % 3 === 0 ? "hi" : "en",
        output_language: "en",
        original_text: `The quick brown fox number ${i} jumps over the lazy dog`,
        result_text: `The swift russet fox number ${i} leaps over the indolent hound`,
        action: i % 2 === 0 ? "applied" : "copied",
      });
    }
    db.run("COMMIT");

    expect(repo.count()).toBe(10_000);

    const seedMs = performance.now() - seedStart;
    const start = performance.now();
    const result = repo.list({ query: "quick brown", limit: 50, offset: 0 });
    const elapsed = performance.now() - start;
    process.stdout.write(`10,000 rows: seed ${seedMs.toFixed(1)} ms, repo.list ${elapsed.toFixed(1)} ms\n`);

    expect(result.entries.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(500);
    db.close();
  }, 30_000);
});
