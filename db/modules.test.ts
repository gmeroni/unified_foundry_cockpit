// The per-module grant table, against a real Postgres (PGlite).
//
// THE SUBJECT IS "WHAT AN ABSENT OR ODD ROW MEANS". A grant is read on every
// Timelines request, so the tests that matter are the fail-closed ones: no row
// is `none`, an unrecognised stored value is `none`, a hand-typed sub creates
// nothing, and an explicit `none` is kept as a row rather than deleted.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import { ensureAppUser } from './roles.ts';
import {
  isModuleId,
  isModuleLevel,
  listModuleGrants,
  MODULE_LEVELS,
  MODULES,
  moduleAtLeast,
  readModuleLevel,
  setModuleLevel,
} from './modules.ts';

let db: PgDatabase;

beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.query('DELETE FROM app_user');
});

async function user(sub: string): Promise<void> {
  await ensureAppUser(db, sub, `${sub}@example.test`);
}

describe('the vocabulary', () => {
  it('knows exactly one module and three levels, in rank order', () => {
    expect(MODULES).toEqual(['timelines']);
    expect(MODULE_LEVELS).toEqual(['none', 'read', 'write']);
  });

  it('narrows module ids and levels, and refuses everything else', () => {
    expect(isModuleId('timelines')).toBe(true);
    for (const bad of ['Timelines', 'cockpit', '', null, undefined, 1, {}, ['timelines']]) {
      expect(isModuleId(bad)).toBe(false);
    }
    for (const level of MODULE_LEVELS) expect(isModuleLevel(level)).toBe(true);
    for (const bad of ['admin', 'WRITE', '', null, undefined, 0, {}]) {
      expect(isModuleLevel(bad)).toBe(false);
    }
  });

  it('orders none < read < write', () => {
    expect(moduleAtLeast('none', 'none')).toBe(true);
    expect(moduleAtLeast('none', 'read')).toBe(false);
    expect(moduleAtLeast('read', 'read')).toBe(true);
    expect(moduleAtLeast('read', 'write')).toBe(false);
    expect(moduleAtLeast('write', 'read')).toBe(true);
    expect(moduleAtLeast('write', 'write')).toBe(true);
  });

  it('ranks anything unrecognised BELOW none, so it satisfies nothing', () => {
    for (const need of MODULE_LEVELS) {
      expect(moduleAtLeast('superuser', need)).toBe(false);
      expect(moduleAtLeast(undefined, need)).toBe(false);
      expect(moduleAtLeast(null, need)).toBe(false);
    }
  });
});

describe('readModuleLevel', () => {
  it('reads none for a user with no row', async () => {
    await user('auth0|a');
    expect(await readModuleLevel(db, 'auth0|a', 'timelines')).toBe('none');
  });

  it('reads none for a sub that is not a user at all', async () => {
    expect(await readModuleLevel(db, 'auth0|ghost', 'timelines')).toBe('none');
  });

  it('reads back each stored level', async () => {
    await user('auth0|a');
    for (const level of MODULE_LEVELS) {
      await setModuleLevel(db, 'auth0|a', 'timelines', level, 'auth0|admin');
      expect(await readModuleLevel(db, 'auth0|a', 'timelines')).toBe(level);
    }
  });

  it('reads one user s grant and not another s', async () => {
    await user('auth0|a');
    await user('auth0|b');
    await setModuleLevel(db, 'auth0|a', 'timelines', 'write', 'auth0|admin');
    expect(await readModuleLevel(db, 'auth0|b', 'timelines')).toBe('none');
  });

  it('FAILS CLOSED on a stored value it does not recognise', async () => {
    // The CHECK constraint forbids this in production; a database that had
    // drifted must still grant nothing. A private database, so the dropped
    // constraint cannot leak into the other tests.
    const other = await openMemoryDb();
    try {
      await ensureAppUser(other, 'auth0|odd', null);
      await other.query(
        'ALTER TABLE user_module_permission DROP CONSTRAINT user_module_permission_level_known',
      );
      await other.query(
        `INSERT INTO user_module_permission (sub, module, level, updated_at)
         VALUES ('auth0|odd', 'timelines', 'superuser', 'now')`,
      );
      expect(await readModuleLevel(other, 'auth0|odd', 'timelines')).toBe('none');
      expect((await listModuleGrants(other, 'timelines')).has('auth0|odd')).toBe(false);
    } finally {
      await other.close();
    }
  });
});

describe('setModuleLevel', () => {
  it('grants a level and records who and when', async () => {
    await user('auth0|a');
    const change = await setModuleLevel(
      db,
      'auth0|a',
      'timelines',
      'read',
      'auth0|admin',
      '2026-01-02T03:04:05.000Z',
    );
    expect(change).toEqual({ ok: true, level: 'read' });
    const rows = await db.query<{ updated_by: string; updated_at: string }>(
      'SELECT updated_by, updated_at FROM user_module_permission WHERE sub = $1',
      ['auth0|a'],
    );
    expect(rows).toEqual([{ updated_by: 'auth0|admin', updated_at: '2026-01-02T03:04:05.000Z' }]);
  });

  it('upserts: a second change replaces the first and leaves one row', async () => {
    await user('auth0|a');
    await setModuleLevel(db, 'auth0|a', 'timelines', 'read', 'auth0|one');
    await setModuleLevel(db, 'auth0|a', 'timelines', 'write', 'auth0|two');
    const rows = await db.query<{ level: string; updated_by: string }>(
      'SELECT level, updated_by FROM user_module_permission WHERE sub = $1',
      ['auth0|a'],
    );
    expect(rows).toEqual([{ level: 'write', updated_by: 'auth0|two' }]);
  });

  it('STORES none rather than deleting the row', async () => {
    await user('auth0|a');
    await setModuleLevel(db, 'auth0|a', 'timelines', 'write', 'auth0|admin');
    await setModuleLevel(db, 'auth0|a', 'timelines', 'none', 'auth0|admin');
    const rows = await db.query<{ level: string }>(
      'SELECT level FROM user_module_permission WHERE sub = $1',
      ['auth0|a'],
    );
    expect(rows).toEqual([{ level: 'none' }]);
    expect(await readModuleLevel(db, 'auth0|a', 'timelines')).toBe('none');
  });

  it('refuses a sub with no user row, and creates nothing', async () => {
    const change = await setModuleLevel(db, 'auth0|ghost', 'timelines', 'write', 'auth0|admin');
    expect(change).toEqual({ ok: false, reason: 'no-such-user' });
    expect(await db.query('SELECT 1 FROM user_module_permission')).toHaveLength(0);
    expect(await db.query('SELECT 1 FROM app_user')).toHaveLength(0);
  });

  it('throws on a module or level that is not one, before touching the table', async () => {
    await user('auth0|a');
    await expect(
      setModuleLevel(db, 'auth0|a', 'cockpit' as never, 'read', 'auth0|admin'),
    ).rejects.toThrow('not a module');
    await expect(
      setModuleLevel(db, 'auth0|a', 'timelines', 'root' as never, 'auth0|admin'),
    ).rejects.toThrow('not a module level');
    expect(await db.query('SELECT 1 FROM user_module_permission')).toHaveLength(0);
  });

  it('does not touch the cockpit role', async () => {
    await user('auth0|a');
    await setModuleLevel(db, 'auth0|a', 'timelines', 'write', 'auth0|admin');
    const rows = await db.query<{ role: string }>('SELECT role FROM app_user WHERE sub = $1', [
      'auth0|a',
    ]);
    expect(rows[0]?.role).toBe('pending');
  });

  it('is removed with the user (cascade)', async () => {
    await user('auth0|a');
    await setModuleLevel(db, 'auth0|a', 'timelines', 'read', 'auth0|admin');
    await db.query('DELETE FROM app_user WHERE sub = $1', ['auth0|a']);
    expect(await db.query('SELECT 1 FROM user_module_permission')).toHaveLength(0);
  });
});

describe('listModuleGrants', () => {
  it('is empty when nobody has a row', async () => {
    await user('auth0|a');
    expect((await listModuleGrants(db, 'timelines')).size).toBe(0);
  });

  it('maps sub to level, including a stored none, and omits users with no row', async () => {
    await user('auth0|r');
    await user('auth0|w');
    await user('auth0|n');
    await user('auth0|absent');
    await setModuleLevel(db, 'auth0|r', 'timelines', 'read', 'auth0|admin');
    await setModuleLevel(db, 'auth0|w', 'timelines', 'write', 'auth0|admin');
    await setModuleLevel(db, 'auth0|n', 'timelines', 'none', 'auth0|admin');
    const grants = await listModuleGrants(db, 'timelines');
    expect(Object.fromEntries(grants)).toEqual({
      'auth0|r': 'read',
      'auth0|w': 'write',
      'auth0|n': 'none',
    });
    expect(grants.has('auth0|absent')).toBe(false);
  });
});
