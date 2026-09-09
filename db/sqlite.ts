// Database handle + the forward-only migration runner.
//
// Uses node:sqlite, which ships INSIDE Node (>= 22.5) -- no native build, no
// node-gyp, no Python, and zero new runtime dependencies. See data/README.md.

import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DB_DIR = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.join(DB_DIR, 'migrations');
export const SCHEMA_FILE = path.join(DB_DIR, 'schema.sql');
export const SEED_FILE = path.join(DB_DIR, 'seed.sql');

/** `0001_initial_schema.sql` -> `0001_initial_schema`, sorted by filename. */
export function migrationFiles(dir: string = MIGRATIONS_DIR): Array<{ id: string; file: string }> {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => ({ id: f.replace(/\.sql$/, ''), file: path.join(dir, f) }));
}

/**
 * Apply every migration the database has not seen yet, each inside its own
 * transaction, recording it in `schema_migrations`. Forward-only by design:
 * there is no down-migration, because the store is a file you can copy.
 * Returns the ids actually applied (empty when already current).
 */
export function applyMigrations(db: DatabaseSync, dir: string = MIGRATIONS_DIR): string[] {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL) STRICT',
  );
  const done = new Set(
    (db.prepare('SELECT id FROM schema_migrations').all() as Array<{ id: string }>).map(
      (r) => r.id,
    ),
  );
  const applied: string[] = [];
  for (const { id, file } of migrationFiles(dir)) {
    if (done.has(id)) continue;
    const sql = readFileSync(file, 'utf8');
    db.exec('BEGIN');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)').run(
        id,
        new Date().toISOString(),
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error(`migration ${id} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    applied.push(id);
  }
  return applied;
}

/**
 * Open (creating if needed) and migrate the store.
 *
 * `foreign_keys` is per-connection and OFF by default, so it is set here rather
 * than trusted to the PRAGMA in schema.sql -- that one only runs the first time.
 * WAL lets the report/type scripts read while the dev server holds a writer.
 */
export function openDb(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  applyMigrations(db);
  return db;
}

/** An in-memory database with the full schema applied. For tests and generators. */
export function openMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  applyMigrations(db);
  return db;
}

/** Run `fn` inside a transaction, rolling back on any throw. */
export function transact<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
