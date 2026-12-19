// The admin panel's write paths, against a real database and a stubbed tenant.
//
// THE THREE PROPERTIES THIS FILE EXISTS FOR, in the order they would hurt:
//
//   1. A DELETE THAT CANNOT REACH AUTH0 CHANGES NOTHING. Deleting our row
//      alone is a demotion wearing the word "delete" -- the next sign-in
//      recreates it as `pending`. That is the current state of this
//      deployment, so it is not a hypothetical branch.
//   2. AN ADMIN CANNOT LOCK EVERYONE OUT. Demote, revoke and delete all refuse
//      on the last usable admin, and all three answer 409 rather than 403 --
//      the caller has the permission; the state of the world refuses.
//   3. A MALFORMED BODY NEVER REACHES A QUERY, and the 400 it gets is this
//      app's sentence rather than a driver's.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMemoryDb, type PgDatabase } from '../../db/pg.ts';
import { ensureAppUser, listAppUsers, readAppUser, setAppUserRole } from '../../db/roles.ts';
import { INVALID_EDIT, INVALID_TARGET } from '../../db/adminWire.ts';
import { readModuleLevel, setModuleLevel } from '../../db/modules.ts';
import {
  DELETE_UNAVAILABLE_ERROR,
  handleAdminDelete,
  handleAdminList,
  handleAdminPatch,
  LAST_ADMIN_ERROR,
  NO_SUCH_USER_ERROR,
  OWN_TIMELINES_ERROR,
} from './admin-api.ts';
import type { Fetcher, ManagementEnv } from './management.ts';

const BOSS = 'auth0|boss';
const SPARE = 'auth0|spare';

const M2M: ManagementEnv = {
  AUTH0_DOMAIN: 'tenant.example.test',
  AUTH0_MANAGEMENT_CLIENT_ID: 'unit-test-m2m-id',
  AUTH0_MANAGEMENT_CLIENT_SECRET: 'unit-test-m2m-secret',
};

/** A tenant that accepts the token request and the delete. */
const WORKING_TENANT: Fetcher = (url) =>
  Promise.resolve(
    url.endsWith('/oauth/token')
      ? new Response(JSON.stringify({ access_token: 't', expires_in: 86400 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      : new Response(null, { status: 204 }),
  );

/** How this deployment is actually configured today: no M2M credentials at all. */
const NO_MANAGEMENT = { env: { AUTH0_DOMAIN: 'tenant.example.test' } as ManagementEnv };

let db: PgDatabase;

/**
 * The store as a PROVIDER, which is what the handlers take now.
 *
 * They stopped taking an open store because a handler handed one cannot
 * decline to open it, and `handleAdminPatch` was documented as parsing the
 * body first while its caller opened the database first.
 * app/api/admin/users/route.test.ts is what caught that.
 */
const store = (): Promise<PgDatabase> => Promise.resolve(db);

beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.query('DELETE FROM app_user');
  delete (globalThis as { __ufrmAuth0Management?: unknown }).__ufrmAuth0Management;
  await ensureAppUser(db, BOSS, 'boss@example.test', { bootstrapSub: BOSS });
});

/** A second admin, so the last-admin guard is out of the way. */
async function spareAdmin(): Promise<void> {
  await ensureAppUser(db, SPARE, null);
  expect((await setAppUserRole(db, SPARE, 'admin', BOSS)).ok).toBe(true);
}

async function body(response: Response): Promise<Record<string, unknown>> {
  return JSON.parse(await response.text()) as Record<string, unknown>;
}

describe('GET', () => {
  it('lists every user with the panel s three columns', async () => {
    await ensureAppUser(db, 'auth0|new', 'new@example.test');
    const response = await handleAdminList(store);
    expect(response.status).toBe(200);
    const users = (await body(response))['users'] as Array<Record<string, unknown>>;
    expect(users).toHaveLength(2);
    for (const user of users) {
      // role, registration date, last login -- the three the brief named.
      expect(user).toHaveProperty('role');
      expect(user).toHaveProperty('createdAt');
      expect(user).toHaveProperty('lastSeenAt');
    }
  });

  it('is never cached', async () => {
    expect((await handleAdminList(store)).headers.get('cache-control')).toBe('no-store');
  });

  it('returns each user s Timelines level: stored grant, none when absent, write for admins', async () => {
    await ensureAppUser(db, 'auth0|r', null);
    await ensureAppUser(db, 'auth0|n', null);
    await ensureAppUser(db, 'auth0|absent', null);
    await ensureAppUser(db, 'auth0|a', null);
    await setAppUserRole(db, 'auth0|a', 'admin', BOSS);
    await setModuleLevel(db, 'auth0|r', 'timelines', 'read', BOSS);
    await setModuleLevel(db, 'auth0|n', 'timelines', 'none', BOSS);
    // A stored none on an admin row must still read as write.
    await setModuleLevel(db, 'auth0|a', 'timelines', 'none', BOSS);
    const users = (await body(await handleAdminList(store)))['users'] as Array<
      Record<string, unknown>
    >;
    const levels = Object.fromEntries(users.map((u) => [u['sub'], u['timelines']]));
    expect(levels).toEqual({
      [BOSS]: 'write',
      'auth0|r': 'read',
      'auth0|n': 'none',
      'auth0|absent': 'none',
      'auth0|a': 'write',
    });
  });
});

describe('PATCH', () => {
  it('promotes a pending user and records who did it', async () => {
    await ensureAppUser(db, 'auth0|new', null);
    const response = await handleAdminPatch(store, BOSS, '{"sub":"auth0|new","role":"viewer"}');
    expect(response.status).toBe(200);
    expect((await readAppUser(db, 'auth0|new'))?.role).toBe('viewer');
    expect((await readAppUser(db, 'auth0|new'))?.updatedBy).toBe(BOSS);
  });

  it('revokes, and the row survives with its role intact', async () => {
    await ensureAppUser(db, 'auth0|e', null);
    await setAppUserRole(db, 'auth0|e', 'editor', BOSS);
    const response = await handleAdminPatch(store, BOSS, '{"sub":"auth0|e","revoked":true}');
    expect(response.status).toBe(200);
    const after = await readAppUser(db, 'auth0|e');
    expect(after?.revokedAt).not.toBeNull();
    expect(after?.role).toBe('editor');
  });

  it('answers 404 for a sub with no row, and creates nothing', async () => {
    const response = await handleAdminPatch(store, BOSS, '{"sub":"auth0|ghost","role":"admin"}');
    expect(response.status).toBe(404);
    expect((await body(response))['error']).toBe(NO_SUCH_USER_ERROR);
    expect(await listAppUsers(db)).toHaveLength(1);
  });

  describe('a Timelines grant', () => {
    it('sets the level, records the actor, and answers with the user and the level', async () => {
      await ensureAppUser(db, 'auth0|new', null);
      const response = await handleAdminPatch(
        store,
        BOSS,
        '{"sub":"auth0|new","timelines":"write"}',
      );
      expect(response.status).toBe(200);
      const user = (await body(response))['user'] as Record<string, unknown>;
      expect(user['sub']).toBe('auth0|new');
      expect(user['timelines']).toBe('write');
      expect(await readModuleLevel(db, 'auth0|new', 'timelines')).toBe('write');
      const rows = await db.query<{ updated_by: string }>(
        'SELECT updated_by FROM user_module_permission WHERE sub = $1',
        ['auth0|new'],
      );
      expect(rows[0]?.updated_by).toBe(BOSS);
    });

    it('leaves the cockpit role alone', async () => {
      await ensureAppUser(db, 'auth0|new', null);
      await handleAdminPatch(store, BOSS, '{"sub":"auth0|new","timelines":"read"}');
      expect((await readAppUser(db, 'auth0|new'))?.role).toBe('pending');
    });

    it('stores none when an admin takes a grant away', async () => {
      await ensureAppUser(db, 'auth0|new', null);
      await handleAdminPatch(store, BOSS, '{"sub":"auth0|new","timelines":"write"}');
      const response = await handleAdminPatch(
        store,
        BOSS,
        '{"sub":"auth0|new","timelines":"none"}',
      );
      expect(response.status).toBe(200);
      expect(await readModuleLevel(db, 'auth0|new', 'timelines')).toBe('none');
    });

    it('answers 404 for a sub with no row, and creates nothing', async () => {
      const response = await handleAdminPatch(
        store,
        BOSS,
        '{"sub":"auth0|ghost","timelines":"write"}',
      );
      expect(response.status).toBe(404);
      expect((await body(response))['error']).toBe(NO_SUCH_USER_ERROR);
      expect(await listAppUsers(db)).toHaveLength(1);
      expect(await db.query('SELECT 1 FROM user_module_permission')).toHaveLength(0);
    });

    it('refuses an admin changing their OWN level with a plain 400, before opening the store', async () => {
      let opened = 0;
      const counting = (): Promise<PgDatabase> => {
        opened += 1;
        return Promise.resolve(db);
      };
      const response = await handleAdminPatch(
        counting,
        BOSS,
        `{"sub":"${BOSS}","timelines":"none"}`,
      );
      expect(response.status).toBe(400);
      expect((await body(response))['error']).toBe(OWN_TIMELINES_ERROR);
      expect(opened).toBe(0);
      expect(await db.query('SELECT 1 FROM user_module_permission')).toHaveLength(0);
    });

    it('lets one admin set another admin s level', async () => {
      await spareAdmin();
      const response = await handleAdminPatch(store, BOSS, `{"sub":"${SPARE}","timelines":"read"}`);
      expect(response.status).toBe(200);
      expect(await readModuleLevel(db, SPARE, 'timelines')).toBe('read');
    });

    for (const [name, payload] of [
      ['an unknown level', '{"sub":"auth0|new","timelines":"admin"}'],
      ['a role and a level together', '{"sub":"auth0|new","role":"viewer","timelines":"read"}'],
      ['a level with an unknown key', '{"sub":"auth0|new","timelines":"read","x":1}'],
    ] as const) {
      it(`answers 400 for ${name}, and writes nothing`, async () => {
        await ensureAppUser(db, 'auth0|new', null);
        const response = await handleAdminPatch(store, BOSS, payload);
        expect(response.status).toBe(400);
        expect((await body(response))['error']).toBe(INVALID_EDIT);
        expect(await db.query('SELECT 1 FROM user_module_permission')).toHaveLength(0);
        expect((await readAppUser(db, 'auth0|new'))?.role).toBe('pending');
      });
    }
  });

  const MALFORMED = [
    ['not JSON at all', 'not json'],
    ['a JSON array', '[]'],
    ['JSON null', 'null'],
    ['a bare string', '"admin"'],
    ['no sub', '{"role":"viewer"}'],
    ['an empty sub', '{"sub":"","role":"viewer"}'],
    ['a whitespace sub', '{"sub":"   ","role":"viewer"}'],
    ['a non-string sub', '{"sub":123,"role":"viewer"}'],
    ['no change key', '{"sub":"auth0|new"}'],
    ['an unknown role', '{"sub":"auth0|new","role":"superuser"}'],
    ['a case-folded role', '{"sub":"auth0|new","role":"Admin"}'],
    ['a non-boolean revoked', '{"sub":"auth0|new","revoked":"true"}'],
    ['BOTH change keys', '{"sub":"auth0|new","role":"admin","revoked":false}'],
    ['an unknown extra key', '{"sub":"auth0|new","role":"admin","force":true}'],
    ['an unknown Timelines level', '{"sub":"auth0|new","timelines":"owner"}'],
  ] as const;

  for (const [name, payload] of MALFORMED) {
    it(`answers 400 for ${name}, and writes nothing`, async () => {
      await ensureAppUser(db, 'auth0|new', null);
      const before = await readAppUser(db, 'auth0|new');
      const response = await handleAdminPatch(store, BOSS, payload);
      expect(response.status).toBe(400);
      expect((await body(response))['error']).toBe(INVALID_EDIT);
      expect(await readAppUser(db, 'auth0|new')).toEqual(before);
    });
  }

  it('refuses BOTH keys rather than picking an order', async () => {
    // Promote-then-revoke passes a last-admin guard that revoke-then-promote
    // fails. Refusing the combination means there is no order to document and
    // no order to get wrong.
    await spareAdmin();
    const response = await handleAdminPatch(
      store,
      BOSS,
      `{"sub":"${SPARE}","role":"viewer","revoked":true}`,
    );
    expect(response.status).toBe(400);
    expect((await readAppUser(db, SPARE))?.role).toBe('admin');
  });

  it('does not echo the submitted value back', async () => {
    // A rejected body must not become a reflected-input surface. The contract
    // fits in the sentence, so there is nothing to quote.
    const response = await handleAdminPatch(
      store,
      BOSS,
      '{"sub":"auth0|new","role":"<script>alert(1)</script>"}',
    );
    expect(await response.text()).not.toContain('script');
  });
});

describe('the last-admin guard, through the API', () => {
  it('answers 409 -- not 403 -- when the only admin demotes themselves', async () => {
    // 403 would mean "you may not do this". The caller may; the state of the
    // world refuses. Same distinction db/api.ts draws for a stale If-Match.
    const response = await handleAdminPatch(store, BOSS, `{"sub":"${BOSS}","role":"viewer"}`);
    expect(response.status).toBe(409);
    expect((await body(response))['error']).toBe(LAST_ADMIN_ERROR);
    expect((await readAppUser(db, BOSS))?.role).toBe('admin');
  });

  it('answers 409 when the only admin revokes themselves', async () => {
    const response = await handleAdminPatch(store, BOSS, `{"sub":"${BOSS}","revoked":true}`);
    expect(response.status).toBe(409);
    expect((await readAppUser(db, BOSS))?.revokedAt).toBeNull();
  });

  it('answers 409 when the only admin deletes themselves, BEFORE calling Auth0', async () => {
    // The pre-flight. Without it the irreversible call happens and the correct
    // refusal arrives afterwards, leaving an admin row whose identity can no
    // longer sign in and a deployment nobody can administer.
    const seen: string[] = [];
    const watching: Fetcher = (url, init) => {
      seen.push(`${init.method ?? 'GET'} ${url}`);
      return WORKING_TENANT(url, init);
    };
    const response = await handleAdminDelete(store, `{"sub":"${BOSS}"}`, {
      env: M2M,
      fetcher: watching,
    });
    expect(response.status).toBe(409);
    expect(seen, 'the tenant must not be called for a delete that will be refused').toEqual([]);
    expect(await readAppUser(db, BOSS)).not.toBeNull();
  });

  it('permits a handover once a second admin exists', async () => {
    await spareAdmin();
    const response = await handleAdminPatch(store, BOSS, `{"sub":"${BOSS}","role":"viewer"}`);
    expect(response.status).toBe(200);
  });
});

describe('DELETE', () => {
  it('REFUSES AND CHANGES NOTHING when Auth0 cannot be reached', async () => {
    // The state this deployment is in today. The row must survive: deleting it
    // alone would let the account sign in again as a fresh `pending` user,
    // which the panel would show as a new sign-up.
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await ensureAppUser(db, 'auth0|doomed', null);
      const response = await handleAdminDelete(store, '{"sub":"auth0|doomed"}', NO_MANAGEMENT);
      expect(response.status).toBe(503);
      expect((await body(response))['error']).toBe(DELETE_UNAVAILABLE_ERROR);
      expect(await readAppUser(db, 'auth0|doomed')).not.toBeNull();
      // The operator's half of the trade.
      expect(log).toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('tells the browser what to do instead, and nothing about the tenant', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await ensureAppUser(db, 'auth0|doomed', null);
      const text = await (
        await handleAdminDelete(store, '{"sub":"auth0|doomed"}', NO_MANAGEMENT)
      ).text();
      expect(text).toContain('Revoke');
      expect(text).toContain('Nothing was deleted');
      for (const leak of ['AUTH0_MANAGEMENT', 'tenant.example.test', 'client-grant']) {
        expect(text, leak).not.toContain(leak);
      }
    } finally {
      log.mockRestore();
    }
  });

  it('removes the row once Auth0 has accepted the delete', async () => {
    await ensureAppUser(db, 'auth0|gone', null);
    const response = await handleAdminDelete(store, '{"sub":"auth0|gone"}', {
      env: M2M,
      fetcher: WORKING_TENANT,
    });
    expect(response.status).toBe(200);
    expect(await body(response)).toEqual({ ok: true });
    expect(await readAppUser(db, 'auth0|gone')).toBeNull();
  });

  it('calls Auth0 BEFORE removing the row, never after', async () => {
    // The order is the design. If our row went first and the tenant then
    // refused, the account would still authenticate and the panel would show
    // a fresh pending sign-up.
    let rowAtCallTime: unknown = 'not-called';
    const watching: Fetcher = async (url, init) => {
      if (init.method === 'DELETE') rowAtCallTime = await readAppUser(db, 'auth0|gone');
      return WORKING_TENANT(url, init);
    };
    await ensureAppUser(db, 'auth0|gone', null);
    await handleAdminDelete(store, '{"sub":"auth0|gone"}', { env: M2M, fetcher: watching });
    expect(rowAtCallTime, 'the row must still exist when Auth0 is called').not.toBeNull();
    expect(rowAtCallTime).not.toBe('not-called');
  });

  it('answers 404 without calling Auth0 for a sub with no row', async () => {
    const seen: string[] = [];
    const watching: Fetcher = (url, init) => {
      seen.push(url);
      return WORKING_TENANT(url, init);
    };
    const response = await handleAdminDelete(store, '{"sub":"auth0|ghost"}', {
      env: M2M,
      fetcher: watching,
    });
    expect(response.status).toBe(404);
    expect(seen).toEqual([]);
  });

  it('answers 400 for a malformed target, and calls nothing', async () => {
    for (const payload of ['', '{}', '[]', '{"sub":""}', '{"sub":"a","role":"admin"}']) {
      const response = await handleAdminDelete(store, payload, NO_MANAGEMENT);
      expect(response.status, payload).toBe(400);
      expect((await body(response))['error']).toBe(INVALID_TARGET);
    }
  });

  it('refuses a sub longer than the cap before it becomes a query parameter', async () => {
    const response = await handleAdminDelete(
      store,
      JSON.stringify({ sub: 'a'.repeat(513) }),
      NO_MANAGEMENT,
    );
    expect(response.status).toBe(400);
  });
});
