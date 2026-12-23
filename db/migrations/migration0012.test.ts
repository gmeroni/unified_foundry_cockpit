// db/migrations/0012_page_access.sql, run against a store that already holds
// users with roles and Timelines grants -- the database production has.
//
// What it must do, each of which a plausible version would get wrong:
//
//   * give every viewer and editor the six pages they could open (the five
//     Financials pages and Delivery Monitor), at view or edit by role;
//   * give a Timelines reader Project Planning view, and a writer Project
//     Planning edit plus Planning settings edit (People was writers-only);
//   * give `pending` and `admin` nothing: one had nothing, the other has all;
//   * leave app_user.role and user_module_permission exactly as they were,
//     because a preview migrates production while production still reads them;
//   * be repeatable: BACKFILL_STATEMENTS are the migration's own, and running
//     them again adds what is missing and overwrites nothing.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, type PgDatabase } from '../pg.ts';
import {
  BACKFILL_STATEMENTS,
  backfillPageGrants,
  readPageGrants,
  setPageLevel,
} from '../pageAccess.ts';

const MIGRATION_0012 = '0012_page_access';

function migrationText(id: string): string {
  const found = migrationFiles().find((m) => m.id === id);
  if (!found) throw new Error(`no migration ${id} -- has it been renamed?`);
  return readFileSync(found.file, 'utf8');
}

async function before0012(): Promise<PgDatabase> {
  const db = await connect();
  for (const { id } of migrationFiles()) {
    if (id >= MIGRATION_0012) break;
    await db.script(migrationText(id));
  }
  return db;
}

const T = '2026-07-01T00:00:00.000Z';

async function seed(db: PgDatabase): Promise<void> {
  for (const [sub, role] of [
    ['auth0|admin', 'admin'],
    ['auth0|viewer', 'viewer'],
    ['auth0|editor', 'editor'],
    ['auth0|pending', 'pending'],
    ['auth0|tl-reader', 'pending'],
    ['auth0|tl-writer-viewer', 'viewer'],
  ]) {
    await db.query(
      `INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, NULL, $2, $3, $3)`,
      [sub, role, T],
    );
  }
  for (const [sub, level] of [
    ['auth0|tl-reader', 'read'],
    ['auth0|tl-writer-viewer', 'write'],
    ['auth0|admin', 'write'],
    ['auth0|editor', 'none'],
  ]) {
    await db.query(
      `INSERT INTO user_module_permission (sub, module, level, updated_at, updated_by)
       VALUES ($1, 'timelines', $2, $3, 'auth0|admin')`,
      [sub, level, T],
    );
  }
}

const rowsOf = (db: PgDatabase) =>
  db.query<{ sub: string; page: string; level: string }>(
    'SELECT sub, page, level FROM user_page_access ORDER BY sub, page',
  );

describe('0012 backfills per-page grants from the roles and Timelines levels', () => {
  it('gives each person the pages they could open, and admins and pending nothing', async () => {
    const db = await before0012();
    try {
      await seed(db);
      await db.script(migrationText(MIGRATION_0012));

      const g = (sub: string) => readPageGrants(db, sub);
      expect(await g('auth0|viewer')).toEqual({
        team: 'view',
        estimates: 'view',
        roadmap: 'view',
        contracting: 'view',
        financials_settings: 'view',
        delivery_monitor: 'view',
        project_planning: 'none',
        planning_settings: 'none',
      });
      expect(await g('auth0|editor')).toEqual({
        team: 'edit',
        estimates: 'edit',
        roadmap: 'view',
        contracting: 'edit',
        financials_settings: 'edit',
        delivery_monitor: 'edit',
        project_planning: 'none',
        planning_settings: 'none',
      });
      expect(await g('auth0|tl-reader')).toMatchObject({
        team: 'none',
        delivery_monitor: 'none',
        project_planning: 'view',
        planning_settings: 'none',
      });
      expect(await g('auth0|tl-writer-viewer')).toMatchObject({
        team: 'view',
        project_planning: 'edit',
        planning_settings: 'edit',
      });

      const subs = new Set((await rowsOf(db)).map((r) => r.sub));
      expect(subs.has('auth0|admin')).toBe(false);
      expect(subs.has('auth0|pending')).toBe(false);
    } finally {
      await db.close();
    }
  });

  it('leaves the role and the module grants as they were', async () => {
    const db = await before0012();
    try {
      await seed(db);
      const roles = await db.query('SELECT sub, role FROM app_user ORDER BY sub');
      const modules = await db.query('SELECT * FROM user_module_permission ORDER BY sub');
      await db.script(migrationText(MIGRATION_0012));
      expect(await db.query('SELECT sub, role FROM app_user ORDER BY sub')).toEqual(roles);
      expect(await db.query('SELECT * FROM user_module_permission ORDER BY sub')).toEqual(modules);
    } finally {
      await db.close();
    }
  });

  it('refuses an unknown page or level, and cascades grants away with their user', async () => {
    const db = await before0012();
    try {
      await seed(db);
      await db.script(migrationText(MIGRATION_0012));
      const insert = (page: string, level: string) =>
        db.query(
          `INSERT INTO user_page_access (sub, page, level, updated_at) VALUES ('auth0|pending', $1, $2, $3)`,
          [page, level, T],
        );
      await expect(insert('admin', 'view')).rejects.toThrow();
      await expect(insert('team', 'write')).rejects.toThrow();
      await db.query(`DELETE FROM app_user WHERE sub = 'auth0|viewer'`);
      expect((await rowsOf(db)).some((r) => r.sub === 'auth0|viewer')).toBe(false);
    } finally {
      await db.close();
    }
  });

  it('BACKFILL_STATEMENTS are the migration own, and re-running them overwrites nothing', async () => {
    const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
    const text = squash(migrationText(MIGRATION_0012));
    for (const sql of BACKFILL_STATEMENTS) expect(text).toContain(squash(sql));

    const db = await before0012();
    try {
      await seed(db);
      await db.script(migrationText(MIGRATION_0012));
      const before = await rowsOf(db);
      // An admin narrows a grant after the deploy; the old code promotes somebody.
      await setPageLevel(db, 'auth0|viewer', 'team', 'none', 'auth0|admin');
      await db.query(`UPDATE app_user SET role = 'editor' WHERE sub = 'auth0|pending'`);
      const n = await backfillPageGrants(db);
      expect(n).toBe(before.length + 6);
      expect((await readPageGrants(db, 'auth0|viewer')).team).toBe('none');
      expect((await readPageGrants(db, 'auth0|pending')).estimates).toBe('edit');
    } finally {
      await db.close();
    }
  });
});
