// The role table, against a real Postgres.
//
// AGAINST PGLITE AND NOT A MOCK, for the reason every other db/ test is: the
// interesting behaviour here IS the SQL. `ON CONFLICT (sub) DO UPDATE` not
// touching `role` or `revoked_at` is the pair of most important lines in
// db/roles.ts, and a fake `Queryable` would have to reimplement them to be able
// to test them.
//
// THE SUBJECT IS "WHAT SURVIVES". A role is written once and read on every
// request, so most of what follows is about something NOT changing: a role
// surviving a second sign-in, a revocation surviving a sign-out-and-back-in, a
// permission surviving an autosave, the last admin surviving a demotion.
//
// AND ONE THING THAT MUST NOT SURVIVE: a first sign-in must not arrive holding
// read access. `a brand-new sign-in can read nothing` is the test that says the
// phase worked.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import {
  atLeast,
  bootstrapSubFromEnv,
  countAdmins,
  DEFAULT_ROLE,
  deleteAppUser,
  ensureAppUser,
  isRevoked,
  isRole,
  keySpaceOf,
  listAppUsers,
  rankOf,
  readAppUser,
  ROLES,
  setAppUserRevoked,
  setAppUserRole,
  wouldRemoveLastAdmin,
  type Role,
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

/** An admin, the short way. Every guard test needs at least one. */
async function admin(sub: string, bootstrapSub: string | null = null): Promise<void> {
  await ensureAppUser(db, sub, null, { bootstrapSub });
  if (bootstrapSub !== sub) {
    const change = await setAppUserRole(db, sub, 'admin', 'auth0|root');
    expect(change.ok, `could not make ${sub} an admin`).toBe(true);
  }
}

describe('the ordering', () => {
  it('ranks pending below viewer below editor below admin', () => {
    expect(rankOf('pending')).toBeLessThan(rankOf('viewer'));
    expect(rankOf('viewer')).toBeLessThan(rankOf('editor'));
    expect(rankOf('editor')).toBeLessThan(rankOf('admin'));
  });

  it('PENDING SATISFIES NOTHING -- not even the weakest requirement', () => {
    // The single sentence this whole phase turns on. `viewer` is the weakest
    // thing any surface in the app requires, and `pending` must not meet it.
    expect(atLeast('pending', 'viewer')).toBe(false);
    expect(atLeast('pending', 'editor')).toBe(false);
    expect(atLeast('pending', 'admin')).toBe(false);
  });

  it('ranks anything unrecognised BELOW pending, so it satisfies nothing', () => {
    // The fail-closed direction. A role column that somehow held `superuser`
    // must grant less than a pending user, not more than an admin -- and the
    // tempting implementation, `ROLES.indexOf(role)` with no guard, returns -1
    // here too, so this really pins that nothing later "helpfully" clamps it.
    for (const value of ['superuser', 'root', '', 'ADMIN', 'Admin', null, undefined, 0, {}]) {
      expect(rankOf(value), JSON.stringify(value)).toBeLessThan(rankOf('pending'));
      expect(atLeast(value, 'viewer'), JSON.stringify(value)).toBe(false);
    }
  });

  it('is reflexive for every role that can be required', () => {
    for (const role of ['viewer', 'editor', 'admin'] as const) {
      expect(atLeast(role, role), role).toBe(true);
    }
  });

  it('does not let a weaker role meet a stronger requirement', () => {
    expect(atLeast('viewer', 'editor')).toBe(false);
    expect(atLeast('viewer', 'admin')).toBe(false);
    expect(atLeast('editor', 'admin')).toBe(false);
  });

  it('lets an admin meet every requirement', () => {
    for (const role of ['viewer', 'editor', 'admin'] as const) {
      expect(atLeast('admin', role), role).toBe(true);
    }
  });

  it('recognises exactly the four roles and nothing case-folded', () => {
    for (const role of ROLES) expect(isRole(role), role).toBe(true);
    for (const value of ['Admin', 'ADMIN', 'admin ', ' admin', 'adm', 'owner', 'Pending']) {
      expect(isRole(value), JSON.stringify(value)).toBe(false);
    }
  });
});

describe('ensureAppUser', () => {
  it('A BRAND-NEW SIGN-IN CAN READ NOTHING', async () => {
    // THE TEST THAT SAYS THE PHASE WORKED. Registration is open and production
    // is a public URL, so this is the exact path a stranger takes: Auth0 admits
    // them, `ensureAppUser` creates their row, and the row must not permit a
    // single byte of the client dataset.
    const user = await ensureAppUser(db, 'auth0|stranger', 'stranger@example.test');
    expect(user.role).toBe('pending');
    expect(user.role).toBe(DEFAULT_ROLE);
    expect(atLeast(user.role, 'viewer')).toBe(false);
  });

  it('records the identity and leaves updated_by null', async () => {
    const user = await ensureAppUser(db, 'auth0|new', 'new@example.test');
    expect(user.sub).toBe('auth0|new');
    expect(user.email).toBe('new@example.test');
    expect(user.updatedBy).toBeNull();
    expect(user.revokedAt).toBeNull();
  });

  it('DOES NOT reset the role on a later sign-in', async () => {
    // `ensureAppUser` runs on every request that reaches a gated page, so an
    // upsert that wrote `role` in its conflict branch would demote every admin
    // to `pending` on their next click -- and it would look like the admin
    // panel losing its own permissions.
    await ensureAppUser(db, 'auth0|a', 'a@example.test');
    await setAppUserRole(db, 'auth0|a', 'admin', 'auth0|root');

    const again = await ensureAppUser(db, 'auth0|a', 'a@example.test');
    expect(again.role).toBe('admin');
  });

  it('DOES NOT clear a revocation on a later sign-in', async () => {
    // Otherwise "sign out and back in" is the way around being revoked, and the
    // panel's revoke button means nothing.
    await admin('auth0|keeper');
    await ensureAppUser(db, 'auth0|gone', null);
    await setAppUserRole(db, 'auth0|gone', 'editor', 'auth0|keeper');
    await setAppUserRevoked(db, 'auth0|gone', true, 'auth0|keeper');

    const again = await ensureAppUser(db, 'auth0|gone', null);
    expect(again.revokedAt).not.toBeNull();
    expect(isRevoked(again)).toBe(true);
    // And the role is preserved, so restoring them puts them back where they
    // were rather than at `pending`.
    expect(again.role).toBe('editor');
  });

  it('refreshes the email and stamps last_seen_at, which is all the conflict path writes', async () => {
    const first = await ensureAppUser(db, 'auth0|a', 'old@example.test', {
      now: '2026-01-01T00:00:00.000Z',
    });
    expect(first.lastSeenAt).toBe('2026-01-01T00:00:00.000Z');

    const again = await ensureAppUser(db, 'auth0|a', 'new@example.test', {
      now: '2026-06-01T00:00:00.000Z',
    });
    expect(again.email).toBe('new@example.test');
    expect(again.lastSeenAt).toBe('2026-06-01T00:00:00.000Z');
  });

  it('leaves updated_at alone on a sign-in, so it still means "role changed"', async () => {
    // Bumping it here would turn the admin panel's authorisation timestamp into
    // a last-seen value that reads like a permission change. `last_seen_at` is
    // the column for "last used the cockpit", and the test above pins it.
    const created = await ensureAppUser(db, 'auth0|a', 'a@example.test', {
      now: '2026-01-01T00:00:00.000Z',
    });
    const again = await ensureAppUser(db, 'auth0|a', 'a@example.test', {
      now: '2026-06-01T00:00:00.000Z',
    });
    expect(again.updatedAt).toBe(created.updatedAt);
    expect(again.createdAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('does not CLOBBER a known email when a later token omits the claim', async () => {
    // `email = EXCLUDED.email` would write NULL over a stored address the
    // moment one ID token arrived without the claim -- which Auth0 does not
    // promise to include, and which nothing here may depend on. The panel
    // labels on `sub` now, so the address is a hint rather than an identity,
    // and a hint that silently disappears is worse than one that persists.
    await ensureAppUser(db, 'auth0|a', 'a@example.test');
    const again = await ensureAppUser(db, 'auth0|a', null);
    expect(again.email).toBe('a@example.test');

    // ...and a real address still replaces an older one.
    const renamed = await ensureAppUser(db, 'auth0|a', 'b@example.test');
    expect(renamed.email).toBe('b@example.test');
  });

  it('accepts a user with no email', async () => {
    // A passkey user need not have a verified email, and nothing in the
    // authorisation path may depend on one being present.
    const user = await ensureAppUser(db, 'auth0|noemail', null);
    expect(user.email).toBeNull();
    expect(user.role).toBe('pending');
  });

  it('is safe to run concurrently for the same sub', async () => {
    // Two cold serverless invocations for the same person arrive together often
    // enough to matter. A check-then-insert loses this race on the primary key;
    // the upsert does not, and all three callers get a row.
    const results = await Promise.all([
      ensureAppUser(db, 'auth0|race', 'race@example.test'),
      ensureAppUser(db, 'auth0|race', 'race@example.test'),
      ensureAppUser(db, 'auth0|race', 'race@example.test'),
    ]);
    for (const user of results) expect(user.sub).toBe('auth0|race');
    expect(await listAppUsers(db)).toHaveLength(1);
  });
});

describe('the bootstrap admin', () => {
  it('makes exactly the named sub an admin at creation', async () => {
    const boss = await ensureAppUser(db, 'auth0|boss', null, { bootstrapSub: 'auth0|boss' });
    expect(boss.role).toBe('admin');

    const other = await ensureAppUser(db, 'auth0|other', null, { bootstrapSub: 'auth0|boss' });
    expect(other.role).toBe('pending');
  });

  it('grants admin to NOBODY when it is unset', async () => {
    // The documented failure mode, pinned: an unset variable is a deployment
    // with no administrator, which is a locked door rather than an open one.
    const user = await ensureAppUser(db, 'auth0|first', null, { bootstrapSub: null });
    expect(user.role).toBe('pending');
    expect(await countAdmins(db)).toBe(0);
  });

  it('grants admin to NOBODY when it names an identity that never signs in', async () => {
    // A typo behaves exactly like unset, because the value is only ever
    // compared for equality against a `sub` Auth0 minted.
    const user = await ensureAppUser(db, 'auth0|real', null, { bootstrapSub: 'auth0|typoo' });
    expect(user.role).toBe('pending');
    expect(await countAdmins(db)).toBe(0);
  });

  it('CANNOT re-promote an admin who was deliberately demoted', async () => {
    // "Checked at row creation" has to be a property of the statement, not of a
    // comment. If the bootstrap were applied on every sign-in, the demotion
    // below would be undone by the next request the boss made -- silently, and
    // only on the deployment where the variable happens to be set.
    const boss = await ensureAppUser(db, 'auth0|boss', null, { bootstrapSub: 'auth0|boss' });
    expect(boss.role).toBe('admin');
    await admin('auth0|other');
    const demoted = await setAppUserRole(db, 'auth0|boss', 'viewer', 'auth0|other');
    expect(demoted.ok).toBe(true);

    const again = await ensureAppUser(db, 'auth0|boss', null, { bootstrapSub: 'auth0|boss' });
    expect(again.role).toBe('viewer');
  });

  it('CANNOT un-revoke the bootstrap identity', async () => {
    await ensureAppUser(db, 'auth0|boss', null, { bootstrapSub: 'auth0|boss' });
    await admin('auth0|other');
    await setAppUserRevoked(db, 'auth0|boss', true, 'auth0|other');

    const again = await ensureAppUser(db, 'auth0|boss', null, { bootstrapSub: 'auth0|boss' });
    expect(again.revokedAt).not.toBeNull();
  });

  it('does NOT re-create a deleted bootstrap admin as an admin', async () => {
    // Deleting the Auth0 user does not end the app's own session cookie, so
    // the deleted person's next request runs the INSERT branch again. Once the
    // key space has an admin, the bootstrap has done its job.
    await ensureAppUser(db, 'auth0|boss', null, { bootstrapSub: 'auth0|boss' });
    await admin('auth0|other');
    expect((await deleteAppUser(db, 'auth0|boss')).ok).toBe(true);

    const again = await ensureAppUser(db, 'auth0|boss', null, { bootstrapSub: 'auth0|boss' });
    expect(again.role).toBe('pending');
  });

  it('does not bootstrap while only a REVOKED admin exists', async () => {
    await ensureAppUser(db, 'auth0|boss', null, { bootstrapSub: 'auth0|boss' });
    await admin('auth0|other');
    await setAppUserRevoked(db, 'auth0|other', true, 'auth0|boss');
    await db.query(`DELETE FROM app_user WHERE sub = 'auth0|boss'`);

    const again = await ensureAppUser(db, 'auth0|boss', null, { bootstrapSub: 'auth0|boss' });
    expect(again.role).toBe('pending');
  });

  it("bootstraps a preview tenant's first admin whatever production holds", async () => {
    await admin('auth0|prod-admin');
    const key = 'dev-x.eu.auth0.com|auth0|first';
    const first = await ensureAppUser(db, key, null, { bootstrapSub: key });
    expect(first.role).toBe('admin');
  });

  it('reads the environment, and treats blank and whitespace as unset', () => {
    const original = process.env.COCKPIT_BOOTSTRAP_SUB;
    try {
      delete process.env.COCKPIT_BOOTSTRAP_SUB;
      expect(bootstrapSubFromEnv()).toBeNull();
      process.env.COCKPIT_BOOTSTRAP_SUB = '';
      expect(bootstrapSubFromEnv()).toBeNull();
      process.env.COCKPIT_BOOTSTRAP_SUB = '   ';
      // A `sub` of `''` would be compared against every incoming `sub`, which
      // is a meaningless comparison rather than a false one.
      expect(bootstrapSubFromEnv()).toBeNull();
      process.env.COCKPIT_BOOTSTRAP_SUB = '  auth0|boss  ';
      expect(bootstrapSubFromEnv()).toBe('auth0|boss');
    } finally {
      if (original === undefined) delete process.env.COCKPIT_BOOTSTRAP_SUB;
      else process.env.COCKPIT_BOOTSTRAP_SUB = original;
    }
  });
});

describe('setAppUserRole', () => {
  it('changes the role and records who did it', async () => {
    await admin('auth0|boss');
    await ensureAppUser(db, 'auth0|a', 'a@example.test');
    const change = await setAppUserRole(db, 'auth0|a', 'editor', 'auth0|boss');
    expect(change.ok).toBe(true);
    if (!change.ok) throw new Error('unreachable');
    expect(change.user.role).toBe('editor');
    expect(change.user.updatedBy).toBe('auth0|boss');
  });

  it('promotes a pending user, which is the panel s whole job', async () => {
    await admin('auth0|boss');
    await ensureAppUser(db, 'auth0|new', null);
    const change = await setAppUserRole(db, 'auth0|new', 'viewer', 'auth0|boss');
    expect(change.ok).toBe(true);
    const after = await readAppUser(db, 'auth0|new');
    expect(atLeast(after?.role, 'viewer')).toBe(true);
  });

  it('answers no-such-user for a sub that does not exist, and CREATES NOTHING', async () => {
    // An admin panel that upserts would grant a role to a person who has never
    // signed in -- and to a typo. The second assertion is the one that matters.
    const change = await setAppUserRole(db, 'auth0|ghost', 'admin', 'auth0|admin');
    expect(change).toEqual({ ok: false, reason: 'no-such-user' });
    expect(await listAppUsers(db)).toHaveLength(0);
  });

  it('is refused by the storage engine for a role outside the four', async () => {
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
    // `as unknown as Role` RATHER THAN `as any` AND A DISABLE. The point of
    // the test is a value the type system would have refused, arriving from a
    // caller that has none -- and a double assertion says exactly that without
    // switching a rule off. (The `eslint-disable-next-line` this replaces did
    // not even work: its reason ran onto a second comment line, so the
    // directive applied to the comment rather than to the code.)
    await expect(
      setAppUserRole(db, 'auth0|a', 'superuser' as unknown as Role, 'auth0|admin'),
    ).rejects.toThrow();
  });
});

describe('the last-admin guard', () => {
  it('refuses to demote the only admin', async () => {
    await admin('auth0|only');
    const change = await setAppUserRole(db, 'auth0|only', 'viewer', 'auth0|only');
    expect(change).toEqual({ ok: false, reason: 'last-admin' });
    expect((await readAppUser(db, 'auth0|only'))?.role).toBe('admin');
  });

  it('refuses to revoke the only admin', async () => {
    await admin('auth0|only');
    const change = await setAppUserRevoked(db, 'auth0|only', true, 'auth0|only');
    expect(change).toEqual({ ok: false, reason: 'last-admin' });
    expect((await readAppUser(db, 'auth0|only'))?.revokedAt).toBeNull();
  });

  it('refuses to delete the only admin', async () => {
    await admin('auth0|only');
    const change = await deleteAppUser(db, 'auth0|only');
    expect(change).toEqual({ ok: false, reason: 'last-admin' });
    expect(await readAppUser(db, 'auth0|only')).not.toBeNull();
  });

  it('permits demoting an admin while a second one remains', async () => {
    await admin('auth0|one');
    await admin('auth0|two');
    const change = await setAppUserRole(db, 'auth0|one', 'viewer', 'auth0|two');
    expect(change.ok).toBe(true);
    expect(await countAdmins(db)).toBe(1);
  });

  it('DOES NOT COUNT A REVOKED ADMIN as an administrator', async () => {
    // The subtle way to lock everyone out: revoke one of two admins, then
    // demote the other. A guard counting `role = 'admin'` alone reads 2 and
    // permits it, and the deployment ends with an admin who cannot sign in.
    await admin('auth0|one');
    await admin('auth0|two');
    await setAppUserRevoked(db, 'auth0|two', true, 'auth0|one');
    expect(await countAdmins(db)).toBe(1);

    const change = await setAppUserRole(db, 'auth0|one', 'viewer', 'auth0|one');
    expect(change).toEqual({ ok: false, reason: 'last-admin' });
  });

  it('permits a no-op on the last admin, and permits promoting them again', async () => {
    await admin('auth0|only');
    expect((await setAppUserRole(db, 'auth0|only', 'admin', 'auth0|only')).ok).toBe(true);
  });

  it('permits changing somebody who is not an admin at all', async () => {
    await admin('auth0|only');
    await ensureAppUser(db, 'auth0|v', null);
    expect((await setAppUserRole(db, 'auth0|v', 'editor', 'auth0|only')).ok).toBe(true);
    expect((await setAppUserRevoked(db, 'auth0|v', true, 'auth0|only')).ok).toBe(true);
    expect((await deleteAppUser(db, 'auth0|v')).ok).toBe(true);
  });

  it('lets exactly one of two mutual demotions through -- BUT SEE THE COMMENT', async () => {
    // THIS TEST DOES NOT PROVE THE LOCK, AND SAYING SO IS THE POINT.
    //
    // It was written to prove that `SELECT ... FOR UPDATE` in
    // `countAdminsForUpdate` stops two admins demoting each other at once and
    // leaving zero administrators. It does not, and a mutation run is what
    // found that: deleting `FOR UPDATE` from that query leaves this GREEN.
    //
    // The reason is the driver. PGlite has ONE connection, and `pg.transaction()`
    // holds its query queue for the duration -- db/pg.ts says so at the
    // implementation -- so the two calls below cannot overlap here whatever the
    // guard does. Under Postgres proper they can, both read `count = 2` from a
    // snapshot taken before either wrote, and both commit.
    //
    // The real proof lives in db/concurrency.test.ts, against a real Postgres,
    // gated on TEST_DATABASE_URL and counted by the tripwire at the bottom of
    // that file so a skip in CI is a failure. It runs the same race for
    // twenty rounds, plus the revoke and delete paths.
    //
    // WHAT THIS ONE IS STILL WORTH: the sequential case. Two demotions issued
    // together, executed one after the other, must still end with exactly one
    // permitted and one administrator standing -- which is a real property of
    // the guard's LOGIC, independent of the locking, and the one a
    // `wouldRemoveLastAdmin` bug would break. It is kept for that and renamed
    // so nobody reads it as the concurrency proof.
    await admin('auth0|one');
    await admin('auth0|two');

    const [a, b] = await Promise.all([
      setAppUserRole(db, 'auth0|one', 'viewer', 'auth0|two'),
      setAppUserRole(db, 'auth0|two', 'viewer', 'auth0|one'),
    ]);

    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(await countAdmins(db)).toBe(1);
  });

  it('enumerates the rule without a database', () => {
    const asAdmin = { role: 'admin' as const, revokedAt: null };
    const asViewer = { role: 'viewer' as const, revokedAt: null };
    const asRevokedAdmin = { role: 'admin' as const, revokedAt: '2026-01-01T00:00:00.000Z' };

    expect(wouldRemoveLastAdmin(asAdmin, asViewer, 1)).toBe(true);
    expect(wouldRemoveLastAdmin(asAdmin, asRevokedAdmin, 1)).toBe(true);
    expect(wouldRemoveLastAdmin(asAdmin, asViewer, 2)).toBe(false);
    expect(wouldRemoveLastAdmin(asAdmin, asAdmin, 1)).toBe(false);
    expect(wouldRemoveLastAdmin(asViewer, asAdmin, 1)).toBe(false);
    // A revoked admin was not a usable admin to begin with, so restoring or
    // demoting them removes nothing.
    expect(wouldRemoveLastAdmin(asRevokedAdmin, asViewer, 1)).toBe(false);
  });
});

describe('setAppUserRevoked', () => {
  it('stamps revoked_at and moves the authorisation timestamp', async () => {
    await admin('auth0|boss');
    await ensureAppUser(db, 'auth0|a', null, { now: '2026-01-01T00:00:00.000Z' });
    const change = await setAppUserRevoked(
      db,
      'auth0|a',
      true,
      'auth0|boss',
      '2026-03-01T00:00:00.000Z',
    );
    expect(change.ok).toBe(true);
    if (!change.ok) throw new Error('unreachable');
    expect(change.user.revokedAt).toBe('2026-03-01T00:00:00.000Z');
    expect(change.user.updatedAt).toBe('2026-03-01T00:00:00.000Z');
    expect(change.user.updatedBy).toBe('auth0|boss');
  });

  it('restores an identity to the role it had, not to pending', async () => {
    await admin('auth0|boss');
    await ensureAppUser(db, 'auth0|a', null);
    await setAppUserRole(db, 'auth0|a', 'editor', 'auth0|boss');
    await setAppUserRevoked(db, 'auth0|a', true, 'auth0|boss');

    const change = await setAppUserRevoked(db, 'auth0|a', false, 'auth0|boss');
    expect(change.ok).toBe(true);
    if (!change.ok) throw new Error('unreachable');
    expect(change.user.revokedAt).toBeNull();
    expect(change.user.role).toBe('editor');
  });

  it('answers no-such-user without creating one', async () => {
    expect(await setAppUserRevoked(db, 'auth0|ghost', true, 'auth0|boss')).toEqual({
      ok: false,
      reason: 'no-such-user',
    });
    expect(await listAppUsers(db)).toHaveLength(0);
  });
});

describe('deleteAppUser', () => {
  it('removes the row and returns what was removed', async () => {
    await admin('auth0|boss');
    await ensureAppUser(db, 'auth0|a', 'a@example.test');
    const change = await deleteAppUser(db, 'auth0|a');
    expect(change.ok).toBe(true);
    if (!change.ok) throw new Error('unreachable');
    expect(change.user.sub).toBe('auth0|a');
    expect(await readAppUser(db, 'auth0|a')).toBeNull();
  });

  it('answers no-such-user for a row that is not there', async () => {
    expect(await deleteAppUser(db, 'auth0|ghost')).toEqual({
      ok: false,
      reason: 'no-such-user',
    });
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
    await admin('auth0|a');
    const n = await countAdmins(db);
    expect(typeof n).toBe('number');
    expect(n).toBe(1);
  });

  it('does not count editors, viewers or pending users', async () => {
    await ensureAppUser(db, 'auth0|p', null);
    await admin('auth0|boss');
    await ensureAppUser(db, 'auth0|v', null);
    await ensureAppUser(db, 'auth0|e', null);
    await setAppUserRole(db, 'auth0|e', 'editor', 'auth0|boss');
    await setAppUserRole(db, 'auth0|v', 'viewer', 'auth0|boss');
    expect(await countAdmins(db)).toBe(1);
  });
});

describe('listAppUsers', () => {
  it('returns every user, oldest first, with the panel s three columns', async () => {
    await ensureAppUser(db, 'auth0|b', null, { now: '2026-02-01T00:00:00.000Z' });
    await ensureAppUser(db, 'auth0|a', null, { now: '2026-01-01T00:00:00.000Z' });
    const users = await listAppUsers(db);
    expect(users.map((u) => u.sub)).toEqual(['auth0|a', 'auth0|b']);
    // role, registration date, last login -- the three the panel must show.
    expect(users[0]?.role).toBe('pending');
    expect(users[0]?.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(users[0]?.lastSeenAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('narrows a role the database should not have been able to hold', async () => {
    // `role as Role` would let a value written by something other than this
    // module through into an `atLeast` comparison. The CHECK makes that hard,
    // and dropping the CHECK is one migration -- so the read side narrows too,
    // and narrows DOWNWARDS, to the role that grants nothing.
    await ensureAppUser(db, 'auth0|a', null);
    await db.query(`ALTER TABLE app_user DROP CONSTRAINT app_user_role_check`);
    await db.query(`UPDATE app_user SET role = 'superuser' WHERE sub = 'auth0|a'`);
    try {
      const [user] = await listAppUsers(db);
      expect(user?.role).toBe('pending');
      expect(atLeast(user?.role, 'viewer')).toBe(false);
    } finally {
      // The row has to go BEFORE the constraint comes back: `ADD CONSTRAINT`
      // validates existing rows, so restoring it over the value this test
      // planted would fail and take the rest of the file with it.
      await db.query('DELETE FROM app_user');
      await db.query(
        `ALTER TABLE app_user ADD CONSTRAINT app_user_role_check CHECK (role IN ('admin', 'editor', 'viewer', 'pending'))`,
      );
    }
  });
});

describe('key spaces: production and preview tenants share the table', () => {
  const PREVIEW = 'dev-x.eu.auth0.com|auth0|pre';
  const CASES: ReadonlyArray<readonly [string, string]> = [
    ['auth0|abc', ''],
    ['google-oauth2|123', ''],
    ['samlp|corp|someone', ''],
    ['dev-x.eu.auth0.com|auth0|abc', 'dev-x.eu.auth0.com'],
    ['dev-x.eu.auth0.com|samlp|corp|x', 'dev-x.eu.auth0.com'],
    ['nobar', ''],
    ['a.b', 'a.b'],
  ];

  it('keySpaceOf agrees with the SQL rule on every case', async () => {
    for (const [key, space] of CASES) {
      expect(keySpaceOf(key), key).toBe(space);
      await db.query('DELETE FROM app_user');
      await ensureAppUser(db, key, null, { bootstrapSub: key });
      expect(await countAdmins(db, space), key).toBe(1);
      expect(await countAdmins(db, space === '' ? 'other.host' : ''), key).toBe(0);
    }
  });

  it("a preview tenant's admin does not keep production's last admin removable", async () => {
    await admin('auth0|prod');
    await admin(PREVIEW);
    expect(await countAdmins(db)).toBe(2);

    expect(await setAppUserRole(db, 'auth0|prod', 'pending', PREVIEW)).toEqual({
      ok: false,
      reason: 'last-admin',
    });
    expect(await setAppUserRevoked(db, 'auth0|prod', true, PREVIEW)).toEqual({
      ok: false,
      reason: 'last-admin',
    });
    expect(await deleteAppUser(db, 'auth0|prod')).toEqual({ ok: false, reason: 'last-admin' });
  });

  it("and production's admin does not keep a preview tenant's last admin removable", async () => {
    await admin('auth0|prod');
    await admin(PREVIEW);
    expect(await setAppUserRole(db, PREVIEW, 'pending', 'auth0|prod')).toEqual({
      ok: false,
      reason: 'last-admin',
    });
  });

  it('a second admin in the SAME key space still permits the change', async () => {
    await admin('auth0|prod');
    await admin('auth0|prod2');
    await admin(PREVIEW);
    expect((await setAppUserRole(db, 'auth0|prod', 'pending', 'auth0|prod2')).ok).toBe(true);
  });
});

describe('email_verified travels with the address it describes', () => {
  const S = 'auth0|mail';
  it('stores the session value with the address', async () => {
    const u = await ensureAppUser(db, S, 'a@example.test', { emailVerified: true });
    expect(u.emailVerified).toBe(true);
  });

  it('defaults to unverified when the session says nothing', async () => {
    const u = await ensureAppUser(db, S, 'a@example.test');
    expect(u.emailVerified).toBe(false);
  });

  it('keeps address and flag together when a later session carries no address', async () => {
    await ensureAppUser(db, S, 'a@example.test', { emailVerified: true });
    const again = await ensureAppUser(db, S, null);
    expect(again.email).toBe('a@example.test');
    expect(again.emailVerified).toBe(true);
  });

  it('drops the flag when the address changes to one that is not verified', async () => {
    await ensureAppUser(db, S, 'a@example.test', { emailVerified: true });
    const changed = await ensureAppUser(db, S, 'b@example.test', { emailVerified: false });
    expect(changed.email).toBe('b@example.test');
    expect(changed.emailVerified).toBe(false);
  });

  it('never stores a verified flag without an address', async () => {
    const u = await ensureAppUser(db, S, null, { emailVerified: true });
    expect(u.email).toBeNull();
    expect(u.emailVerified).toBe(false);
  });

  it('lists the flag for the admin panel', async () => {
    await ensureAppUser(db, S, 'a@example.test', { emailVerified: true });
    await ensureAppUser(db, 'auth0|other', 'o@example.test');
    const listed = await listAppUsers(db);
    expect(listed.map((u) => [u.sub, u.emailVerified])).toEqual([
      [S, true],
      ['auth0|other', false],
    ]);
  });
});
