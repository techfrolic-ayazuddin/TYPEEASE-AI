/**
 * TypeEase AI - UsageRepository (Stage 9).
 *
 * Records anonymous usage events independently of writing history.
 * Events NEVER contain original text, improved text, or API keys.
 * Dashboard statistics are computed from this table, so they work even when history is off.
 */
import type { Database } from "sql.js";
import type { DashboardRecentActivity, DashboardStats, UsageEvent } from "../../shared/types/history";
import type { TypeEaseDb } from "./db";

export class UsageRepository {
  private cached?: { week: number; stats: DashboardStats };
  constructor(private readonly store: TypeEaseDb) {}

  private get db(): Database {
    return this.store.db;
  }

  /** Record a usage event. Never include text in the event. */
  record(event: Omit<UsageEvent, "id">): void {
    this.db.run(
      `INSERT INTO usage_events
         (created_at, app_id, mode, input_language, action,
          latency_ms, tokens_in, tokens_out, model, word_count)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        event.created_at,
        event.app_id,
        event.mode,
        event.input_language,
        event.action,
        event.latency_ms ?? null,
        event.tokens_in ?? null,
        event.tokens_out ?? null,
        event.model ?? null,
        event.word_count ?? null,
      ],
    );
    this.cached = undefined;
    this.store.markDirty();
  }

  /** Compute dashboard statistics from anonymous usage events. */
  getStats(): DashboardStats {
    // This calendar week (Mon–Sun, ISO week starting Monday).
    const now = new Date();
    const dayOfWeek = (now.getDay() + 6) % 7; // 0=Mon … 6=Sun
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - dayOfWeek);
    weekStart.setHours(0, 0, 0, 0);
    const week = weekStart.getTime();
    if (this.cached?.week === week) return structuredClone(this.cached.stats);
    const totals = this.db.exec(
      `SELECT count(*), count(CASE WHEN created_at >= ? THEN 1 END), coalesce(sum(word_count),0)
       FROM usage_events WHERE action='applied'`,
      [weekStart.getTime()],
    )[0].values[0];
    const [totalImprovements, thisWeek, wordsImproved] = totals.map(Number);

    // Language breakdown: all languages with applied-action counts.
    const langBreakdown = this.db.exec(
      "SELECT input_language, count(*) as cnt FROM usage_events WHERE action='applied' AND input_language != '' GROUP BY input_language ORDER BY cnt DESC LIMIT 10",
    );
    const languageBreakdown =
      langBreakdown[0]?.values.map((row) => ({
        language: String(row[0] ?? ""),
        count: Number(row[1] ?? 0),
      })) ?? [];

    const topLanguage = languageBreakdown[0]?.language ?? null;
    const stats = { totalImprovements, thisWeek, wordsImproved, topLanguage, languageBreakdown };
    this.cached = { week, stats };
    return structuredClone(stats);
  }

  /**
   * Fetch recent activity for the dashboard.
   * When historyEnabled, joins with history_entries to get text previews.
   */
  getRecentActivity(historyEnabled: boolean, limit = 10): DashboardRecentActivity {
    if (historyEnabled) {
      // Show most recent history entries (which correspond to applied/copied actions).
      const r = this.db.exec(
        `SELECT h.id, h.created_at, h.app_name, h.mode, h.input_language, h.action,
                substr(h.original_text,1,120) as orig_preview,
                substr(h.result_text,1,120) as result_preview
         FROM history_entries h
         ORDER BY h.created_at DESC LIMIT ?`,
        [limit],
      );
      const items =
        r[0]?.values.map((row) => ({
          id: String(row[0] ?? ""),
          created_at: Number(row[1] ?? 0),
          app_name: String(row[2] ?? ""),
          mode: String(row[3] ?? ""),
          input_language: String(row[4] ?? ""),
          action: String(row[5] ?? ""),
          original_preview: String(row[6] ?? ""),
          result_preview: String(row[7] ?? ""),
        })) ?? [];
      return { items, historyEnabled: true };
    } else {
      // Privacy-safe: show metadata from usage events only (no text).
      const r = this.db.exec(
        `SELECT cast(id as text), created_at, app_id as app_name, mode, input_language, action
         FROM usage_events
         WHERE action IN ('applied','copied')
         ORDER BY created_at DESC LIMIT ?`,
        [limit],
      );
      const items =
        r[0]?.values.map((row) => ({
          id: String(row[0] ?? ""),
          created_at: Number(row[1] ?? 0),
          app_name: String(row[2] ?? ""),
          mode: String(row[3] ?? ""),
          input_language: String(row[4] ?? ""),
          action: String(row[5] ?? ""),
        })) ?? [];
      return { items, historyEnabled: false };
    }
  }

  /** Delete usage events older than the given number of days (for maintenance). */
  pruneOlder(days: number): void {
    const cutoff = Date.now() - days * 86_400_000;
    this.db.run("DELETE FROM usage_events WHERE created_at < ?", [cutoff]);
    const deleted = (this.db.exec("SELECT changes()")[0]?.values[0]?.[0] as number | undefined) ?? 0;
    if (deleted > 0) {
      this.cached = undefined;
      this.store.markDirty();
    }
  }
}
