/**
 * TypeEase AI - HistoryRepository (Stage 9).
 *
 * Stores and retrieves writing history when the user has history enabled.
 * Uses FTS4 (via sql.js) for full-text search over original and improved text.
 * All queries use parameterized statements. No text is ever written to logs.
 */
import type { PopupEnvironment } from "../popup/popup-controller";
import { randomUUID } from "node:crypto";
import type { Database } from "sql.js";
import type {
  HistoryEntry,
  HistoryListParams,
  HistoryListResult,
  RetentionPeriod,
} from "../../shared/types/history";
import type { TypeEaseDb } from "./db";

export class HistoryRepository {
  constructor(private readonly store: TypeEaseDb) {}

  private get db(): Database {
    return this.store.db;
  }

  /** Store only the allowed fields of a successful eligible edit. */
  recordEdit(params: Parameters<NonNullable<PopupEnvironment["recordAction"]>>[0], enabled: boolean): void {
    if (!enabled || params.storeText === false) return;
    this.insert({
      created_at: Date.now(),
      app_id: params.appId,
      app_name: params.appName,
      mode: params.mode,
      variation_label: params.variationLabel,
      input_language: params.inputLanguage,
      output_language: params.outputLanguage,
      original_text: params.original,
      result_text: params.result,
      action: params.action,
    });
  }

  insert(entry: Omit<HistoryEntry, "id">): string {
    const id = randomUUID();
    this.db.run(
      `INSERT INTO history_entries
         (id, created_at, app_id, app_name, mode, variation_label,
          input_language, output_language, original_text, result_text, action)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        entry.created_at,
        entry.app_id,
        entry.app_name,
        entry.mode,
        entry.variation_label ?? null,
        entry.input_language,
        entry.output_language,
        entry.original_text,
        entry.result_text,
        entry.action,
      ],
    );
    this.store.markDirty();
    return id;
  }

  /** Retrieve a single history entry by id. Returns null if not found. */
  getById(id: string): HistoryEntry | null {
    const rows = this.db.exec(
      "SELECT id,created_at,app_id,app_name,mode,variation_label,input_language,output_language,original_text,result_text,action FROM history_entries WHERE id=?",
      [id],
    );
    if (!rows[0]?.values[0]) return null;
    return rowToEntry(rows[0].columns, rows[0].values[0]);
  }

  /**
   * List history entries with optional full-text search, filters and pagination.
   * When a query is provided, FTS4 ranks results by relevance; otherwise newest first.
   */
  list(params: HistoryListParams): HistoryListResult {
    const limit = params.limit;
    const offset = params.offset;

    // Build WHERE conditions.
    const conditions: string[] = [];
    const args: (string | number | null)[] = [];

    if (params.filterMode) {
      conditions.push("h.mode = ?");
      args.push(params.filterMode);
    }
    if (params.filterLanguage) {
      conditions.push("h.input_language = ?");
      args.push(params.filterLanguage);
    }
    if (params.filterAppId) {
      conditions.push("h.app_id = ?");
      args.push(params.filterAppId);
    }
    if (params.filterDays) {
      conditions.push("h.created_at >= ?");
      args.push(Date.now() - params.filterDays * 86_400_000);
    }

    const hasQuery = params.query && params.query.trim().length > 0;

    let countSql: string;
    let dataSql: string;
    const countArgs: (string | number | null)[] = [...args];
    const dataArgs: (string | number | null)[] = [...args];

    if (hasQuery) {
      // FTS4 search: join against the FTS table, filter with other conditions.
      const ftsQuery = sanitizeFtsQuery(params.query!.trim());
      // External-content FTS is synchronized by the history triggers. Only
      // filtered counts need a lookup of every matching source row.
      countSql = conditions.length === 0 ? "SELECT count(*) FROM history_fts WHERE history_fts MATCH ?" : `
        SELECT count(*) FROM history_entries h
        INNER JOIN history_fts ON history_fts.rowid = h.rowid
        WHERE history_fts MATCH ?
        ${conditions.length ? "AND " + conditions.join(" AND ") : ""}`;
      dataSql = `
        SELECT h.id,h.created_at,h.app_id,h.app_name,h.mode,h.variation_label,
               h.input_language,h.output_language,h.original_text,h.result_text,h.action
        FROM history_entries h
        INNER JOIN history_fts ON history_fts.rowid = h.rowid
        WHERE history_fts MATCH ?
        ${conditions.length ? "AND " + conditions.join(" AND ") : ""}
        ORDER BY h.created_at DESC LIMIT ? OFFSET ?`;
      countArgs.unshift(ftsQuery);
      dataArgs.unshift(ftsQuery);
    } else {
      const whereClause = conditions.length > 0 ? "WHERE " + conditions.join(" AND ") : "";
      countSql = `SELECT count(*) FROM history_entries h ${whereClause}`;
      dataSql = `
        SELECT h.id,h.created_at,h.app_id,h.app_name,h.mode,h.variation_label,
               h.input_language,h.output_language,h.original_text,h.result_text,h.action
        FROM history_entries h ${whereClause}
        ORDER BY h.created_at DESC LIMIT ? OFFSET ?`;
    }

    dataArgs.push(limit, offset);

    const countResult = this.db.exec(countSql, countArgs);
    const total = (countResult[0]?.values[0]?.[0] as number | undefined) ?? 0;

    const dataResult = this.db.exec(dataSql, dataArgs);
    const entries: HistoryEntry[] = [];
    if (dataResult[0]) {
      for (const row of dataResult[0].values) {
        entries.push(rowToEntry(dataResult[0].columns, row));
      }
    }

    return { entries, total, hasMore: offset + entries.length < total };
  }

  /** Delete a single entry by id. Returns true if a row was removed. */
  deleteById(id: string): boolean {
    this.db.run("DELETE FROM history_entries WHERE id=?", [id]);
    const deleted = (this.db.exec("SELECT changes()")[0]?.values[0]?.[0] as number | undefined) ?? 0;
    if (deleted > 0) this.store.markDirty();
    return deleted > 0;
  }

  /** Delete all history entries (and their FTS index entries). */
  clearAll(): void {
    this.db.run("DELETE FROM history_fts");
    this.db.run("DELETE FROM history_entries");
    this.store.markDirty();
  }

  /** Delete entries older than the given retention period. */
  applyRetention(retention: RetentionPeriod): void {
    if (retention === "forever") return;
    const days = retention === "7d" ? 7 : retention === "30d" ? 30 : 90;
    const cutoff = Date.now() - days * 86_400_000;
    this.db.run("DELETE FROM history_entries WHERE created_at < ?", [cutoff]);
    const deleted = (this.db.exec("SELECT changes()")[0]?.values[0]?.[0] as number | undefined) ?? 0;
    if (deleted > 0) this.store.markDirty();
  }

  /** Total count of history entries. */
  count(): number {
    const r = this.db.exec("SELECT count(*) FROM history_entries");
    return (r[0]?.values[0]?.[0] as number | undefined) ?? 0;
  }

  /** Distinct app_id values present in history (for filter dropdowns). */
  distinctApps(): Array<{ app_id: string; app_name: string }> {
    const r = this.db.exec(
      "SELECT app_id, app_name FROM history_entries GROUP BY app_id ORDER BY max(created_at) DESC LIMIT 50",
    );
    if (!r[0]) return [];
    return r[0].values.map((row) => ({
      app_id: String(row[0] ?? ""),
      app_name: String(row[1] ?? ""),
    }));
  }

  /** Distinct writing modes present in history. */
  distinctModes(): string[] {
    const r = this.db.exec("SELECT DISTINCT mode FROM history_entries ORDER BY mode");
    return r[0]?.values.map((row) => String(row[0] ?? "")) ?? [];
  }

  /** Distinct input languages present in history. */
  distinctLanguages(): string[] {
    const r = this.db.exec("SELECT DISTINCT input_language FROM history_entries ORDER BY input_language");
    return r[0]?.values.map((row) => String(row[0] ?? "")) ?? [];
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function rowToEntry(columns: string[], row: (string | number | null | Uint8Array)[]): HistoryEntry {
  const get = (col: string): unknown => row[columns.indexOf(col)];
  return {
    id: String(get("id") ?? ""),
    created_at: Number(get("created_at") ?? 0),
    app_id: String(get("app_id") ?? ""),
    app_name: String(get("app_name") ?? ""),
    mode: String(get("mode") ?? ""),
    variation_label: get("variation_label") != null ? String(get("variation_label")) : null,
    input_language: String(get("input_language") ?? ""),
    output_language: String(get("output_language") ?? ""),
    original_text: String(get("original_text") ?? ""),
    result_text: String(get("result_text") ?? ""),
    action: (get("action") === "copied" ? "copied" : "applied") as "applied" | "copied",
  };
}

/**
 * Sanitize a user-supplied search query for FTS4 MATCH.
 * Strips operators that could cause syntax errors; wraps each word with a wildcard suffix.
 */
function sanitizeFtsQuery(raw: string): string {
  // Remove FTS special characters except spaces. Marks (\p{M}) are part of a word: Hindi vowel signs, for example.
  const words = raw.replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (!words.length) return '""'; // empty match-all fallback
  // Prefix-match each word. FTS4 wants the * inside the quotes. Text is stored as typed, so a composed and a
  // decomposed spelling of the same letter (é, ज़) are both tried.
  return words
    .map((w) => [...new Set([w, w.normalize("NFC"), w.normalize("NFD")])].map((form) => `"${form}*"`).join(" OR "))
    .join(" ");
}
