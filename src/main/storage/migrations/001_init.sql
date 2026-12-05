-- TypeEase AI - Stage 9: Initial database schema.
-- Applied once when user_version is 0 (fresh database).
-- All migrations run inside a transaction; any failure rolls back the whole batch.

-- A. Writing history (text stored only when privacy.keepHistory = true).
CREATE TABLE IF NOT EXISTS history_entries (
  id            TEXT    PRIMARY KEY,
  created_at    INTEGER NOT NULL,
  app_id        TEXT    NOT NULL DEFAULT '',
  app_name      TEXT    NOT NULL DEFAULT '',
  mode          TEXT    NOT NULL DEFAULT '',
  variation_label TEXT,
  input_language  TEXT  NOT NULL DEFAULT '',
  output_language TEXT  NOT NULL DEFAULT '',
  original_text   TEXT  NOT NULL,
  result_text     TEXT  NOT NULL,
  action          TEXT  NOT NULL DEFAULT 'applied'
);

CREATE INDEX IF NOT EXISTS idx_history_created_at ON history_entries (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_history_app_id      ON history_entries (app_id);
CREATE INDEX IF NOT EXISTS idx_history_language    ON history_entries (input_language);
CREATE INDEX IF NOT EXISTS idx_history_mode        ON history_entries (mode);

-- B. Anonymous usage events (never contains text).
CREATE TABLE IF NOT EXISTS usage_events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at   INTEGER NOT NULL,
  app_id       TEXT    NOT NULL DEFAULT '',
  mode         TEXT    NOT NULL DEFAULT '',
  input_language TEXT  NOT NULL DEFAULT '',
  action       TEXT    NOT NULL,
  latency_ms   INTEGER,
  tokens_in    INTEGER,
  tokens_out   INTEGER,
  model        TEXT,
  word_count   INTEGER
);

CREATE INDEX IF NOT EXISTS idx_usage_created_at ON usage_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_action     ON usage_events (action);
CREATE INDEX IF NOT EXISTS idx_usage_language   ON usage_events (input_language);

-- C. FTS4 full-text search over history (sql.js supports FTS4; FTS5 requires a custom WASM build).
-- Content table keeps FTS in sync; triggers maintain consistency on insert/update/delete.
CREATE VIRTUAL TABLE IF NOT EXISTS history_fts USING fts4 (
  content="history_entries",
  original_text,
  result_text
);

CREATE TRIGGER IF NOT EXISTS history_fts_insert AFTER INSERT ON history_entries BEGIN
  INSERT INTO history_fts (rowid, original_text, result_text)
    VALUES (new.rowid, new.original_text, new.result_text);
END;

CREATE TRIGGER IF NOT EXISTS history_fts_delete BEFORE DELETE ON history_entries BEGIN
  DELETE FROM history_fts WHERE rowid = old.rowid;
END;

CREATE TRIGGER IF NOT EXISTS history_fts_update AFTER UPDATE ON history_entries BEGIN
  DELETE FROM history_fts WHERE rowid = old.rowid;
  INSERT INTO history_fts (rowid, original_text, result_text)
    VALUES (new.rowid, new.original_text, new.result_text);
END;
