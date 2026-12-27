// Deleting an Auth0 user, against a stubbed transport.
//
// READ THIS BEFORE READING A GREEN RUN AS "DELETE WORKS". It does not, and it
// cannot: as of 2026-09-10 this deployment has no `client-grant` for the
// Management API, so `deleteAuth0User` has never made a successful call
// against the real tenant and neither does anything below. What these tests
// pin is the SHAPE of every outcome -- especially that a failure deletes
// nothing, anywhere -- so the module is correct on the day the grant exists.
// server/auth/management.ts's header has the measured 403.
//
// A STUBBED `fetch`, INJECTED, NOT `vi.mock`ed. The transport is a parameter
// (`DeleteOptions.fetcher`), so these tests drive the real function rather than
// a module the mocker replaced -- and a refactor that stopped honouring the
// parameter would fail here rather than pass silently against a mock that is
// still installed.

import { beforeEach, describe, expect, it } from 'vitest';
import {
  deleteAuth0User,
  describeManagementFailure,
  readManagementConfig,
  type Fetcher,
  type ManagementEnv,
} from './management.ts';

const ENV: ManagementEnv = {
  AUTH0_DOMAIN: 'tenant.example.test',
  AUTH0_MANAGEMENT_CLIENT_ID: 'unit-test-m2m-id',
  AUTH0_MANAGEMENT_CLIENT_SECRET: 'unit-test-m2m-secret',
};

const SUB = 'auth0|000000000000000000000001';

/** Every URL the stub was asked for, so a test can assert what was NOT called. */
let calls: Array<{ url: string; method: string }>;

beforeEach(() => {
  calls = [];
  // The token cache is pinned to globalThis, exactly like the Auth0 client, so
  // it survives between test files in one worker. Cleared here rather than
  // left to chance: a token minted by one test satisfying another test's
  // "unauthorised" case would be a false green.
  delete (globalThis as { __ufrmAuth0Management?: unknown }).__ufrmAuth0Management;
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A transport that answers the token request and then the delete. */
function transport(token: Response, del: Response = new Response(null, { status: 204 })): Fetcher {
  return (url, init) => {
    calls.push({ url, method: init.method ?? 'GET' });
    return Promise.resolve(url.endsWith('/oauth/token') ? token.clone() : del.clone());
  };
}

const GOOD_TOKEN = (): Response => json(200, { access_token: 'a-token', expires_in: 86400 });

describe('readManagementConfig', () => {
  it('accepts a complete pair', () => {
    const result = readManagementConfig(ENV);
    expect(result.ok).toBe(true);
  });

  it('refuses each missing value by name, for the LOG', () => {
    for (const key of [
      'AUTH0_DOMAIN',
      'AUTH0_MANAGEMENT_CLIENT_ID',
      'AUTH0_MANAGEMENT_CLIENT_SECRET',
    ] as const) {
      const result = readManagementConfig({ ...ENV, [key]: undefined });
      expect(result.ok, key).toBe(false);
      if (!result.ok) expect(result.problem).toContain(key);
    }
  });

  it('DOES NOT FALL BACK to the application s own client credentials', () => {
    // Two reasons, and the first is the important one: the login client is a
    // regular web application, and granting it the Management API would give
    // the credential that signs users in the power to delete them. The second
    // is diagnosis -- a fallback turns "not configured, here is the remedy"
    // into "403 from Auth0 at delete time".
    const withAppClient = {
      ...ENV,
      AUTH0_MANAGEMENT_CLIENT_ID: undefined,
      AUTH0_MANAGEMENT_CLIENT_SECRET: undefined,
      // Present in the real environment; must be ignored here.
      AUTH0_CLIENT_ID: 'the-login-client',
      AUTH0_CLIENT_SECRET: 'the-login-secret',
    } as ManagementEnv;
    expect(readManagementConfig(withAppClient).ok).toBe(false);
  });
});

describe('deleteAuth0User', () => {
  it('refuses without credentials, and MAKES NO REQUEST AT ALL', async () => {
    // The state this deployment is actually in. The assertion that matters is
    // the second one: nothing was attempted, so nothing was half-done.
    const result = await deleteAuth0User(SUB, {
      env: { AUTH0_DOMAIN: 'tenant.example.test' },
      fetcher: transport(GOOD_TOKEN()),
    });
    expect(result).toMatchObject({ ok: false, reason: 'not-configured' });
    expect(calls).toEqual([]);
  });

  it('deletes, and path-encodes the sub', async () => {
    // An Auth0 `sub` contains `|`, which is not a legal path character. It can
    // also contain `/` and `.` -- `encodeURIComponent` is what stops a crafted
    // identifier re-targeting the request at a different Management endpoint.
    const result = await deleteAuth0User(SUB, { env: ENV, fetcher: transport(GOOD_TOKEN()) });
    expect(result).toEqual({ ok: true, outcome: 'deleted' });
    const del = calls.find((c) => c.method === 'DELETE');
    expect(del?.url).toBe(
      'https://tenant.example.test/api/v2/users/auth0%7C000000000000000000000001',
    );
  });

  it('strips this tenant s prefix from a namespaced row key before calling it', async () => {
    const env = { ...ENV, VERCEL_ENV: 'preview' };
    const result = await deleteAuth0User(`tenant.example.test|${SUB}`, {
      env,
      fetcher: transport(GOOD_TOKEN()),
    });
    expect(result).toEqual({ ok: true, outcome: 'deleted' });
    expect(calls.find((c) => c.method === 'DELETE')?.url).toBe(
      'https://tenant.example.test/api/v2/users/auth0%7C000000000000000000000001',
    );
  });

  it('MAKES NO REQUEST for a row that is another tenant s identity', async () => {
    // From a preview, a bare key is a PRODUCTION identity; asking the preview
    // tenant to delete it could remove an unrelated user with the same id.
    const env = { ...ENV, VERCEL_ENV: 'preview' };
    for (const key of [SUB, `other.example.test|${SUB}`]) {
      const result = await deleteAuth0User(key, { env, fetcher: transport(GOOD_TOKEN()) });
      expect(result, key).toMatchObject({ ok: false, reason: 'other-tenant' });
    }
    expect(calls).toEqual([]);
  });

  it('refuses to let a crafted sub escape the users collection', async () => {
    await deleteAuth0User('../clients/all', { env: ENV, fetcher: transport(GOOD_TOKEN()) });
    const del = calls.find((c) => c.method === 'DELETE');
    expect(del?.url).toBe('https://tenant.example.test/api/v2/users/..%2Fclients%2Fall');
    expect(del?.url).not.toContain('/clients/');
  });

  it('treats a 404 as SUCCESS, because the tenant not having the user is the goal', async () => {
    // Treating it as a failure would make a half-finished delete impossible to
    // finish: the second attempt would refuse and the app_user row would be
    // stranded forever.
    const result = await deleteAuth0User(SUB, {
      env: ENV,
      fetcher: transport(GOOD_TOKEN(), new Response(null, { status: 404 })),
    });
    expect(result).toEqual({ ok: true, outcome: 'already-absent' });
  });

  it('accepts a 200 as well as a 204', async () => {
    const result = await deleteAuth0User(SUB, {
      env: ENV,
      fetcher: transport(GOOD_TOKEN(), new Response(null, { status: 200 })),
    });
    expect(result).toEqual({ ok: true, outcome: 'deleted' });
  });

  it('reports the MISSING GRANT as unauthorised, with Auth0 s own sentence for the log', async () => {
    // The exact body the real tenant returns today. It names the remedy, which
    // is why it goes to the log verbatim -- and why it must never reach a
    // response body, since it names the tenant.
    const result = await deleteAuth0User(SUB, {
      env: ENV,
      fetcher: transport(
        json(403, {
          error: 'access_denied',
          error_description:
            'Client "abc" is not authorized to access resource server ' +
            '"https://tenant.example.test/api/v2/". You need to create a "client-grant" ' +
            'associated to this API.',
        }),
      ),
    });
    expect(result).toMatchObject({ ok: false, reason: 'unauthorised' });
    if (result.ok) throw new Error('unreachable');
    expect(result.detail).toContain('client-grant');
    expect(describeManagementFailure(result)).toContain('Nothing was deleted');
  });

  it('MAKES NO DELETE REQUEST when the token is refused', async () => {
    await deleteAuth0User(SUB, {
      env: ENV,
      fetcher: transport(json(403, { error: 'access_denied' })),
    });
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);
  });

  it('reports a 401 on the delete itself as unauthorised', async () => {
    const result = await deleteAuth0User(SUB, {
      env: ENV,
      fetcher: transport(GOOD_TOKEN(), json(401, { error: 'Unauthorized' })),
    });
    expect(result).toMatchObject({ ok: false, reason: 'unauthorised' });
  });

  it('reports a 500 from the tenant as unreachable, not as unauthorised', async () => {
    // The difference matters to whoever reads the log: one is a configuration
    // change, the other is "try again".
    const result = await deleteAuth0User(SUB, {
      env: ENV,
      fetcher: transport(GOOD_TOKEN(), json(500, { message: 'internal' })),
    });
    expect(result).toMatchObject({ ok: false, reason: 'unreachable' });
  });

  it('reports a thrown transport as unreachable rather than crashing the route', async () => {
    const result = await deleteAuth0User(SUB, {
      env: ENV,
      fetcher: () => Promise.reject(new Error('getaddrinfo ENOTFOUND')),
    });
    expect(result).toMatchObject({ ok: false, reason: 'unreachable' });
    if (result.ok) throw new Error('unreachable');
    expect(result.detail).toContain('ENOTFOUND');
  });

  it('reports a token response with no access_token as unreachable', async () => {
    const result = await deleteAuth0User(SUB, {
      env: ENV,
      fetcher: transport(json(200, { token_type: 'Bearer' })),
    });
    expect(result).toMatchObject({ ok: false, reason: 'unreachable' });
  });

  it('reuses a cached token rather than minting one per delete', async () => {
    const fetcher = transport(GOOD_TOKEN());
    await deleteAuth0User(SUB, { env: ENV, fetcher, nowMs: 0 });
    await deleteAuth0User('auth0|other', { env: ENV, fetcher, nowMs: 1000 });
    expect(calls.filter((c) => c.url.endsWith('/oauth/token'))).toHaveLength(1);
  });

  it('does NOT reuse a token past its lifetime, minus the skew', async () => {
    const fetcher = transport(json(200, { access_token: 'a-token', expires_in: 120 }));
    await deleteAuth0User(SUB, { env: ENV, fetcher, nowMs: 0 });
    // 120s lifetime minus 60s skew = valid until 60_000ms.
    await deleteAuth0User(SUB, { env: ENV, fetcher, nowMs: 61_000 });
    expect(calls.filter((c) => c.url.endsWith('/oauth/token'))).toHaveLength(2);
  });

  it('does NOT serve a token minted for a different tenant', async () => {
    // The cache is keyed by domain and client. Without that, rotating
    // `AUTH0_DOMAIN` would delete users from whichever tenant happened to
    // answer first.
    const fetcher = transport(GOOD_TOKEN());
    await deleteAuth0User(SUB, { env: ENV, fetcher, nowMs: 0 });
    await deleteAuth0User(SUB, {
      env: { ...ENV, AUTH0_DOMAIN: 'other.example.test' },
      fetcher,
      nowMs: 1000,
    });
    expect(calls.filter((c) => c.url.endsWith('/oauth/token'))).toHaveLength(2);
  });

  it('never puts a token in a result a caller could log to a body', async () => {
    const result = await deleteAuth0User(SUB, { env: ENV, fetcher: transport(GOOD_TOKEN()) });
    expect(JSON.stringify(result)).not.toContain('a-token');
  });
});

describe('describeManagementFailure', () => {
  it('names the remedy for a missing configuration, and points at Revoke', () => {
    const text = describeManagementFailure({
      ok: false,
      reason: 'not-configured',
      detail: 'AUTH0_MANAGEMENT_CLIENT_ID is not set',
    });
    expect(text).toContain('AUTH0_MANAGEMENT_CLIENT_ID');
    expect(text).toContain('delete:users');
    expect(text).toContain('Revoke');
  });

  it('says nothing was deleted, for every reason', () => {
    for (const reason of [
      'not-configured',
      'unauthorised',
      'unreachable',
      'other-tenant',
    ] as const) {
      const text = describeManagementFailure({ ok: false, reason, detail: 'x' });
      expect(text.toLowerCase(), reason).toContain('nothing');
    }
  });
});
