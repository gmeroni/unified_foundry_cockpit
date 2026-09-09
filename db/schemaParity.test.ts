// db/schema.sql claims to be the schema of record. These tests make that true
// rather than aspirational: a delta migration added without folding it back into
// schema.sql fails here, and so does a schema.sql edit with no migration behind it.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { applyMigrations, migrationFiles, SCHEMA_FILE } from './sqlite.ts';
import { seedState } from '../src/state/seed';
import { CURRENT_SCHEMA_VERSION } from '../src/domain/schemaVersion';

/** Every schema object, normalised so whitespace and comments cannot fake a match. */
function objects(db: DatabaseSync): Array<{ type: string; name: string; sql: string }> {
  return (
    db
      .prepare(
        `SELECT type, name, COALESCE(sql, '') AS sql FROM sqlite_master
         WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name`,
      )
      .all() as Array<{ type: string; name: string; sql: string }>
  ).map((row) => ({
    type: row.type,
    name: row.name,
    // Comments out, whitespace collapsed, and spacing around punctuation dropped:
    // SQLite stores the CREATE text verbatim, so `(id TEXT` and `( id TEXT` would
    // otherwise read as a difference. Structure is what has to match, not layout.
    sql: row.sql
      .replace(/--[^\n]*/g, '')
      .replace(/\s+/g, ' ')
      .replace(/\s*([(),])\s*/g, '$1')
      .trim(),
  }));
}

describe('schema.sql is the schema of record', () => {
  it('matches the result of applying every migration in order', () => {
    const fromSchema = new DatabaseSync(':memory:');
    fromSchema.exec(readFileSync(SCHEMA_FILE, 'utf8'));

    const fromMigrations = new DatabaseSync(':memory:');
    applyMigrations(fromMigrations);

    expect(objects(fromMigrations)).toEqual(objects(fromSchema));
    fromSchema.close();
    fromMigrations.close();
  });

  it('carries the same funding_source reference data either way', () => {
    const fromSchema = new DatabaseSync(':memory:');
    fromSchema.exec(readFileSync(SCHEMA_FILE, 'utf8'));

    const fromMigrations = new DatabaseSync(':memory:');
    applyMigrations(fromMigrations);

    const rows = (db: DatabaseSync) =>
      db.prepare('SELECT * FROM funding_source ORDER BY seq').all();
    expect(rows(fromMigrations)).toEqual(rows(fromSchema));
    fromSchema.close();
    fromMigrations.close();
  });

  it('has at least one migration, named NNNN_*', () => {
    const files = migrationFiles();
    expect(files.length).toBeGreaterThan(0);
    for (const { id } of files) expect(id).toMatch(/^\d{4}_[a-z0-9_]+$/);
  });
});

describe('migrations', () => {
  it('are applied once and recorded', () => {
    const db = new DatabaseSync(':memory:');
    const first = applyMigrations(db);
    expect(first).toEqual(migrationFiles().map((m) => m.id));

    const second = applyMigrations(db);
    expect(second).toEqual([]); // idempotent -- a restart must not re-run them
    db.close();
  });

  it('roll back completely when one fails', () => {
    const db = new DatabaseSync(':memory:');
    applyMigrations(db);
    const before = objects(db);

    expect(() => applyMigrations(db, badMigrationDir())).toThrow(/migration .* failed/);
    expect(objects(db)).toEqual(before);
    db.close();
  });
});

/** A throwaway directory holding one migration that cannot apply. */
function badMigrationDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ufrm-mig-'));
  writeFileSync(
    join(dir, '9999_broken.sql'),
    'CREATE TABLE ok_before_the_failure (a TEXT); SELECT this_function_does_not_exist();',
  );
  return dir;
}

describe('the seed dataset', () => {
  it('declares the current schema version', () => {
    // seed.ts used to emit schemaVersion 4 while the app was on 9, so every
    // reset persisted a mislabelled snapshot the next boot migrated from scratch.
    expect(seedState().schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('is deterministic', () => {
    expect(seedState()).toEqual(seedState());
  });

  it('hands out independent copies', () => {
    const first = seedState();
    first.projects[0]!.name = 'mutated';
    expect(seedState().projects[0]!.name).not.toBe('mutated');
  });
});
