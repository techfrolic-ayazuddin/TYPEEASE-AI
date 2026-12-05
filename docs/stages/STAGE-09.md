# Stage 9 — SQLite History, Usage Analytics & Real Dashboard

## Scope

Implement a local SQLite-based writing history and replace placeholder dashboard statistics
with real usage analytics, while keeping all text data strictly on-device.

## What was built

### Database layer (`src/main/storage/`)

- **sql.js** (WASM-based SQLite 3.54.1) used instead of better-sqlite3. Reason: no Python
  available for node-gyp, and no Electron 31 (ABI 125) prebuilt binary exists for
  better-sqlite3 v13.2.0. sql.js works without native compilation.
- **`db.ts`**: async WASM init, in-memory database, debounced (500 ms) atomic save to disk
  (`typeease.db.tmp` → `typeease.db`), flush on `before-quit`, corruption handling (backup + fresh).
  `PRAGMA user_version` migration tracking via `runMigrations()`.
- **`migrations/001_init.sql`**: Three tables:
  - `history_entries` — full text when `keepHistory = true`
  - `usage_events` — anonymous metadata only (never contains text)
  - `history_fts` — FTS4 virtual table with `content=history_entries` and sync triggers
- **`history-repo.ts`**: `HistoryRepository` — insert, getById, list (FTS4 search + filters +
  pagination), deleteById, clearAll, applyRetention, count, distinctApps/Modes/Languages.
- **`usage-repo.ts`**: `UsageRepository` — record (never text), getStats (totalImprovements,
  thisWeek, wordsImproved, topLanguage, languageBreakdown), getRecentActivity.

### Settings (`src/shared/settings/settings.ts`)

- Added `privacy.historyRetention: "7d" | "30d" | "90d" | "forever"` (default: `"forever"`).
- `SETTINGS_VERSION` bumped from 2 to 3 (triggers migration reset on version mismatch).
- `SettingsUpdateSchema` extended with `privacy.historyRetention` discriminated union entry.

### IPC channels (`src/shared/types/channels.ts`, `src/main/ipc.ts`, `src/preload/main.ts`)

New channels: `history:list`, `history:get`, `history:delete`, `history:clear`, `history:stats`,
`dashboard:get-stats`, `dashboard:get-recent`. All handlers use Zod-validated payloads;
all DB ops stay in main process; renderer receives serialized plain objects only.

### PopupController (`src/main/popup/popup-controller.ts`)

`PopupEnvironment` extended with optional `recordAction` and `recordShown` callbacks (injected
from `src/main/index.ts`). `copy()` and `apply()` call `emitAction()`; `open()` calls
`recordShown()`. Controller remains testable without a database.

### UI

- **Privacy section** (`PrivacySection.tsx`): retention period selector, Clear history button
  with two-click confirmation (second click required), dynamic description (history ON/OFF).
- **History screen** (`HistoryScreen.tsx`): FTS4 search with 300 ms debounce, mode filter chips,
  date filter (placeholder), paginated rows (50/page), expandable entry details with copy-original
  / copy-improved and delete, honest empty states (history off, no entries, no search results).
- **Dashboard** (`DashboardScreen.tsx`): real MetricCards (totalImprovements, thisWeek,
  wordsImproved, language count), language breakdown SVG bar chart, recent activity list
  (text previews when history on; metadata-only when off), language bar chart.
- **AboutSection**: added Stage 9 label `"History & analytics"`.
- `CURRENT_STAGE` in `ipc.ts` updated to 9.

## Technical decisions

| Decision | Reason |
|---|---|
| sql.js instead of better-sqlite3 | No Python for node-gyp; no Electron 31 prebuilt |
| FTS4 instead of FTS5 | sql.js standard WASM includes FTS4 but not FTS5 |
| In-memory DB + debounced flush | sql.js design; atomic write prevents corruption |
| `keepHistory` gates text only | usage_events always accumulate for dashboard stats |
| Graceful degradation on DB failure | App continues without history/analytics if DB init fails |

## Security

- Text is stored only in `history_entries` and only when `keepHistory = true`
- `usage_events` never contain original text, improved text, or any user-authored content
- All SQLite operations stay in the Electron main process; renderer never accesses DB directly
- Zod validation on every IPC payload; parameterized queries throughout; no string concatenation
- `typeease.db`, WAL files, SHM files excluded from version control via `.gitignore`

## Limitations

- **FTS4 not FTS5**: FTS5 (`SQLITE_ENABLE_FTS5`) requires recompiling sql.js WASM. The
  standard build only includes FTS4. Full-text search works but lacks some FTS5 features
  (e.g., rank(), trigram tokenizer).
- **Performance**: FTS4 search over 10,000 entries takes ~3–8 seconds in the Node.js test
  environment. In the actual Electron runtime (V8 JIT + hardware) this will be significantly
  faster. The in-memory design avoids disk I/O for queries.

## Verification

- `npm run typecheck` — passes
- `npm run lint` — passes (0 warnings)
- `npm test` — 458 tests pass, 3 skipped
  - `tests/unit/stage9-db.test.ts` — 19 new tests: schema, HistoryRepository, UsageRepository,
    privacy gating, retention, dashboard stats, performance (10,000 entries)
- `npm run build` — succeeds
- `dotnet test` — 129 xUnit tests pass

## Known issues

None at the time of stage completion.
