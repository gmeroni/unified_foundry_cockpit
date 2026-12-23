// db/migrations/0007_project_name.sql, run against a store that already holds
// a snapshot -- the only database where the meta step does anything.
//
// What it must do, each of which a plausible version would get wrong:
//
//   * create the project-name list EMPTY. A backfill from the current project
//     names would look helpful and would bless every tranche suffix and
//     near-duplicate the list exists to retire; `migrateV13toV14` and
//     the SQL migration present the same empty list;
//   * move meta.schema_version to 14 without moving the revision, so
//     db/store.ts's StaleSchemaError refuses a tab still running the v13 bundle
//     -- which has no `projectNames` -- before its autosave erases the list;
//   * refuse an empty or untrimmed name, and the same name twice IGNORING CASE,
//     which the slice, the import gate and the wire refuse first;
//   * leave `project` alone: no foreign key from a project's name, because an
//     off-list name is allowed and marked, never refused.
//
// Built from the migration files themselves, not from db/schema.sql, because the
// point is what the chain does to data that was there before it. The last test
// pins the one table and the one index this migration adds against
// db/schema.sql, so a parity failure names them.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, SCHEMA_FILE, type PgDatabase } from '../pg.ts';

const MIGRATION_0007 = '0007_project_name';

async function applyOne(db: PgDatabase, id: string): Promise<void> {
  const found = migrationFiles().find((m) => m.id === id);
  if (!found) throw new Error(`no migration ${id} -- has it been renamed?`);
  await db.script(readFileSync(found.file, 'utf8'));
}

/** A database on the v13 schema: every migration before 0007. */
async function v13Schema(): Promise<PgDatabase> {
  const db = await connect();
  for (const { id } of migrationFiles()) {
    if (id >= MIGRATION_0007) break;
    await applyOne(db, id);
  }
  return db;
}

async function insertV13Rows(db: PgDatabase): Promise<void> {
  await db.query(
    `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
     VALUES (1, 13, 'test', '2026-07-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z', 'Q3.26', 7)`,
  );
  await db.query(
    `INSERT INTO project (id, seq, name, description, ord, created_at, funding_source,
                          descoped, archived)
     VALUES ('p-1', 0, 'Upload Hub - Q4.26', '', 0, '2026-07-01T00:00:00.000Z', 'D&A', false, false)`,
  );
}

const tableShape = (db: PgDatabase): Promise<unknown[]> =>
  db.query(
    `SELECT column_name, data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'project_name' ORDER BY ordinal_position`,
  );

const tableIndexes = (db: PgDatabase): Promise<unknown[]> =>
  db.query(
    `SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'project_name' ORDER BY indexname`,
  );

describe('0007 adds the project-name list to a store that already holds projects', () => {
  it('creates it empty and steps meta to v14 without moving the revision', async () => {
    const db = await v13Schema();
    try {
      await insertV13Rows(db);
      await applyOne(db, MIGRATION_0007);

      expect(await db.query('SELECT * FROM project_name')).toEqual([]);
      // No backfill from the projects: the suffixed name is still just a name.
      expect(await db.query('SELECT name FROM project')).toEqual([{ name: 'Upload Hub - Q4.26' }]);
      const meta = await db.query('SELECT schema_version, revision FROM meta');
      // The revision does not move: no client data changed, only the shape.
      expect(meta).toEqual([{ schema_version: 14, revision: 7 }]);
    } finally {
      await db.close();
    }
  });

  it('is a no-op on meta for a database with no snapshot yet', async () => {
    const db = await v13Schema();
    try {
      await applyOne(db, MIGRATION_0007);
      expect(await db.query('SELECT * FROM meta')).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('refuses an empty or untrimmed name -- project_name_name_trimmed', async () => {
    const db = await v13Schema();
    try {
      await applyOne(db, MIGRATION_0007);
      for (const bad of ['', ' Upload Hub', 'Upload Hub ']) {
        await expect(
          db.query('INSERT INTO project_name (id, seq, name) VALUES ($1, 0, $2)', ['x', bad]),
        ).rejects.toThrow(/project_name_name_trimmed/);
      }
      await db.query("INSERT INTO project_name (id, seq, name) VALUES ('ok', 0, 'Upload Hub')");
    } finally {
      await db.close();
    }
  });

  it('refuses the same name twice ignoring case, and accepts two different names', async () => {
    const db = await v13Schema();
    try {
      await applyOne(db, MIGRATION_0007);
      await db.query(
        `INSERT INTO project_name (id, seq, name) VALUES
           ('a', 0, 'Upload Hub'), ('b', 1, 'Upload Hub Archive')`,
      );
      await expect(
        db.query("INSERT INTO project_name (id, seq, name) VALUES ('c', 2, 'upload HUB')"),
      ).rejects.toThrow(/project_name_name_lower_key/);
    } finally {
      await db.close();
    }
  });

  it('gives project_name the same columns and index as db/schema.sql', async () => {
    const chain = await v13Schema();
    const fresh = await connect();
    try {
      await applyOne(chain, MIGRATION_0007);
      await fresh.script(readFileSync(SCHEMA_FILE, 'utf8'));
      expect(await tableShape(chain)).toEqual(await tableShape(fresh));
      expect(await tableIndexes(chain)).toEqual(await tableIndexes(fresh));
      expect(await tableShape(chain)).toEqual([
        { column_name: 'id', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'seq', data_type: 'integer', is_nullable: 'NO' },
        { column_name: 'name', data_type: 'text', is_nullable: 'NO' },
      ]);
    } finally {
      await chain.close();
      await fresh.close();
    }
  });
});
