// The admin route's WIRING, which is the one part `server/auth/admin-api.ts`'s
// own tests cannot see.
//
// WHAT IS BEING TESTED HERE AND NOWHERE ELSE:
//
//   * every method requires `admin`, including the READ;
//   * the refusal comes back untouched, before the store is opened;
//   * the ACTOR's `sub` reaches `handleAdminPatch`, because `updated_by` is
//     the only audit this table keeps and "an admin did it" is not an audit;
//   * the body is read as TEXT, so a malformed one is db/adminWire.ts's 400
//     rather than an exception the handler has to invent a status for.
//
// `admin-api.test.ts` drives the logic against a real database and knows
// nothing about `requireAccess`; this drives the guard and knows nothing about
// SQL. Between them the route has no untested line -- and neither could have
// caught a route that forgot to call the other.
//
// -------------------------------------------------------------------------
// THIS FILE IS ALSO A CANARY FOR THE VITEST GLOB
// -------------------------------------------------------------------------
//
// It is the first `app/**/*.test.ts` in the repository -- plain `.ts`, because
// a route handler has no JSX. Until vitest.config.ts was changed it would have
// matched NOTHING: the `node` project stopped at `server/`, and the `jsdom`
// project wants `.tsx`. It would have been collected by no runner, reported by
// none, and looked exactly like a passing test file in the tree.
//
// So if this file is ever quietly not running, the thing to check is the
// `include` list, and its comment says so from the other end. The cheapest
// verification is `npx vitest run app/api` -- which exits 1 with "No test
// files found" if the glob has been narrowed again.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../server/auth/auth0.ts';
import type { AppUser } from '../../../../db/roles.ts';

/**
 * The store and the access decision, both replaced.
 *
 * `vi.mock` ON server/auth/guard.ts SPECIFICALLY, and not on ./access.ts or
 * ./admin-api.ts. That module is the seam this app already has for exactly
 * this -- it exists to wire the pure decision to the process-wide store -- so
 * mocking it leaves BOTH real: the route still calls the real `requireAccess`
 * on whatever `Access` is supplied, and it still calls the real
 * `handleAdminList` / `handleAdminPatch` / `handleAdminDelete`. What is faked
 * is the database and the cookie, which are the two things a unit test has no
 * business opening.
 */
const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  adminStore: () => store(),
}));

const { DELETE, GET, PATCH } = await import('./route.ts');

const ADMIN: AppUser = {
  sub: 'auth0|admin',
  email: 'admin@example.test',
  role: 'admin',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: null,
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  revokedAt: null,
};

const VIEWER: AppUser = { ...ADMIN, sub: 'auth0|viewer', role: 'viewer' };

function req(method: string, body?: string): NextRequest {
  return new NextRequest('https://cockpit.test/api/admin/users', {
    method,
    ...(body === undefined ? {} : { body }),
  });
}

beforeEach(() => {
  access.mockReset();
  store.mockReset();
  // Any call to the store is a failure of the guard, so the default throws.
  // A test that legitimately needs one overrides it.
  store.mockRejectedValue(new Error('the store must not be opened for a refused request'));
});

/** Every method the route exports, so a new one cannot skip the table below. */
const METHODS = [
  ['GET', () => GET(req('GET'))],
  ['PATCH', () => PATCH(req('PATCH', '{"sub":"auth0|x","admin":true}'))],
  ['DELETE', () => DELETE(req('DELETE', '{"sub":"auth0|x"}'))],
] as const;

describe('every method requires admin', () => {
  const REFUSED: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['a password login', { status: 'wrong-method' }, 403],
    ['a revoked admin', { status: 'revoked', user: { ...ADMIN, revokedAt: 'x' } }, 403],
    ['a viewer', { status: 'signed-in', user: VIEWER }, 403],
    ['an editor', { status: 'signed-in', user: { ...VIEWER, role: 'editor' } }, 403],
    ['a pending sign-up', { status: 'signed-in', user: { ...VIEWER, role: 'pending' } }, 403],
    ['an unreachable store', { status: 'unavailable' }, 503],
  ];

  for (const [method, call] of METHODS) {
    for (const [who, decision, status] of REFUSED) {
      it(`${method} refuses ${who} with ${status}, and never opens the store`, async () => {
        access.mockResolvedValue(decision);
        const response = await call();
        expect(response.status).toBe(status);
        expect(store).not.toHaveBeenCalled();
      });
    }
  }

  it('GET is refused too, because the list IS the reconnaissance', async () => {
    // Stated separately from the table because it is the one somebody would
    // argue about: the user list is not client data, but it is the set of
    // people who can reach client data, plus their addresses.
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
    const response = await GET(req('GET'));
    expect(response.status).toBe(403);
  });

  it('tells a refused caller the same fixed sentence every other surface does', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
    const body = await (await GET(req('GET'))).text();
    expect(JSON.parse(body)).toEqual({ error: UNAUTHENTICATED_ERROR });
    // Nothing about roles, and nothing about this route existing at all.
    for (const leak of ['admin', 'viewer', 'role', 'app_user']) {
      expect(body.toLowerCase(), leak).not.toContain(leak);
    }
  });
});

describe('an admin gets through to the handler', () => {
  it('PATCH carries the ACTOR s sub, not the target s', async () => {
    // `updated_by` is the only audit this table keeps. A route that passed the
    // target's `sub` -- an easy transposition, since both are in scope --
    // would record every change as self-inflicted and nothing would look
    // wrong.
    //
    // THE FAKE HAS TO ANSWER THE READS, not just record the writes. The real
    // `setAppUserRole` selects the admins `FOR UPDATE`, then reads the target
    // row, and returns `no-such-user` before writing anything if that read is
    // empty -- so a fake returning `[]` for everything produces a 404 and an
    // assertion about an UPDATE that never happened. (It did, first time
    // round.) A row for the target and a second admin for the guard are the
    // minimum that gets the statement under test to run.
    const statements: Array<{ sql: string; params: unknown[] }> = [];
    const row = {
      sub: 'auth0|target',
      email: null,
      role: 'editor',
      created_at: 'now',
      updated_at: 'now',
      updated_by: null,
      last_seen_at: null,
      revoked_at: null,
    };
    const query = (sql: string, params: unknown[] = []): unknown[] => {
      statements.push({ sql, params });
      if (sql.includes('FOR UPDATE')) return [{ sub: 'auth0|admin' }, { sub: 'auth0|other' }];
      if (sql.trimStart().startsWith('SELECT')) return [row];
      if (sql.includes('UPDATE')) return [{ ...row, role: 'admin' }];
      return [];
    };

    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    store.mockResolvedValue({
      query,
      transact: (fn: (tx: { query: typeof query }) => unknown) => fn({ query }),
    });

    const response = await PATCH(req('PATCH', '{"sub":"auth0|target","admin":true}'));
    expect(response.status).toBe(200);

    // The UPDATE's parameters, in db/roles.ts's order: [sub, role, now, updatedBy].
    const update = statements.find((s) => s.sql.includes('UPDATE app_user SET role'));
    expect(update, 'the handler must have reached an UPDATE').toBeDefined();
    expect(update?.params[0]).toBe('auth0|target');
    expect(update?.params[3]).toBe('auth0|admin');
  });

  it('reads the body as text, so a malformed one is a 400 and not a throw', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    // The store is never reached: db/adminWire.ts refuses first, which is the
    // property being asserted.
    const response = await PATCH(req('PATCH', 'not json at all'));
    expect(response.status).toBe(400);
    expect(store).not.toHaveBeenCalled();
  });

  it('refuses a page grant from a non-admin, and never opens the store', async () => {
    // Edit on every page is not admin: granting is the panel's, and only an
    // admin's. server/auth/admin-api.test.ts drives the refusals past this guard.
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
    const response = await PATCH(
      req('PATCH', '{"sub":"auth0|x","page":"project_planning","level":"edit"}'),
    );
    expect(response.status).toBe(403);
    expect(store).not.toHaveBeenCalled();
  });

  it('refuses an oversized body with 413, declared or streamed, and never opens the store', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    const big = `{"sub":"${'x'.repeat(5000)}"}`;
    expect((await PATCH(req('PATCH', big))).status).toBe(413);
    expect((await DELETE(req('DELETE', big))).status).toBe(413);
    // No Content-Length: a streamed body is counted as it arrives.
    const chunks = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 5; i += 1) controller.enqueue(new Uint8Array(1024).fill(120));
        controller.close();
      },
    });
    const streamed = new NextRequest('https://cockpit.test/api/admin/users', {
      method: 'PATCH',
      body: chunks,
      duplex: 'half',
    } as ConstructorParameters<typeof NextRequest>[1]);
    expect((await PATCH(streamed)).status).toBe(413);
    expect(store).not.toHaveBeenCalled();
  });

  it('answers 400 for a DELETE with no body rather than throwing', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    const response = await DELETE(req('DELETE'));
    expect(response.status).toBe(400);
    expect(store).not.toHaveBeenCalled();
  });
});
