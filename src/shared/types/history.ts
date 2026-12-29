/**
 * TypeEase AI - History and dashboard shared types (Stage 9).
 *
 * Shared between the main process (repositories) and the renderer (IPC payloads, UI).
 * No text from selected/generated content in payload types used for anonymous usage events.
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// History entries (text stored only when keepHistory = true)
// ---------------------------------------------------------------------------

export const HistoryActionSchema = z.enum(["applied", "copied"]);
export type HistoryAction = z.infer<typeof HistoryActionSchema>;

export interface HistoryEntry {
  id: string;
  created_at: number; // Unix ms
  app_id: string;
  app_name: string;
  mode: string;
  variation_label: string | null;
  input_language: string;
  output_language: string;
  original_text: string;
  result_text: string;
  action: HistoryAction;
}

export const RetentionPeriodSchema = z.enum(["7d", "30d", "90d", "forever"]);
export type RetentionPeriod = z.infer<typeof RetentionPeriodSchema>;

export const RETENTION_LABELS: Record<RetentionPeriod, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  forever: "Forever",
};

// ---------------------------------------------------------------------------
// History IPC payloads
// ---------------------------------------------------------------------------

export const HistoryListParamsSchema = z
  .object({
    query: z.string().max(500).optional(),
    filterMode: z.string().max(64).optional(),
    filterLanguage: z.string().max(32).optional(),
    filterAppId: z.string().max(260).optional(),
    filterDays: z.number().int().positive().optional(),
    limit: z.number().int().min(1).max(100).default(50),
    offset: z.number().int().min(0).default(0),
  })
  .strict();
export type HistoryListParams = z.infer<typeof HistoryListParamsSchema>;

export interface HistoryListResult {
  entries: HistoryEntry[];
  total: number;
  hasMore: boolean;
}

export const HistoryDeleteParamsSchema = z.object({ id: z.string().uuid() }).strict();
export const HistoryGetParamsSchema = z.object({ id: z.string().uuid() }).strict();

/** Copy one stored text. The renderer names the entry; it never supplies the text. */
export const HistoryCopyParamsSchema = z.object({ id: z.string().uuid(), field: z.enum(["original", "result"]) }).strict();

export const HistorySetEnabledSchema = z.object({ enabled: z.boolean() }).strict();
export const HistorySetRetentionSchema = z.object({ retention: RetentionPeriodSchema }).strict();

// ---------------------------------------------------------------------------
// Usage events (never contain text)
// ---------------------------------------------------------------------------

export const UsageActionSchema = z.enum(["shown", "applied", "copied", "dismissed", "error"]);
export type UsageAction = z.infer<typeof UsageActionSchema>;

export interface UsageEvent {
  id?: number;
  created_at: number;
  app_id: string;
  mode: string;
  input_language: string;
  action: UsageAction;
  latency_ms?: number | null;
  tokens_in?: number | null;
  tokens_out?: number | null;
  model?: string | null;
  word_count?: number | null;
}

// ---------------------------------------------------------------------------
// Dashboard stats
// ---------------------------------------------------------------------------

export interface DashboardStats {
  totalImprovements: number;
  thisWeek: number;
  wordsImproved: number;
  topLanguage: string | null;
  languageBreakdown: Array<{ language: string; count: number }>;
}

export interface RecentActivityItem {
  id: string;
  created_at: number;
  app_name: string;
  mode: string;
  input_language: string;
  action: string;
  // Present only when history is enabled.
  original_preview?: string;
  result_preview?: string;
}

export interface DashboardRecentActivity {
  items: RecentActivityItem[];
  historyEnabled: boolean;
}
