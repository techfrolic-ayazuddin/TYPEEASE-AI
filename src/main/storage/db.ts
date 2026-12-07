/**
 * TypeEase AI - SQLite database (Stage 9).
 *
 * Uses sql.js (WebAssembly SQLite) so no native module rebuild is needed for Electron.
 * The database lives in the user data directory (%APPDATA%\TypeEase AI\typeease.db).
 * Initialization is async (WASM load); all subsequent operations are synchronous.
 * Migrations use PRAGMA user_version for schema versioning; each runs in a transaction.
 *
 * FTS4 is used for full-text search (sql.js supports FTS4; FTS5 requires a custom WASM build).
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, renameSync } from "node:fs";
import { join, dirname } from "node:path";
import initSqlJs from "sql.js";
import type { Database } from "sql.js";
import { logger } from "../utils/logging";

export { Database };

const SCHEMA_VERSION = 1;
const SAVE_DEBOUNCE_MS = 500;
const DB_FILENAME = "typeease.db";
const DB_BACKUP_FILENAME = "typeease.db.bak";

/** Resolve the sql.js WASM binary path. Works in dev (node_modules) and packaged builds. */
function resolveWasmPath(): string {
  // In a packaged build, extraResources places sql-wasm.wasm at process.resourcesPath.
  if (process.env.NODE_ENV !== "test") {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { app } = require("electron") as typeof import("electron");
      if (app?.isPackaged) {
        return join(process.resourcesPath, "sql-wasm.wasm");
      }
    } catch {
      // Not in Electron (e.g. tests) — fall through.
    }
  }
  // Dev / test: load from node_modules.
  return require.resolve("sql.js/dist/sql-wasm.wasm");
}

export interface TypeEaseDb {
  readonly db: Database;
  close(): void;
  save(): void;
  markDirty(): void;
}

let _instance: TypeEaseDbImpl | null = null;

class TypeEaseDbImpl implements TypeEaseDb {
  private _dirty = false;
  private _saveTimer: ReturnType<typeof setTimeout> | null = null;
  private _closed = false;

  constructor(
    public readonly db: Database,
    private readonly dbPath: string,
  ) {}

  markDirty(): void {
    if (this._closed) return;
    this._dirty = true;
    if (!this._saveTimer) {
      this._saveTimer = setTimeout(() => {
        this._saveTimer = null;
        try { this._flush(); } catch { logger.warn("Database save failed; pending changes retained"); }
      }, SAVE_DEBOUNCE_MS);
    }
  }

  save(): void {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    this._flush();
  }

  private _flush(): void {
    if (!this._dirty || this._closed) return;
    const tmpPath = this.dbPath + ".tmp";
    writeFileSync(tmpPath, this.db.export());
    renameSync(tmpPath, this.dbPath);
    this._dirty = false;
  }

  close(): void {
    if (this._closed) return;
    this.save();
    this._closed = true;
    this.db.close();
    _instance = null;
  }
}

/** Load migrations from the migrations/ folder in order and run any that haven't been applied. */
function runMigrations(db: Database, migrationDirectory: string): boolean {
  const currentVersion = (db.exec("PRAGMA user_version")[0]?.values[0]?.[0] as number | undefined) ?? 0;
  if (currentVersion >= SCHEMA_VERSION) return false;

  logger.info("TypeEaseDb: running migrations", { from: currentVersion, to: SCHEMA_VERSION });

  for (let v = currentVersion + 1; v <= SCHEMA_VERSION; v++) {
    const sqlPath = join(migrationDirectory, `${String(v).padStart(3, "0")}_init.sql`);
    let sql: string;
    try {
      sql = readFileSync(sqlPath, "utf8");
    } catch {
      throw new Error(`TypeEaseDb: migration file missing: ${sqlPath}`);
    }
    try {
      db.run("BEGIN");
      db.run(sql);
      db.run(`PRAGMA user_version = ${v}`);
      db.run("COMMIT");
      logger.info("TypeEaseDb: migration applied", { version: v });
    } catch (err) {
      try {
        db.run("ROLLBACK");
      } catch {
        // ignore rollback errors
      }
      throw new Error(`TypeEaseDb: migration ${v} failed: ${String(err)}`);
    }
  }
  return true;
}

/**
 * Initialize the database. Returns the shared instance; calling again returns the existing one.
 * Throws if initialization fails (the caller should handle this gracefully and disable history).
 */
export async function initDb(userDataPath: string, migrationDirectory = join(__dirname, "migrations")): Promise<TypeEaseDb> {
  if (_instance) return _instance;

  const wasmPath = resolveWasmPath();
  let wasmBinary: Buffer;
  try {
    wasmBinary = readFileSync(wasmPath);
  } catch (err) {
    throw new Error(`TypeEaseDb: WASM binary not found at ${wasmPath}: ${String(err)}`);
  }

  const SQL = await initSqlJs({ wasmBinary: wasmBinary.buffer as ArrayBuffer });

  const dbPath = join(userDataPath, DB_FILENAME);
  const backupPath = join(userDataPath, DB_BACKUP_FILENAME);
  mkdirSync(dirname(dbPath), { recursive: true });

  let db: Database;
  if (existsSync(dbPath)) {
    try {
      const fileData = readFileSync(dbPath);
      db = new SQL.Database(fileData);
      // Quick sanity check.
      db.exec("SELECT count(*) FROM sqlite_master");
    } catch (err) {
      logger.warn("TypeEaseDb: existing database corrupt — quarantining and creating fresh", {
        error: String(err),
      });
      try {
        copyFileSync(dbPath, backupPath);
        logger.info("TypeEaseDb: backup saved", { path: backupPath });
      } catch {
        throw new Error("Could not preserve the damaged database. History is unavailable.");
      }
      db = new SQL.Database();
    }
  } else {
    db = new SQL.Database();
  }

  try {
    const migrated = runMigrations(db, migrationDirectory);
    const instance = new TypeEaseDbImpl(db, dbPath);
    if (migrated) { instance.markDirty(); instance.save(); }
    _instance = instance;
  } catch (err) {
    db.close();
    throw err;
  }

  logger.info("TypeEaseDb: initialized", { path: dbPath });
  return _instance;
}

/** Return the existing instance (throws if not initialized). */
export function getDb(): TypeEaseDb {
  if (!_instance) throw new Error("TypeEaseDb: not initialized");
  return _instance;
}

/** Cleanly close the database and flush to disk (call on app quit). */
export function closeDb(): void {
  _instance?.close();
}

/** For tests only: inject a pre-initialized in-memory Database. */
export function _injectTestDb(db: Database, path = ":memory:"): TypeEaseDb {
  _instance?.close();
  _instance = new TypeEaseDbImpl(db, path);
  return _instance;
}

/** For tests only: reset the singleton. */
export function _resetDb(): void {
  try {
    _instance?.db.close();
  } catch {
    // ignore
  }
  _instance = null;
}
