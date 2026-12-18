// db/schema.sql claims to be the schema of record. These tests make that true
// rather than aspirational: a delta migration added without folding it back into
// schema.sql fails here, and so does a schema.sql edit with no migration behind it.
//
// Under SQLite this compared `sqlite_master.sql` -- the CREATE text, stored
// verbatim, normalised for whitespace. Postgres does not keep the text; it keeps
// the RESULT, which is strictly better to compare against. So the two databases
// are compared on what the catalogue says they are: every column with its type
// and nullability, every constraint with the definition Postgres reconstructs
// from it, and every index. A `REAL` that should have been `double precision`
// fails here as a data_type difference, not as a euro that moved three views away.

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyMigrations, connect, migrationFiles, SCHEMA_FILE, type PgDatabase } from './pg.ts';
import { seedState } from '../src/state/seed';
import { CURRENT_SCHEMA_VERSION } from '../src/domain/schemaVersion';

interface Column {
  table_name: string;
  column_name: string;
  ordinal_position: number;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
}

const columns = (db: PgDatabase): Promise<Column[]> =>
  db.query<Column>(
    `SELECT table_name, column_name, ordinal_position, data_type, is_nullable, column_default
       FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position`,
  );

/**
 * Every constraint, as Postgres itself renders it. `pg_get_constraintdef` is the
 * canonical form, so `CHECK (fte >= 0)` and `CHECK(fte>=0)` are the same string
 * here and layout cannot fake a match -- the same property the SQLite version
 * bought by stripping whitespace, without the stripping.
 */
const constraints = (db: PgDatabase): Promise<unknown[]> =>
  db.query(
    `SELECT c.conrelid::regclass::text AS on_table, c.conname, c.contype::text AS contype,
            pg_get_constraintdef(c.oid) AS definition
       FROM pg_constraint c
       JOIN pg_class t ON t.oid = c.conrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
      ORDER BY on_table, c.conname, definition`,
  );

const indexes = (db: PgDatabase): Promise<unknown[]> =>
  db.query(
    `SELECT tablename, indexname, indexdef FROM pg_indexes
      WHERE schemaname = 'public' ORDER BY tablename, indexname`,
  );

const fundingSources = (db: PgDatabase): Promise<unknown[]> =>
  db.query('SELECT * FROM funding_source ORDER BY seq');

describe('schema.sql is the schema of record', () => {
  let fromSchema: PgDatabase;
  let fromMigrations: PgDatabase;

  // Both databases once, not once per assertion: each PGlite instance costs
  // about a second to boot, and every `it` below reads the same two catalogues.
  beforeAll(async () => {
    fromSchema = await connect();
    await fromSchema.script(readFileSync(SCHEMA_FILE, 'utf8'));
    fromMigrations = await connect();
    await applyMigrations(fromMigrations);
  });

  afterAll(async () => {
    await fromSchema.close();
    await fromMigrations.close();
  });

  it('declares the same columns as the migration chain', async () => {
    expect(await columns(fromMigrations)).toEqual(await columns(fromSchema));
  });

  it('declares the same constraints as the migration chain', async () => {
    expect(await constraints(fromMigrations)).toEqual(await constraints(fromSchema));
  });

  it('declares the same indexes as the migration chain', async () => {
    expect(await indexes(fromMigrations)).toEqual(await indexes(fromSchema));
  });

  it('carries the same funding_source reference data either way', async () => {
    expect(await fundingSources(fromMigrations)).toEqual(await fundingSources(fromSchema));
  });

  it('stores every money column as an 8-byte double, never a 4-byte real', async () => {
    // The one line of the port that could move a euro without breaking anything
    // loudly. `real` would report `real` here and silently re-round every rate,
    // FTE and contract value in the store.
    const money = await fromSchema.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND data_type IN ('real', 'numeric', 'double precision')
        ORDER BY table_name, column_name`,
    );
    expect(money.length).toBe(13); // 12 + delivery_config.md_per_sp (v16)
    const wrong = await fromSchema.query(
      `SELECT table_name, column_name, data_type FROM information_schema.columns
        WHERE table_schema = 'public' AND data_type <> 'double precision'
          AND udt_name IN ('float4', 'numeric')`,
    );
    expect(wrong).toEqual([]);
  });

  it('has at least one migration, named NNNN_*', () => {
    const files = migrationFiles();
    expect(files.length).toBeGreaterThan(0);
    for (const { id } of files) expect(id).toMatch(/^\d{4}_[a-z0-9_]+$/);
  });
});

describe('migrations', () => {
  it('are applied once and recorded', async () => {
    const db = await connect();
    const first = await applyMigrations(db);
    expect(first).toEqual(migrationFiles().map((m) => m.id));

    const second = await applyMigrations(db);
    expect(second).toEqual([]); // idempotent -- a restart must not re-run them
    await db.close();
  });

  it('roll back completely when one fails', async () => {
    const db = await connect();
    await applyMigrations(db);
    const before = await columns(db);

    await expect(applyMigrations(db, badMigrationDir())).rejects.toThrow(/migration .* failed/);
    expect(await columns(db)).toEqual(before);
    await db.close();
  });
});

/** A throwaway directory holding one migration that cannot apply. */
function badMigrationDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ufrm-mig-'));
  writeFileSync(
    join(dir, '9999_broken.sql'),
    'CREATE TABLE ok_before_the_failure (a text); SELECT this_function_does_not_exist();',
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
