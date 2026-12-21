// THE SECOND CHECK, exercised against a real session and a real database.
//
// THE ONE SENTENCE THIS FILE EXISTS FOR: a stranger who self-registers reaches
// no client data. Registration is open, production is a public URL, and the
// only thing between an ordinary sign-up and 23 client projects is the
// `pending` role and the revocation column. `a self-registered stranger can
// read nothing` is the test that says the phase worked, and it fails if either
// mechanism is removed.
//
// REAL COOKIES, REAL POSTGRES. `fixtureSessionCookie` mints with the SDK's own
// `generateSessionCookie`, so `currentAccess` decrypts exactly what a
// production request decrypts; the store is PGlite, so `ensureAppUser`'s
// upsert is the real statement. What is stubbed is nothing.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { openMemoryDb, type PgDatabase } from './../../db/pg.ts';
import {
  atLeast,
  ensureAppUser,
  setAppUserRevoked,
  setAppUserRole,
  type Role,
} from '../../db/roles.ts';
import {
  accessFromCookieHeader,
  accessStatusCode,
  accessUser,
  currentAccess,
  pageOutcome,
  permits,
  requireAccess,
  type Access,
} from './access.ts';
import { DENIED_PATH, NO_ACCESS_PATH, SESSION_COOKIE, SIGN_IN_PATH } from './auth0.ts';
import { FIXTURE_AUTH0_ENV, fixtureCookieHeader, fixtureSessionCookie } from './fixture.ts';

let db: PgDatabase;
const openStore = (): Promise<{ db: PgDatabase }> => Promise.resolve({ db });

beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.query('DELETE FROM app_user');
});

let logged: ReturnType<typeof vi.spyOn> | undefined;
afterEach(() => {
  logged?.mockRestore();
  logged = undefined;
});
function silenceLog(): ReturnType<typeof vi.spyOn> {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  return logged;
}

/**
 * The access for a session with this `amr` and `sub`, through the real cookie
 * path.
 *
 * THE ENVIRONMENT IS PASSED EXPLICITLY. `readAuth0Config` defaults to
 * `process.env`, which in a test process has no `AUTH0_*` at all -- so every
 * call would answer `unavailable` and every assertion below would be about the
 * misconfiguration branch rather than about a role. That is not a hypothetical:
 * it is what the first run of this file did, and the failure was uniform enough
 * to look like one bug rather than sixteen tests measuring nothing.
 */
function accessWith(cookieHeader: string | null): Promise<Access> {
  return accessFromCookieHeader(cookieHeader, openStore, 'test', FIXTURE_AUTH0_ENV);
}

async function accessFor(sub: string, amr: unknown = ['swk']): Promise<Access> {
  return accessWith(await fixtureCookieHeader(amr, sub));
}

/** Give `sub` a row at `role`, the way an admin would. */
async function seed(sub: string, role: Role): Promise<void> {
  await ensureAppUser(db, sub, `${sub}@example.test`);
  if (role !== 'pending') {
    // A second admin exists so the last-admin guard never interferes with
    // setup; it is tested on its own in db/roles.test.ts.
    await ensureAppUser(db, 'auth0|setup-admin', null, { bootstrapSub: 'auth0|setup-admin' });
    const change = await setAppUserRole(db, sub, role, 'auth0|setup-admin');
    expect(change.ok, `could not seed ${sub} as ${role}`).toBe(true);
  }
}

describe('a self-registered stranger', () => {
  it('CAN READ NOTHING', async () => {
    // The path an attacker actually takes on a public URL with open
    // registration: Auth0 admits them, they register a passkey, the gate lets
    // them past, and `ensureAppUser` creates their row. Everything after that
    // is this assertion.
    const access = await accessFor('auth0|stranger');
    expect(access.status).toBe('signed-in');
    expect(permits(access, 'viewer')).toBe(false);
    expect(permits(access, 'editor')).toBe(false);
    expect(permits(access, 'admin')).toBe(false);
    expect(requireAccess(access, 'viewer')?.status).toBe(403);
  });

  it('is created as pending by the act of asking, not refused outright', async () => {
    // The row HAS to be created -- otherwise they never appear in the panel
    // and no admin can approve them. That is what makes `pending` a state
    // rather than an absence.
    const access = await accessFor('auth0|stranger');
    expect(accessUser(access)?.role).toBe('pending');
    const rows = await db.query<{ sub: string }>('SELECT sub FROM app_user');
    expect(rows.map((r) => r.sub)).toEqual(['auth0|stranger']);
  });

  it('is sent to the approval page rather than refused in place', async () => {
    // A pending user needs a destination with their identifier on it. A viewer
    // who overreaches gets refused where they stand; the two are different
    // sentences and `pageOutcome` is where the difference lives.
    expect(pageOutcome(await accessFor('auth0|stranger'), 'viewer')).toEqual({
      kind: 'redirect',
      to: NO_ACCESS_PATH,
    });
  });

  it('stays refused after signing in again', async () => {
    await accessFor('auth0|stranger');
    const again = await accessFor('auth0|stranger');
    expect(permits(again, 'viewer')).toBe(false);
  });
});

describe('the four states', () => {
  it('lets a viewer read and refuses them a write', async () => {
    await seed('auth0|v', 'viewer');
    const access = await accessFor('auth0|v');
    expect(permits(access, 'viewer')).toBe(true);
    expect(permits(access, 'editor')).toBe(false);
    expect(requireAccess(access, 'viewer')).toBeNull();
    expect(requireAccess(access, 'editor')?.status).toBe(403);
  });

  it('lets an editor write and refuses them the panel', async () => {
    await seed('auth0|e', 'editor');
    const access = await accessFor('auth0|e');
    expect(requireAccess(access, 'editor')).toBeNull();
    expect(requireAccess(access, 'admin')?.status).toBe(403);
  });

  it('lets an admin do everything', async () => {
    await seed('auth0|a', 'admin');
    const access = await accessFor('auth0|a');
    for (const required of ['viewer', 'editor', 'admin'] as const) {
      expect(requireAccess(access, required), required).toBeNull();
    }
  });

  it('refuses an APPROVED user in place, not on an approval page', async () => {
    await seed('auth0|v', 'viewer');
    expect(pageOutcome(await accessFor('auth0|v'), 'admin')).toEqual({ kind: 'forbidden' });
  });
});

describe('revocation', () => {
  it('BITES ON THE NEXT REQUEST, with the same session and no new login', async () => {
    // THE TEST THE BRIEF ASKED FOR BY NAME. The obvious implementation checks
    // at session issue, which leaves a revoked colleague working for the eight
    // hours a session lasts. Nothing here re-authenticates: the same cookie
    // value is presented twice, and only the database changed in between.
    await seed('auth0|e', 'editor');
    const cookie = await fixtureCookieHeader(['swk'], 'auth0|e');

    const before = await accessWith(cookie);
    expect(permits(before, 'editor')).toBe(true);

    await ensureAppUser(db, 'auth0|keeper', null, { bootstrapSub: 'auth0|keeper' });
    await setAppUserRevoked(db, 'auth0|e', true, 'auth0|keeper');

    const after = await accessWith(cookie);
    expect(after.status).toBe('revoked');
    expect(permits(after, 'viewer')).toBe(false);
    expect(requireAccess(after, 'viewer')?.status).toBe(403);
  });

  it('is not a role, so no role satisfies it', async () => {
    // The second independent mechanism. A revoked ADMIN must be refused, which
    // a check folded into the ranking could not express.
    await seed('auth0|two', 'admin');
    await seed('auth0|gone', 'admin');
    await setAppUserRevoked(db, 'auth0|gone', true, 'auth0|two');
    const access = await accessFor('auth0|gone');
    expect(access.status).toBe('revoked');
    expect(permits(access, 'viewer')).toBe(false);
    // ...and the ranking on its own would have said yes.
    expect(atLeast(accessUser(access)?.role, 'admin')).toBe(true);
  });

  it('survives signing out and back in', async () => {
    await seed('auth0|two', 'admin');
    await seed('auth0|gone', 'editor');
    await setAppUserRevoked(db, 'auth0|gone', true, 'auth0|two');
    // A brand-new cookie, as a fresh login would produce.
    const fresh = await accessWith(await fixtureCookieHeader(['swk'], 'auth0|gone'));
    expect(fresh.status).toBe('revoked');
  });

  it('sends a browser to the approval page, not into a login loop', async () => {
    await seed('auth0|two', 'admin');
    await seed('auth0|gone', 'viewer');
    await setAppUserRevoked(db, 'auth0|gone', true, 'auth0|two');
    expect(pageOutcome(await accessFor('auth0|gone'), 'viewer')).toEqual({
      kind: 'redirect',
      to: NO_ACCESS_PATH,
    });
  });
});

describe('the bootstrap admin, end to end through a session', () => {
  it('is admin on their first request when the environment names them', async () => {
    const original = process.env.COCKPIT_BOOTSTRAP_SUB;
    try {
      process.env.COCKPIT_BOOTSTRAP_SUB = 'auth0|boss';
      const access = await accessFor('auth0|boss');
      expect(permits(access, 'admin')).toBe(true);
      // And nobody else is.
      expect(permits(await accessFor('auth0|other'), 'viewer')).toBe(false);
    } finally {
      if (original === undefined) delete process.env.COCKPIT_BOOTSTRAP_SUB;
      else process.env.COCKPIT_BOOTSTRAP_SUB = original;
    }
  });

  it('leaves EVERYONE pending when the environment is silent', async () => {
    const original = process.env.COCKPIT_BOOTSTRAP_SUB;
    try {
      delete process.env.COCKPIT_BOOTSTRAP_SUB;
      expect(permits(await accessFor('auth0|first'), 'viewer')).toBe(false);
      expect(permits(await accessFor('auth0|second'), 'viewer')).toBe(false);
    } finally {
      if (original !== undefined) process.env.COCKPIT_BOOTSTRAP_SUB = original;
    }
  });
});

describe('the refusals that are not about a role', () => {
  it('answers anonymous for no cookie at all, and 401', async () => {
    const access = await accessWith(null);
    expect(access).toEqual({ status: 'anonymous' });
    expect(accessStatusCode(access)).toBe(401);
    expect(requireAccess(access, 'viewer')?.status).toBe(401);
  });

  it('answers anonymous for a cookie encrypted with another secret', async () => {
    silenceLog();
    const foreign = await fixtureSessionCookie(
      ['swk'],
      'auth0|elsewhere',
      'a-different-48-character-secret-for-another-app!',
    );
    const access = await accessWith(`${SESSION_COOKIE}=${foreign}`);
    expect(access.status).toBe('anonymous');
  });

  it('answers wrong-method for a password login, and sends a browser to /denied', async () => {
    silenceLog();
    const access = await accessFor('auth0|pwd', ['pwd']);
    expect(access).toEqual({ status: 'wrong-method' });
    expect(accessStatusCode(access)).toBe(403);
    expect(pageOutcome(access, 'viewer')).toEqual({ kind: 'redirect', to: DENIED_PATH });
  });

  it('DOES NOT CREATE A ROW for a session it refuses on the method', async () => {
    // A row created here would be an entry in the admin panel for somebody who
    // never got in -- and, worse, evidence in the panel that a password
    // connection exists on the tenant.
    silenceLog();
    await accessFor('auth0|pwd', ['pwd']);
    expect(await db.query('SELECT sub FROM app_user')).toHaveLength(0);
  });

  it('answers unavailable, NOT anonymous, when the store cannot be opened', async () => {
    // Answering `anonymous` would send a signed-in user to the login page in a
    // loop every time the database hiccups; answering `signed-in` with a
    // made-up role would be worse.
    silenceLog();
    const access = await accessFromCookieHeader(
      await fixtureCookieHeader(['swk'], 'auth0|v'),
      () => Promise.reject(new Error('no store')),
      'test',
      FIXTURE_AUTH0_ENV,
    );
    expect(access).toEqual({ status: 'unavailable' });
    expect(accessStatusCode(access)).toBe(503);
    const refusal = requireAccess(access, 'viewer');
    expect(refusal?.status).toBe(503);
    expect(refusal?.headers.get('retry-after')).toBe('2');
    expect(pageOutcome(access, 'viewer')).toEqual({ kind: 'unavailable' });
  });

  it('answers unavailable when the deployment has no Auth0 configuration', async () => {
    silenceLog();
    const request = new NextRequest('https://cockpit.test/');
    const access = await currentAccess(request, openStore, 'test', {
      ...FIXTURE_AUTH0_ENV,
      AUTH0_SECRET: undefined,
    });
    expect(access).toEqual({ status: 'unavailable' });
  });

  it('sends an anonymous browser to the sign-in page, even though the gate got there first', async () => {
    // The whole point of a second check is that it is correct on its own, on
    // the day the allowlist is wrong -- and it must agree with the gate on where
    // an anonymous browser goes.
    expect(pageOutcome({ status: 'anonymous' }, 'viewer')).toEqual({
      kind: 'redirect',
      to: SIGN_IN_PATH,
    });
  });
});

describe('what every refusal tells the client', () => {
  it('is one fixed sentence, whatever the reason', async () => {
    silenceLog();
    await seed('auth0|v', 'viewer');
    const bodies = await Promise.all(
      [
        await accessWith(null),
        await accessFor('auth0|pwd', ['pwd']),
        await accessFor('auth0|stranger'),
        await accessFor('auth0|v'),
      ].map(async (access) => {
        const refusal = requireAccess(access, 'admin');
        return refusal === null ? null : await refusal.text();
      }),
    );
    const distinct = new Set(bodies.filter((b): b is string => b !== null));
    expect(distinct.size, 'four different reasons must produce one body').toBe(1);
  });

  it('never names a variable, a tenant, a role or a sub', async () => {
    silenceLog();
    await seed('auth0|v', 'viewer');
    for (const access of [
      await accessWith(null),
      await accessFor('auth0|pwd', ['pwd']),
      await accessFor('auth0|v'),
    ]) {
      const body = (await requireAccess(access, 'admin')?.text()) ?? '';
      for (const secret of ['AUTH0', 'auth0|', 'viewer', 'pending', 'pwd', 'tenant', 'revoked']) {
        expect(body, secret).not.toContain(secret);
      }
    }
  });

  it('is never cached', async () => {
    const refusal = requireAccess({ status: 'anonymous' }, 'viewer');
    expect(refusal?.headers.get('cache-control')).toBe('no-store');
  });
});

describe('last_seen_at', () => {
  it('moves on every authorised request, without touching updated_at', async () => {
    await seed('auth0|v', 'viewer');
    const first = accessUser(await accessFor('auth0|v'));
    // A distinguishable second read. The upsert stamps `new Date()`, so the
    // two calls have to be separated by at least a millisecond to differ.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = accessUser(await accessFor('auth0|v'));

    expect(second?.lastSeenAt).not.toBe(first?.lastSeenAt);
    expect(second?.updatedAt).toBe(first?.updatedAt);
    expect(second?.role).toBe('viewer');
  });
});
