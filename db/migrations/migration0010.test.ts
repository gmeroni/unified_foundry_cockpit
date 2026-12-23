// db/migrations/0010_module_permission.sql, run against a store that already
// holds users -- the database production has.
//
// What it must do, each of which a plausible version would get wrong:
//
//   * create user_module_permission EMPTY: nobody is granted anything by a
//     deploy, so Timelines is invisible to everyone but admins until an admin
//     says otherwise;
//   * tie a grant to its user with ON DELETE CASCADE (deleting an identity takes
//     its grants), which is safe only because app_user is outside CLEAR_ORDER;
//   * refuse an unknown module or level, and a second row for the same
//     (sub, module) -- one level per user per module;
//   * leave the snapshot alone: no meta step, no schema_version change.
//
// Built from the migration files themselves, not from db/schema.sql, because the
// point is what the chain does to data that was there before it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, type PgDatabase } from '../pg.ts';

const MIGRATION_0010 = '0010_module_permission';

async function applyOne(db: PgDatabase, id: string): Promise<void> {
  const found = migrationFiles().find((m) => m.id === id);
  if (!found) throw new Error(`no migration ${id} -- has it been renamed?`);
  await db.script(readFileSync(found.file, 'utf8'));
}

/** Every migration before 0010. */
async function before0010(): Promise<PgDatabase> {
  const db = await connect();
  for (const { id } of migrationFiles()) {
    if (id >= MIGRATION_0010) break;
    await applyOne(db, id);
  }
  return db;
}

async function insertUsers(db: PgDatabase): Promise<void> {
  await db.query(
    `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
     VALUES (1, 16, 'test', '2026-07-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z', 'Q3.26', 4)`,
  );
  for (const [sub, role] of [
    ['auth0|admin', 'admin'],
    ['auth0|viewer', 'viewer'],
    ['auth0|pending', 'pending'],
  ]) {
    await db.query(
      `INSERT INTO app_user (sub, email, role, created_at, updated_at)
       VALUES ($1, NULL, $2, '2026-07-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z')`,
      [sub, role],
    );
  }
}

const grant = (db: PgDatabase, sub: string, module: string, level: string) =>
  db.query(
    `INSERT INTO user_module_permission (sub, module, level, updated_at, updated_by)
     VALUES ($1, $2, $3, '2026-12-18T20:00:00.000Z', 'auth0|admin')`,
    [sub, module, level],
  );

describe('0010 adds per-module grants to a store that already holds users', () => {
  it('creates the table empty and leaves meta exactly as it was', async () => {
    const db = await before0010();
    try {
      await insertUsers(db);
      await applyOne(db, MIGRATION_0010);
      expect(await db.query('SELECT * FROM user_module_permission')).toEqual([]);
      expect(await db.query('SELECT schema_version, revision FROM meta')).toEqual([
        { schema_version: 16, revision: 4 },
      ]);
    } finally {
      await db.close();
    }
  });

  it('cascades grants away with their user and refuses a grant for nobody', async () => {
    const db = await before0010();
    try {
      await insertUsers(db);
      await applyOne(db, MIGRATION_0010);
      await grant(db, 'auth0|pending', 'timelines', 'write');
      await expect(grant(db, 'auth0|ghost', 'timelines', 'read')).rejects.toThrow(/foreign key/i);
      await db.query("DELETE FROM app_user WHERE sub = 'auth0|pending'");
      expect(await db.query('SELECT * FROM user_module_permission')).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('refuses an unknown module, an unknown level and a second row for the same pair', async () => {
    const db = await before0010();
    try {
      await insertUsers(db);
      await applyOne(db, MIGRATION_0010);
      await expect(grant(db, 'auth0|viewer', 'billing', 'read')).rejects.toThrow(/check/i);
      await expect(grant(db, 'auth0|viewer', 'timelines', 'owner')).rejects.toThrow(/check/i);
      await grant(db, 'auth0|viewer', 'timelines', 'none');
      await expect(grant(db, 'auth0|viewer', 'timelines', 'read')).rejects.toThrow(
        /duplicate|unique/i,
      );
    } finally {
      await db.close();
    }
  });

  it('pins the columns', async () => {
    const db = await before0010();
    try {
      await applyOne(db, MIGRATION_0010);
      expect(
        await db.query(
          `SELECT column_name, data_type, is_nullable FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'user_module_permission'
            ORDER BY ordinal_position`,
        ),
      ).toEqual([
        { column_name: 'sub', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'module', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'level', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'updated_at', data_type: 'text', is_nullable: 'NO' },
        { column_name: 'updated_by', data_type: 'text', is_nullable: 'YES' },
      ]);
    } finally {
      await db.close();
    }
  });
});
