// Module-level authorisation: the second axis beside the cockpit role.
//
// THE MATRIX IS ENUMERATED, NOT SAMPLED. Every Access status, every role and
// every grant is crossed, because the rule is small and the cost of one wrong
// cell is a stranger reading a plan or a viewer writing one.
//
// The decision functions are pure, so most of this file builds an `Access` by
// hand. moduleLevelOf is the one that reads the store; it runs on PGlite
// through the real cookie path as well.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from '../../db/pg.ts';
import {
  ensureAppUser,
  ROLES,
  setAppUserRevoked,
  setAppUserRole,
  type AppUser,
  type Role,
} from '../../db/roles.ts';
import { MODULE_LEVELS, setModuleLevel, type ModuleLevel } from '../../db/modules.ts';
import { accessFromCookieHeader, type Access, type StoreProvider } from './access.ts';
import { DENIED_PATH, NO_ACCESS_PATH, SIGN_IN_PATH, UNAUTHENTICATED_ERROR } from './auth0.ts';
import { FIXTURE_AUTH0_ENV, fixtureCookieHeader } from './fixture.ts';
import {
  canReadCockpit,
  isAdminAccess,
  moduleLevelOf,
  modulePageOutcome,
  requireModule,
  requireModuleAndCockpit,
} from './module-access.ts';

function userWith(role: Role): AppUser {
  return {
    sub: 'auth0|u',
    email: null,
    role,
    createdAt: 'x',
    updatedAt: 'x',
    updatedBy: null,
    lastSeenAt: null,
    revokedAt: null,
  };
}

const signedIn = (role: Role): Access => ({ status: 'signed-in', user: userWith(role) });
const NON_SIGNED_IN: Access[] = [
  { status: 'anonymous' },
  { status: 'wrong-method' },
  { status: 'revoked', user: userWith('admin') },
  { status: 'unavailable' },
];
const REQUIRED = ['read', 'write'] as const;

let db: PgDatabase;
const openStore: StoreProvider = () => Promise.resolve({ db });

beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.query('DELETE FROM app_user');
});

async function seed(sub: string, role: Role, level?: ModuleLevel): Promise<void> {
  await ensureAppUser(db, sub, null);
  if (role !== 'pending') {
    await ensureAppUser(db, 'auth0|setup-admin', null, { bootstrapSub: 'auth0|setup-admin' });
    expect((await setAppUserRole(db, sub, role, 'auth0|setup-admin')).ok).toBe(true);
  }
  if (level !== undefined) await setModuleLevel(db, sub, 'timelines', level, 'auth0|setup-admin');
}

describe('moduleLevelOf', () => {
  it('is none for every status that is not signed-in, WITHOUT opening the store', async () => {
    let opened = 0;
    const counting: StoreProvider = () => {
      opened += 1;
      return Promise.resolve({ db });
    };
    for (const access of NON_SIGNED_IN) {
      expect(await moduleLevelOf(access, 'timelines', counting)).toBe('none');
    }
    expect(opened).toBe(0);
  });

  it('is write for an admin whatever the table says, WITHOUT opening the store', async () => {
    let opened = 0;
    const counting: StoreProvider = () => {
      opened += 1;
      return Promise.resolve({ db });
    };
    expect(await moduleLevelOf(signedIn('admin'), 'timelines', counting)).toBe('write');
    expect(opened).toBe(0);
  });

  it('admin with a stored none is still write', async () => {
    await seed('auth0|boss', 'admin', 'none');
    const access = await accessFromCookieHeader(
      await fixtureCookieHeader(['swk'], 'auth0|boss'),
      openStore,
      'test',
      FIXTURE_AUTH0_ENV,
    );
    expect(await moduleLevelOf(access, 'timelines', openStore)).toBe('write');
  });

  for (const role of ROLES.filter((r) => r !== 'admin')) {
    for (const level of MODULE_LEVELS) {
      it(`${role} with a ${level} grant holds ${level}`, async () => {
        await seed('auth0|p', role, level);
        const access = await accessFromCookieHeader(
          await fixtureCookieHeader(['swk'], 'auth0|p'),
          openStore,
          'test',
          FIXTURE_AUTH0_ENV,
        );
        expect(access.status).toBe('signed-in');
        expect(await moduleLevelOf(access, 'timelines', openStore)).toBe(level);
      });
    }

    it(`${role} with no grant row holds none`, async () => {
      await seed('auth0|p', role);
      const access = await accessFromCookieHeader(
        await fixtureCookieHeader(['swk'], 'auth0|p'),
        openStore,
        'test',
        FIXTURE_AUTH0_ENV,
      );
      expect(await moduleLevelOf(access, 'timelines', openStore)).toBe('none');
    });
  }

  it('reads per request: a revoked grant bites on the next call', async () => {
    await seed('auth0|p', 'viewer', 'write');
    const access = await accessFromCookieHeader(
      await fixtureCookieHeader(['swk'], 'auth0|p'),
      openStore,
      'test',
      FIXTURE_AUTH0_ENV,
    );
    expect(await moduleLevelOf(access, 'timelines', openStore)).toBe('write');
    await setModuleLevel(db, 'auth0|p', 'timelines', 'none', 'auth0|setup-admin');
    expect(await moduleLevelOf(access, 'timelines', openStore)).toBe('none');
  });

  it('a revoked user with a grant resolves to a revoked access, hence none', async () => {
    await seed('auth0|p', 'viewer', 'write');
    await setAppUserRevoked(db, 'auth0|p', true, 'auth0|setup-admin');
    const access = await accessFromCookieHeader(
      await fixtureCookieHeader(['swk'], 'auth0|p'),
      openStore,
      'test',
      FIXTURE_AUTH0_ENV,
    );
    expect(access.status).toBe('revoked');
    expect(await moduleLevelOf(access, 'timelines', openStore)).toBe('none');
  });
});

describe('canReadCockpit and isAdminAccess', () => {
  it('canReadCockpit is true for viewer and above only when signed in', () => {
    expect(canReadCockpit(signedIn('pending'))).toBe(false);
    expect(canReadCockpit(signedIn('viewer'))).toBe(true);
    expect(canReadCockpit(signedIn('editor'))).toBe(true);
    expect(canReadCockpit(signedIn('admin'))).toBe(true);
    for (const access of NON_SIGNED_IN) expect(canReadCockpit(access)).toBe(false);
  });

  it('isAdminAccess is true for a signed-in admin only', () => {
    for (const role of ROLES) expect(isAdminAccess(signedIn(role))).toBe(role === 'admin');
    for (const access of NON_SIGNED_IN) expect(isAdminAccess(access)).toBe(false);
  });
});

describe('requireModule', () => {
  it('allows a signed-in user whose held level meets the requirement', () => {
    expect(requireModule(signedIn('pending'), 'read', 'read')).toBeNull();
    expect(requireModule(signedIn('viewer'), 'write', 'read')).toBeNull();
    expect(requireModule(signedIn('viewer'), 'write', 'write')).toBeNull();
  });

  it('refuses a signed-in user below the requirement with 403', () => {
    expect(requireModule(signedIn('editor'), 'none', 'read')?.status).toBe(403);
    expect(requireModule(signedIn('editor'), 'read', 'write')?.status).toBe(403);
  });

  it('refuses anyone not signed in, whatever level is claimed', () => {
    const expected = [401, 403, 403, 503];
    NON_SIGNED_IN.forEach((access, i) => {
      for (const required of REQUIRED) {
        expect(requireModule(access, 'write', required)?.status).toBe(expected[i]);
      }
    });
  });

  it('adds Retry-After only to the 503', async () => {
    const unavailable = requireModule({ status: 'unavailable' }, 'none', 'read');
    expect(unavailable?.headers.get('Retry-After')).toBe('2');
    expect(
      requireModule({ status: 'anonymous' }, 'none', 'read')?.headers.get('Retry-After'),
    ).toBeNull();
    expect(
      requireModule(signedIn('viewer'), 'none', 'read')?.headers.get('Retry-After'),
    ).toBeNull();
  });

  it('answers every refusal with the same body, uncached JSON', async () => {
    const refusals = [
      requireModule({ status: 'anonymous' }, 'none', 'read'),
      requireModule({ status: 'wrong-method' }, 'none', 'read'),
      requireModule({ status: 'unavailable' }, 'none', 'read'),
      requireModule(signedIn('viewer'), 'none', 'write'),
    ];
    for (const response of refusals) {
      expect(response).not.toBeNull();
      expect(response?.headers.get('Cache-Control')).toBe('no-store');
      expect(response?.headers.get('Content-Type')).toBe('application/json');
      expect(await response?.text()).toBe(JSON.stringify({ error: UNAUTHENTICATED_ERROR }));
    }
  });

  it('treats an unrecognised held level as none', () => {
    expect(requireModule(signedIn('viewer'), 'superuser' as ModuleLevel, 'read')?.status).toBe(403);
  });
});

describe('requireModuleAndCockpit', () => {
  it('allows module level and cockpit role together', () => {
    expect(requireModuleAndCockpit(signedIn('viewer'), 'write', 'write')).toBeNull();
    expect(requireModuleAndCockpit(signedIn('admin'), 'write', 'write')).toBeNull();
  });

  it('refuses pending with a grant: 403, same body, no Retry-After', async () => {
    const response = requireModuleAndCockpit(signedIn('pending'), 'write', 'read');
    expect(response?.status).toBe(403);
    expect(response?.headers.get('Retry-After')).toBeNull();
    expect(response?.headers.get('Cache-Control')).toBe('no-store');
    expect(await response?.text()).toBe(JSON.stringify({ error: UNAUTHENTICATED_ERROR }));
  });

  it('refuses a cockpit viewer without the module level with the module refusal', () => {
    expect(requireModuleAndCockpit(signedIn('viewer'), 'none', 'read')?.status).toBe(403);
    expect(requireModuleAndCockpit(signedIn('viewer'), 'read', 'write')?.status).toBe(403);
  });

  it('keeps 401 and 503 for anonymous and unavailable', () => {
    expect(requireModuleAndCockpit({ status: 'anonymous' }, 'write', 'read')?.status).toBe(401);
    expect(requireModuleAndCockpit({ status: 'unavailable' }, 'write', 'read')?.status).toBe(503);
  });
});

describe('modulePageOutcome', () => {
  it('sends non-signed-in statuses where pageOutcome would', () => {
    for (const required of REQUIRED) {
      expect(modulePageOutcome({ status: 'anonymous' }, 'write', required)).toEqual({
        kind: 'redirect',
        to: SIGN_IN_PATH,
      });
      expect(modulePageOutcome({ status: 'wrong-method' }, 'write', required)).toEqual({
        kind: 'redirect',
        to: DENIED_PATH,
      });
      expect(
        modulePageOutcome({ status: 'revoked', user: userWith('viewer') }, 'write', required),
      ).toEqual({
        kind: 'redirect',
        to: NO_ACCESS_PATH,
      });
      expect(modulePageOutcome({ status: 'unavailable' }, 'write', required)).toEqual({
        kind: 'unavailable',
      });
    }
  });

  for (const role of ROLES) {
    for (const held of MODULE_LEVELS) {
      for (const required of REQUIRED) {
        const permitted = held === 'write' || (held === 'read' && required === 'read');
        const name = `${role} holding ${held} needing ${required}`;
        it(`${name}: ${permitted ? 'allow' : role === 'pending' ? 'redirect to /no-access' : 'forbidden'}`, () => {
          const access = signedIn(role);
          const outcome = modulePageOutcome(access, held, required);
          if (permitted) {
            expect(outcome).toEqual({ kind: 'allow', user: userWith(role) });
          } else if (role === 'pending') {
            expect(outcome).toEqual({ kind: 'redirect', to: NO_ACCESS_PATH });
          } else {
            expect(outcome).toEqual({ kind: 'forbidden' });
          }
        });
      }
    }
  }

  it('pending with a read grant is allowed (the case pageOutcome cannot express)', () => {
    expect(modulePageOutcome(signedIn('pending'), 'read', 'read').kind).toBe('allow');
  });
});
