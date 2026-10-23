// db/migrations/0005_project_manual_rank.sql, run against a store that already
// holds a snapshot -- the only database where it does anything.
//
// Three things it must do, each of which a plausible version would get wrong:
//
//   * leave every existing project UNRANKED (NULL), which is what
//     `migrateV11toV12` and db/sqliteSource.ts also say. A backfill to 0..n-1
//     would look helpful and would flip every user's default sort to Manual on
//     deploy, ordered by an accident of insertion;
//   * move meta.schema_version to 12, so db/store.ts's StaleSchemaError refuses
//     a tab still running the v11 bundle instead of letting it erase the ranks;
//   * refuse a negative rank, which the wire gate and the import gate refuse too.
//
// Built from the migration files themselves, not from db/schema.sql, because the
// point is what the chain does to data that was there before it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, type PgDatabase } from './pg.ts';

const MIGRATION_0005 = '0005_project_manual_rank';

async function applyOne(db: PgDatabase, id: string): Promise<void> {
  const found = migrationFiles().find((m) => m.id === id);
  if (!found) throw new Error(`no migration ${id} -- has it been renamed?`);
  await db.script(readFileSync(found.file, 'utf8'));
}

/** A database on the v11 schema: every migration before 0005. */
async function v11Schema(): Promise<PgDatabase> {
  const db = await connect();
  for (const { id } of migrationFiles()) {
    if (id >= MIGRATION_0005) break;
    await applyOne(db, id);
  }
  return db;
}

async function insertV11Rows(db: PgDatabase): Promise<void> {
  await db.query(
    `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
     VALUES (1, 11, 'test', '2026-07-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z', 'Q3.26', 4)`,
  );
  for (const [seq, id] of ['p-a', 'p-b'].entries()) {
    await db.query(
      `INSERT INTO project (id, seq, name, description, ord, created_at, funding_source,
                            secondary_source, secondary_pct, descoped, client_estimate, credit_wo, archived)
       VALUES ($1, $2, $1, '', $2, '2026-07-01T00:00:00.000Z', 'D&A', NULL, NULL, false, NULL, NULL, false)`,
      [id, seq],
    );
  }
}

describe('0005 adds manual_rank to a store that already holds projects', () => {
  it('leaves every existing project unranked and steps meta to v12', async () => {
    const db = await v11Schema();
    try {
      await insertV11Rows(db);
      await applyOne(db, MIGRATION_0005);

      expect(await db.query('SELECT id, manual_rank FROM project ORDER BY seq')).toEqual([
        { id: 'p-a', manual_rank: null },
        { id: 'p-b', manual_rank: null },
      ]);
      const meta = await db.query<{ schema_version: number; revision: number }>(
        'SELECT schema_version, revision FROM meta',
      );
      // The revision does not move: no client data changed, only the shape.
      expect(meta).toEqual([{ schema_version: 12, revision: 4 }]);
    } finally {
      await db.close();
    }
  });

  it('refuses a negative rank and accepts zero', async () => {
    const db = await v11Schema();
    try {
      await insertV11Rows(db);
      await applyOne(db, MIGRATION_0005);
      await db.query("UPDATE project SET manual_rank = 0 WHERE id = 'p-a'");
      await expect(
        db.query("UPDATE project SET manual_rank = -1 WHERE id = 'p-b'"),
      ).rejects.toThrow(/check/i);
    } finally {
      await db.close();
    }
  });

  it('is a no-op on meta for a database with no snapshot yet', async () => {
    const db = await v11Schema();
    try {
      await applyOne(db, MIGRATION_0005);
      expect(await db.query('SELECT * FROM meta')).toEqual([]);
    } finally {
      await db.close();
    }
  });
});
