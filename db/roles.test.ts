// The role table, against a real Postgres.
//
// AGAINST PGLITE AND NOT A MOCK, for the reason every other db/ test is: the
// interesting behaviour here IS the SQL. `ON CONFLICT (sub) DO UPDATE SET email`
// not touching `role` is the single most important line in db/roles.ts, and a
// fake `Queryable` would have to reimplement it to be able to test it.
//
// THE SUBJECT IS "WHAT SURVIVES". A role is written once and read on every
// request, so almost every test below is about something NOT changing: a role
// surviving a second sign-in, a permission surviving an autosave, the last
// admin surviving a demotion.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import {
  atLeast,
  countAdmins,
  DEFAULT_ROLE,
  ensureAppUser,
  isRole,
  listAppUsers,
  rankOf,
  ROLES,
  setAppUserRole,
} from './roles.ts';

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

describe('the ordering', () => {
  it('ranks viewer below editor below admin', () => {
    expect(rankOf('viewer')).toBeLessThan(rankOf('editor'));
    expect(rankOf('editor')).toBeLessThan(rankOf('admin'));
  });

  it('ranks anything unrecognised BELOW viewer, so it satisfies nothing', () => {
    // The fail-closed direction. A role column that somehow held `superuser`
    // must grant less than a viewer, not more than an admin -- and the tempting
    // implementation, `ROLES.indexOf(role)` with no guard, returns -1 here too,
    // so this is really pinning that nothing later "helpfully" clamps it to 0.
    for (const value of ['superuser', 'root', '', 'ADMIN', 'Admin', null, undefined, 0, {}]) {
      expect(rankOf(value), JSON.stringify(value)).toBeLessThan(rankOf('viewer'));
      expect(atLeast(value, 'viewer'), JSON.stringify(value)).toBe(false);
    }
  });

  it('is reflexive: every role meets its own requirement', () => {
    for (const role of ROLES) expect(atLeast(role, role), role).toBe(true);
  });

  it('does not let a viewer meet an editor requirement', () => {
    expect(atLeast('viewer', 'editor')).toBe(false);
    expect(atLeast('viewer', 'admin')).toBe(false);
    expect(atLeast('editor', 'admin')).toBe(false);
  });

  it('lets an admin meet every requirement', () => {
    for (const role of ROLES) expect(atLeast('admin', role), role).toBe(true);
  });

  it('recognises exactly the three roles and nothing case-folded', () => {
    for (const role of ROLES) expect(isRole(role), role).toBe(true);
    for (const value of ['Admin', 'ADMIN', 'admin ', ' admin', 'adm', 'owner']) {
      expect(isRole(value), JSON.stringify(value)).toBe(false);
    }
  });
});

describe('ensureAppUser', () => {
  it('creates a first-time user as a viewer', async () => {
    const user = await ensureAppUser(db, 'auth0|new', 'new@example.test');
    expect(user.role).toBe(DEFAULT_ROLE);
    expect(user.role).toBe('viewer');
    expect(user.sub).toBe('auth0|new');
    expect(user.email).toBe('new@example.test');
    expect(user.updatedBy).toBeNull();
  });

  it('DOES NOT reset the role on a later sign-in', async () => {
    // THE MOST IMPORTANT TEST IN THIS FILE. `ensureAppUser` runs on every
    // request that reaches a gated page, so an upsert that wrote `role` in its
    // conflict branch would demote every admin to viewer on their next click --
    // and it would look like the admin panel losing its own permissions.
    await ensureAppUser(db, 'auth0|a', 'a@example.test');
    await setAppUserRole(db, 'auth0|a', 'admin', 'auth0|root');

    const again = await ensureAppUser(db, 'auth0|a', 'a@example.test');
    expect(again.role).toBe('admin');
  });

  it('refreshes the email, which is the only thing the conflict path writes', async () => {
    await ensureAppUser(db, 'auth0|a', 'old@example.test');
    const again = await ensureAppUser(db, 'auth0|a', 'new@example.test');
    expect(again.email).toBe('new@example.test');
  });

  it('leaves updated_at alone on a sign-in, so it still means "role changed"', async () => {
    // Bumping it here would turn the admin panel's one timestamp into a
    // last-seen value that reads like an authorisation change.
    const created = await ensureAppUser(db, 'auth0|a', 'a@example.test', '2026-01-01T00:00:00.000Z');
    const again = await ensureAppUser(db, 'auth0|a', 'a@example.test', '2026-06-01T00:00:00.000Z');
    expect(again.updatedAt).toBe(created.updatedAt);
    expect(again.createdAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('accepts a user with no email', async () => {
    // A passkey user need not have a verified email, and nothing in the
    // authorisation path may depend on one being present.
    const user = await ensureAppUser(db, 'auth0|noemail', null);
    expect(user.email).toBeNull();
    expect(user.role).toBe('viewer');
  });

  it('is safe to run concurrently for the same sub', async () => {
    // Two cold serverless invocations for the same person arrive together often
    // enough to matter. A check-then-insert loses this race on the primary key;
    // the upsert does not, and both callers get a row.
    const results = await Promise.all([
      ensureAppUser(db, 'auth0|race', 'race@example.test'),
      ensureAppUser(db, 'auth0|race', 'race@example.test'),
      ensureAppUser(db, 'auth0|race', 'race@example.test'),
    ]);
    for (const user of results) expect(user.sub).toBe('auth0|race');
    expect(await listAppUsers(db)).toHaveLength(1);
  });
});

describe('setAppUserRole', () => {
  it('changes the role and records who did it', async () => {
    await ensureAppUser(db, 'auth0|a', 'a@example.test');
    const updated = await setAppUserRole(db, 'auth0|a', 'editor', 'auth0|admin');
    expect(updated?.role).toBe('editor');
    expect(updated?.updatedBy).toBe('auth0|admin');
  });

  it('answers null for a sub that does not exist, and CREATES NOTHING', async () => {
    // An admin panel that upserts would grant a role to a person who has never
    // signed in -- and to a typo. The second assertion is the one that matters.
    expect(await setAppUserRole(db, 'auth0|ghost', 'admin', 'auth0|admin')).toBeNull();
    expect(await listAppUsers(db)).toHaveLength(0);
  });

  it('is refused by the storage engine for a role outside the three', async () => {
    // The CHECK constraint, exercised rather than assumed. `db/roles.ts` guards
    // in TypeScript too, so this reaches SQL only through a cast -- which is
    // exactly the shape a future caller written in JavaScript would have.
    await ensureAppUser(db, 'auth0|a', 'a@example.test');
    await expect(
      db.query(`UPDATE app_user SET role = 'superuser' WHERE sub = 'auth0|a'`),
    ).rejects.toThrow();
  });

  it('refuses an unknown role before it reaches SQL', async () => {
    await ensureAppUser(db, 'auth0|a', 'a@example.test');
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the point
      // of the test is a value the type system would have refused, arriving
      // from a caller that has none.
      setAppUserRole(db, 'auth0|a', 'superuser' as any, 'auth0|admin'),
    ).rejects.toThrow();
  });
});

describe('countAdmins', () => {
  it('counts nothing on an empty table', async () => {
    expect(await countAdmins(db)).toBe(0);
  });

  it('returns a NUMBER, not the string a bigint arrives as', async () => {
    // `count(*)` is bigint. node-postgres returns it as a string to avoid
    // losing precision past 2^53; PGlite returns a number. A `=== 1` against
    // `'1'` is false, so the guard that stops the last admin being demoted
    // would silently never fire on Neon while passing here.
    await ensureAppUser(db, 'auth0|a', null);
    await setAppUserRole(db, 'auth0|a', 'admin', 'auth0|a');
    const n = await countAdmins(db);
    expect(typeof n).toBe('number');
    expect(n).toBe(1);
  });

  it('does not count editors or viewers', async () => {
    await ensureAppUser(db, 'auth0|v', null);
    await ensureAppUser(db, 'auth0|e', null);
    await setAppUserRole(db, 'auth0|e', 'editor', 'auth0|root');
    expect(await countAdmins(db)).toBe(0);
  });
});

describe('listAppUsers', () => {
  it('returns every user, oldest first', async () => {
    await ensureAppUser(db, 'auth0|b', null, '2026-02-01T00:00:00.000Z');
    await ensureAppUser(db, 'auth0|a', null, '2026-01-01T00:00:00.000Z');
    expect((await listAppUsers(db)).map((u) => u.sub)).toEqual(['auth0|a', 'auth0|b']);
  });

  it('narrows a role the database should not have been able to hold', async () => {
    // `role as Role` would let a value written by something other than this
    // module through into an `atLeast` comparison. The CHECK makes that hard,
    // and dropping the CHECK is one migration -- so the read side narrows too,
    // and narrows DOWNWARDS.
    await ensureAppUser(db, 'auth0|a', null);
    await db.query(`ALTER TABLE app_user DROP CONSTRAINT app_user_role_check`);
    await db.query(`UPDATE app_user SET role = 'superuser' WHERE sub = 'auth0|a'`);
    try {
      const [user] = await listAppUsers(db);
      expect(user?.role).toBe('viewer');
    } finally {
      // The row has to go BEFORE the constraint comes back: `ADD CONSTRAINT`
      // validates existing rows, so restoring it over the value this test
      // planted would fail and take the rest of the file with it.
      await db.query('DELETE FROM app_user');
      await db.query(
        `ALTER TABLE app_user ADD CONSTRAINT app_user_role_check CHECK (role IN ('admin', 'editor', 'viewer'))`,
      );
    }
  });
});
