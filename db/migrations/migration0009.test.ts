// db/migrations/0009_delivery_settings.sql, run against a store that already holds
// a snapshot -- the only database where the row insert and the meta step matter.
//
// What it must do, each of which a plausible version would get wrong:
//
//   * INSERT the one `delivery_config` row (factor 1), so a database that exists
//     already has it and `assembleSnapshot` does not throw on first read;
//   * create `burn_archive` EMPTY;
//   * move meta.schema_version to 16 without moving the revision, so db/store.ts's
//     StaleSchemaError refuses a tab still running the v15 bundle;
//   * refuse a factor of 0, a negative one, NaN and Infinity (NaN and Infinity both
//     satisfy `> 0`, so the finite CHECK is load-bearing), and a second row;
//   * refuse an empty or untrimmed archived name and the same name twice;
//   * match db/schema.sql column for column.
//
// Built from the migration files themselves, not from db/schema.sql, because the
// point is what the chain does to data that was there before it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, SCHEMA_FILE, type PgDatabase } from '../pg.ts';

const MIGRATION_0009 = '0009_delivery_settings';

async function applyOne(db: PgDatabase, id: string): Promise<void> {
  const found = migrationFiles().find((m) => m.id === id);
  if (!found) throw new Error(`no migration ${id} -- has it been renamed?`);
  await db.script(readFileSync(found.file, 'utf8'));
}

/** A database on the v15 schema: every migration before 0009. */
async function v15Schema(): Promise<PgDatabase> {
  const db = await connect();
  for (const { id } of migrationFiles()) {
    if (id >= MIGRATION_0009) break;
    await applyOne(db, id);
  }
  return db;
}

async function insertV15Meta(db: PgDatabase): Promise<void> {
  await db.query(
    `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
     VALUES (1, 15, 'test', '2026-07-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z', 'Q3.26', 9)`,
  );
}

const shape = (db: PgDatabase, table: string): Promise<unknown[]> =>
  db.query(
    `SELECT column_name, data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
    [table],
  );

describe('0009 adds delivery settings to a store that already holds a snapshot', () => {
  it('inserts the one factor row, creates the archive empty, steps meta to v16', async () => {
    const db = await v15Schema();
    try {
      await insertV15Meta(db);
      await applyOne(db, MIGRATION_0009);
      expect(await db.query('SELECT id, md_per_sp FROM delivery_config')).toEqual([
        { id: 1, md_per_sp: 1 },
      ]);
      expect(await db.query('SELECT * FROM burn_archive')).toEqual([]);
      expect(await db.query('SELECT schema_version, revision FROM meta')).toEqual([
        { schema_version: 16, revision: 9 },
      ]);
    } finally {
      await db.close();
    }
  });

  it('is a no-op on meta for a database with no snapshot yet', async () => {
    const db = await v15Schema();
    try {
      await applyOne(db, MIGRATION_0009);
      expect(await db.query('SELECT * FROM meta')).toEqual([]);
      expect(await db.query('SELECT md_per_sp FROM delivery_config')).toEqual([{ md_per_sp: 1 }]);
    } finally {
      await db.close();
    }
  });

  it('refuses a factor of 0, a negative one, NaN and Infinity, and a second row', async () => {
    const db = await v15Schema();
    try {
      await applyOne(db, MIGRATION_0009);
      for (const bad of ['0', '-1', "'NaN'", "'Infinity'", "'-Infinity'"]) {
        await expect(
          db.query(`UPDATE delivery_config SET md_per_sp = ${bad}::double precision`),
        ).rejects.toThrow(/delivery_config_md_per_sp_finite|delivery_config_md_per_sp_check/);
      }
      await db.query('UPDATE delivery_config SET md_per_sp = 0.8');
      expect(await db.query('SELECT md_per_sp FROM delivery_config')).toEqual([{ md_per_sp: 0.8 }]);
      await expect(
        db.query('INSERT INTO delivery_config (id, md_per_sp) VALUES (2, 1)'),
      ).rejects.toThrow(/delivery_config_id_check/);
    } finally {
      await db.close();
    }
  });

  it('refuses an empty or untrimmed archived name and the same name twice', async () => {
    const db = await v15Schema();
    try {
      await applyOne(db, MIGRATION_0009);
      const ins = (name: string, seq: number) =>
        db.query('INSERT INTO burn_archive (project_name, seq) VALUES ($1, $2)', [name, seq]);
      for (const bad of ['', ' n', 'n ']) {
        await expect(ins(bad, 0)).rejects.toThrow(/burn_archive_project_name_trimmed/);
      }
      await ins('Lumen', 0);
      await expect(ins('Lumen', 1)).rejects.toThrow(/burn_archive_pkey/);
      await expect(ins('Other', 0)).rejects.toThrow(/burn_archive_seq_key/);
    } finally {
      await db.close();
    }
  });

  it('gives both tables the same columns as db/schema.sql', async () => {
    const chain = await v15Schema();
    const fresh = await connect();
    try {
      await applyOne(chain, MIGRATION_0009);
      await fresh.script(readFileSync(SCHEMA_FILE, 'utf8'));
      for (const table of ['delivery_config', 'burn_archive']) {
        expect(await shape(chain, table)).toEqual(await shape(fresh, table));
      }
      expect(await shape(chain, 'delivery_config')).toEqual([
        { column_name: 'id', data_type: 'integer', is_nullable: 'NO' },
        { column_name: 'md_per_sp', data_type: 'double precision', is_nullable: 'NO' },
      ]);
    } finally {
      await chain.close();
      await fresh.close();
    }
  });
});
