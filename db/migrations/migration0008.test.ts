// db/migrations/0008_plans.sql, run against a store that already holds a
// snapshot -- the only database where the meta step does anything.
//
// What it must do, each of which a plausible version would get wrong:
//
//   * create both tables EMPTY: no plan was ever linked, no file imported;
//   * move meta.schema_version to 15 without moving the revision, so
//     db/store.ts's StaleSchemaError refuses a tab still running the v14 bundle
//     -- which has no `planLinks` -- before its autosave erases the links;
//   * tie a link to its project with ON DELETE CASCADE, and NOT tie `plan_id` to
//     anything: plans live in a JSON payload, so a missing plan is never a 400;
//   * refuse an empty or untrimmed plan id, and the same (project, plan) pair
//     twice, which is the many-to-many key;
//   * refuse a `kind` other than plan / devops, and the same payload hash twice;
//   * leave `source_import` out of the snapshot's CLEAR_ORDER (snapshot.test.ts
//     owns that assertion; the last test here pins the columns and the index).
//
// Built from the migration files themselves, not from db/schema.sql, because the
// point is what the chain does to data that was there before it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, SCHEMA_FILE, type PgDatabase } from '../pg.ts';

const MIGRATION_0008 = '0008_plans';

async function applyOne(db: PgDatabase, id: string): Promise<void> {
  const found = migrationFiles().find((m) => m.id === id);
  if (!found) throw new Error(`no migration ${id} -- has it been renamed?`);
  await db.script(readFileSync(found.file, 'utf8'));
}

/** A database on the v14 schema: every migration before 0008. */
async function v14Schema(): Promise<PgDatabase> {
  const db = await connect();
  for (const { id } of migrationFiles()) {
    if (id >= MIGRATION_0008) break;
    await applyOne(db, id);
  }
  return db;
}

async function insertV14Rows(db: PgDatabase): Promise<void> {
  await db.query(
    `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
     VALUES (1, 14, 'test', '2026-07-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z', 'Q3.26', 9)`,
  );
  await db.query(
    `INSERT INTO project (id, seq, name, description, ord, created_at, funding_source,
                          descoped, archived)
     VALUES ('p-1', 0, 'Upload Hub', '', 0, '2026-07-01T00:00:00.000Z', 'D&A', false, false)`,
  );
}

const shape = (db: PgDatabase, table: string): Promise<unknown[]> =>
  db.query(
    `SELECT column_name, data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
    [table],
  );

const indexes = (db: PgDatabase, table: string): Promise<unknown[]> =>
  db.query(
    `SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = $1 ORDER BY indexname`,
    [table],
  );

async function insertImport(db: PgDatabase, id: string, hash: string, kind = 'plan') {
  return db.query(
    `INSERT INTO source_import (id, kind, imported_at, imported_by, source_label, payload_hash, payload)
     VALUES ($1, $2, '2026-12-17T10:00:00.000Z', NULL, 'f.html', $3, '{"a":1}'::jsonb)`,
    [id, kind, hash],
  );
}

describe('0008 adds plan links and imports to a store that already holds projects', () => {
  it('creates both empty and steps meta to v15 without moving the revision', async () => {
    const db = await v14Schema();
    try {
      await insertV14Rows(db);
      await applyOne(db, MIGRATION_0008);
      expect(await db.query('SELECT * FROM plan_link')).toEqual([]);
      expect(await db.query('SELECT * FROM devops_tag_rule')).toEqual([]);
      expect(await db.query('SELECT * FROM source_import')).toEqual([]);
      expect(await db.query('SELECT schema_version, revision FROM meta')).toEqual([
        { schema_version: 15, revision: 9 },
      ]);
    } finally {
      await db.close();
    }
  });

  it('is a no-op on meta for a database with no snapshot yet', async () => {
    const db = await v14Schema();
    try {
      await applyOne(db, MIGRATION_0008);
      expect(await db.query('SELECT * FROM meta')).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('cascades a link away with its project, and has no foreign key on plan_id', async () => {
    const db = await v14Schema();
    try {
      await insertV14Rows(db);
      await applyOne(db, MIGRATION_0008);
      // Any plan id at all: there is no table for it to point at.
      await db.query(
        "INSERT INTO plan_link (project_id, plan_id, seq) VALUES ('p-1', 'no-such-plan', 0)",
      );
      await expect(
        db.query("INSERT INTO plan_link (project_id, plan_id, seq) VALUES ('ghost', 'x', 1)"),
      ).rejects.toThrow(/foreign key/i);
      await db.query("DELETE FROM project WHERE id = 'p-1'");
      expect(await db.query('SELECT * FROM plan_link')).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('refuses an empty or untrimmed plan id and a repeated pair', async () => {
    const db = await v14Schema();
    try {
      await insertV14Rows(db);
      await applyOne(db, MIGRATION_0008);
      for (const bad of ['', ' p', 'p ']) {
        await expect(
          db.query("INSERT INTO plan_link (project_id, plan_id, seq) VALUES ('p-1', $1, 0)", [bad]),
        ).rejects.toThrow(/plan_link_plan_id_trimmed/);
      }
      await db.query("INSERT INTO plan_link (project_id, plan_id, seq) VALUES ('p-1', 'a', 0)");
      await db.query("INSERT INTO plan_link (project_id, plan_id, seq) VALUES ('p-1', 'b', 1)");
      await expect(
        db.query("INSERT INTO plan_link (project_id, plan_id, seq) VALUES ('p-1', 'a', 2)"),
      ).rejects.toThrow(/plan_link_pkey/);
    } finally {
      await db.close();
    }
  });

  it('refuses a bad tag or name and a repeated tag, and takes NULL as not project work', async () => {
    const db = await v14Schema();
    try {
      await applyOne(db, MIGRATION_0008);
      const ins = (tag: string, name: string | null, seq: number) =>
        db.query('INSERT INTO devops_tag_rule (tag, project_name, seq) VALUES ($1, $2, $3)', [
          tag,
          name,
          seq,
        ]);
      for (const bad of ['', ' t', 't ']) {
        await expect(ins(bad, null, 0)).rejects.toThrow(/devops_tag_rule_tag_trimmed/);
        await expect(ins('t', bad, 0)).rejects.toThrow(/devops_tag_rule_project_name_trimmed/);
      }
      await ins('a', null, 0);
      await ins('b', 'Lumen', 1);
      await expect(ins('a', 'X', 2)).rejects.toThrow(/devops_tag_rule_pkey/);
    } finally {
      await db.close();
    }
  });

  it('refuses an unknown kind and the same payload hash twice', async () => {
    const db = await v14Schema();
    try {
      await applyOne(db, MIGRATION_0008);
      await expect(insertImport(db, 'i0', 'h0', 'spreadsheet')).rejects.toThrow(/kind/);
      await insertImport(db, 'i1', 'h1', 'plan');
      await insertImport(db, 'i2', 'h2', 'devops');
      await expect(insertImport(db, 'i3', 'h1', 'devops')).rejects.toThrow(/payload_hash/);
    } finally {
      await db.close();
    }
  });

  it('gives both tables the same columns and indexes as db/schema.sql', async () => {
    const chain = await v14Schema();
    const fresh = await connect();
    try {
      await applyOne(chain, MIGRATION_0008);
      await fresh.script(readFileSync(SCHEMA_FILE, 'utf8'));
      for (const table of ['plan_link', 'devops_tag_rule', 'source_import']) {
        expect(await shape(chain, table)).toEqual(await shape(fresh, table));
        expect(await indexes(chain, table)).toEqual(await indexes(fresh, table));
      }
      expect(await shape(chain, 'source_import')).toEqual([
        { column_name: 'id', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'kind', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'imported_at', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'imported_by', data_type: 'text', is_nullable: 'YES' },
        { column_name: 'source_label', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'payload_hash', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'payload', data_type: 'jsonb', is_nullable: 'NO' },
      ]);
      const names = (await indexes(chain, 'source_import')).map(
        (r) => (r as { indexname: string }).indexname,
      );
      expect(names).toContain('source_import_kind_imported_at_idx');
    } finally {
      await chain.close();
      await fresh.close();
    }
  });
});
