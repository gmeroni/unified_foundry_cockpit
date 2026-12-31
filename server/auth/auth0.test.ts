// The Auth0 configuration check, and the two claims this app makes about the SDK.
//
// THE CONFIGURATION HALF IS THE SAME SUBJECT THE PASSWORD GATE HAD: a
// deployment that cannot authenticate anybody must refuse everybody. It is
// tested the same way, one case per missing variable, because the SDK's own
// validation does not throw -- it logs and carries on with `undefined`, so
// without `readAuth0Config` there is nothing between a blank environment and a
// client that fails somewhere unpredictable.
//
// THE SDK HALF IS TWO ASSERTIONS ABOUT SOMEBODY ELSE'S CODE, and they are here
// because both are load-bearing and neither is stable by contract:
//
//   * `AUTH_ROUTES` is the allowlist ./gate.ts opens for. If it and the client's
//     own route table ever disagree, either a path is allowlisted that the SDK
//     does not answer (a hole with nothing behind it) or the LOGIN route is
//     gated (nobody can sign in, and the failure looks like a redirect loop).
//   * `beforeSessionSaved` is what keeps `amr` in the session. Without it the
//     SDK filters the standard claims out and `isPasskeyAuthentication` sees
//     `undefined` on every request -- which fails closed, so the symptom is
//     "nobody can log in" rather than "everybody can", but it is still a
//     deployment nobody can use and the cause is three layers down.

import { createHash } from 'node:crypto';
import { generateSessionCookie } from '@auth0/nextjs-auth0/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import {
  AUTH_ROUTES,
  AUTHORIZATION_PARAMETERS,
  auth0ClientFor,
  estimatedEntropyBits,
  extendSession,
  finishCallback,
  keepPasskeyEvidence,
  MIN_SECRET_ENTROPY_BITS,
  MIN_SECRET_LENGTH,
  projectSessionUser,
  readAuth0Config,
  SESSION_COOKIE,
  SESSION_IDLE_SECONDS,
  SESSION_SECONDS,
  SIGN_IN_PATH,
  type Auth0Env,
} from './auth0.ts';
import { AUTHN_METHODS_CLAIM, isPasskeyAuthentication, passkeyEvidence } from './passkey.ts';
import { FIXTURE_AUTH0_ENV, fixtureSessionCookie } from './fixture.ts';
import { E2E_AUTH0_SECRET, FIXTURE_AUTH0_SECRET } from './published-secrets.ts';

let logged: ReturnType<typeof vi.spyOn> | undefined;
afterEach(() => {
  logged?.mockRestore();
  logged = undefined;
});
function silenceLog(): void {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
}

/**
 * The i-th of a fixed sequence of 32-byte values that look random: SHA-256 of
 * a counter. Deterministic, unlike `randomBytes`, so the tests below give the
 * same answer on every run.
 */
function drawn(i: number, encoding: 'hex' | 'base64'): string {
  return createHash('sha256').update(`auth0-secret-draw-${i}`).digest(encoding);
}
describe('readAuth0Config accepts', () => {
  it('the fixture environment', () => {
    const result = readAuth0Config(FIXTURE_AUTH0_ENV);
    expect(result.ok).toBe(true);
  });

  it('a bare tenant hostname', () => {
    const result = readAuth0Config({ ...FIXTURE_AUTH0_ENV, AUTH0_DOMAIN: 'icfg-abc.eu.auth0.com' });
    expect(result.ok).toBe(true);
  });

  it('an http origin, because the e2e run is plain http on loopback', () => {
    const result = readAuth0Config({ ...FIXTURE_AUTH0_ENV, APP_BASE_URL: 'http://127.0.0.1:5273' });
    expect(result.ok).toBe(true);
  });
});

describe('readAuth0Config refuses', () => {
  // Each row is a deployment that must not authenticate anybody. The `problem`
  // is asserted as a substring rather than an equality so a reworded sentence
  // does not fail the test, but naming the WRONG variable does.
  const refusals: ReadonlyArray<readonly [string, Auth0Env, string]> = [
    ['no AUTH0_DOMAIN', { ...FIXTURE_AUTH0_ENV, AUTH0_DOMAIN: undefined }, 'AUTH0_DOMAIN'],
    ['an empty AUTH0_DOMAIN', { ...FIXTURE_AUTH0_ENV, AUTH0_DOMAIN: '' }, 'AUTH0_DOMAIN'],
    ['no AUTH0_CLIENT_ID', { ...FIXTURE_AUTH0_ENV, AUTH0_CLIENT_ID: undefined }, 'AUTH0_CLIENT_ID'],
    [
      'no AUTH0_CLIENT_SECRET',
      { ...FIXTURE_AUTH0_ENV, AUTH0_CLIENT_SECRET: undefined },
      'AUTH0_CLIENT_SECRET',
    ],
    ['no AUTH0_SECRET', { ...FIXTURE_AUTH0_ENV, AUTH0_SECRET: undefined }, 'AUTH0_SECRET'],
    ['no APP_BASE_URL', { ...FIXTURE_AUTH0_ENV, APP_BASE_URL: undefined }, 'APP_BASE_URL'],
    ['everything missing', {}, 'AUTH0_DOMAIN'],
  ];

  for (const [name, env, expected] of refusals) {
    it(`${name}, naming it for the log`, () => {
      const result = readAuth0Config(env);
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('unreachable');
      expect(result.problem).toContain(expected);
    });
  }

  it('an AUTH0_SECRET under the floor', () => {
    // A short secret encrypts a forgeable session cookie and nothing about the
    // running app looks different. The floor is the only thing that notices.
    const short = 'x'.repeat(MIN_SECRET_LENGTH - 1);
    const result = readAuth0Config({ ...FIXTURE_AUTH0_ENV, AUTH0_SECRET: short });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('unreachable');
    expect(result.problem).toContain('32-character minimum');
  });

  it('exactly the floor is accepted, so the boundary is where it says it is', () => {
    const exact = drawn(0, 'hex').slice(0, MIN_SECRET_LENGTH);
    expect(exact).toHaveLength(MIN_SECRET_LENGTH);
    expect(readAuth0Config({ ...FIXTURE_AUTH0_ENV, AUTH0_SECRET: exact }).ok).toBe(true);
  });

  it('a degenerate AUTH0_SECRET, however long', () => {
    for (const secret of [
      'x'.repeat(64),
      'ab'.repeat(32),
      'abcd'.repeat(16),
      '0123'.repeat(20),
      'x'.repeat(63) + 'y',
      'a'.repeat(16) + 'b'.repeat(16),
    ]) {
      const result = readAuth0Config({ ...FIXTURE_AUTH0_ENV, AUTH0_SECRET: secret });
      expect(result.ok, secret).toBe(false);
      if (result.ok) throw new Error('unreachable');
      expect(result.problem).toContain('repetitive');
    }
  });

  it('accepts real random secrets in the shapes people generate', () => {
    // `openssl rand -hex 32` is what Auth0 documents; base64 is the other
    // common shape. Fixed draws, not fresh random bytes, so a run can never
    // fail by luck; many of them, so the floor is not passing by luck either.
    for (let i = 0; i < 2000; i += 1) {
      for (const secret of [
        drawn(i, 'hex'),
        drawn(i, 'base64'),
        drawn(i, 'hex').slice(0, MIN_SECRET_LENGTH),
      ]) {
        expect(readAuth0Config({ ...FIXTURE_AUTH0_ENV, AUTH0_SECRET: secret }).ok, secret).toBe(
          true,
        );
      }
    }
    expect(estimatedEntropyBits(drawn(0, 'hex'))).toBeGreaterThan(200);
  });

  it('leaves a wide margin under the lowest-scoring short random secret', () => {
    // The estimate of a 32-character random string varies by tens of bits; a
    // floor near its typical score refuses real secrets now and then. Across
    // these draws the lowest must clear the floor by 16 bits or more.
    let lowest = Infinity;
    for (let i = 0; i < 20000; i += 1) {
      lowest = Math.min(lowest, estimatedEntropyBits(drawn(i, 'hex').slice(0, MIN_SECRET_LENGTH)));
    }
    expect(lowest).toBeGreaterThanOrEqual(MIN_SECRET_ENTROPY_BITS + 16);
  });

  // THE PUBLISHED SECRETS. Both are in this public repository, so a
  // deployment using either accepts cookies anybody can mint. They are
  // accepted only where nobody else can be sent a cookie: loopback and the
  // reserved `.test` TLD, which is where the unit and e2e runs live.
  for (const [name, secret] of [
    ['the unit fixture secret', FIXTURE_AUTH0_SECRET],
    ['the e2e secret', E2E_AUTH0_SECRET],
  ] as const) {
    it(`${name} on a reachable origin`, () => {
      for (const origin of ['https://cockpit.example.com', 'https://preview-x.vercel.app']) {
        const result = readAuth0Config({
          ...FIXTURE_AUTH0_ENV,
          AUTH0_SECRET: secret,
          APP_BASE_URL: origin,
        });
        expect(result.ok, origin).toBe(false);
        if (result.ok) throw new Error('unreachable');
        expect(result.problem).toContain('published');
      }
    });

    it(`${name} is still accepted on loopback and .test, where the tests run`, () => {
      for (const origin of [
        'http://127.0.0.1:5273',
        'http://localhost:3000',
        'https://cockpit.test',
      ]) {
        expect(
          readAuth0Config({ ...FIXTURE_AUTH0_ENV, AUTH0_SECRET: secret, APP_BASE_URL: origin }).ok,
          origin,
        ).toBe(true);
      }
    });
  }

  it('a published secret on a host that merely contains .test', () => {
    const result = readAuth0Config({
      ...FIXTURE_AUTH0_ENV,
      AUTH0_SECRET: FIXTURE_AUTH0_SECRET,
      APP_BASE_URL: 'https://cockpit.test.example.com',
    });
    expect(result.ok).toBe(false);
  });

  // The domain is concatenated into `https://${domain}/...` by the SDK, so a
  // value that is not a bare hostname builds a URL pointing somewhere else. The
  // Auth0 skill lists the first of these as a common mistake; the rest are the
  // ones that are not mistakes.
  const badDomains = [
    'https://tenant.auth0.com',
    'http://tenant.auth0.com',
    'tenant.auth0.com/',
    'tenant.auth0.com/path',
    'tenant.auth0.com?x=1',
    'tenant.auth0.com#f',
    'evil.test\\@tenant.auth0.com',
    'evil.test@tenant.auth0.com',
    'tenant.auth0.com:443',
    'localhost',
    '.tenant.auth0.com',
    'tenant.auth0.com.',
    '-tenant.auth0.com',
    'tenant.auth0.com ',
    ' tenant.auth0.com',
    'tenant.auth0.com,evil.test',
  ];

  for (const domain of badDomains) {
    it(`the domain ${JSON.stringify(domain)}`, () => {
      const result = readAuth0Config({ ...FIXTURE_AUTH0_ENV, AUTH0_DOMAIN: domain });
      expect(result.ok).toBe(false);
    });
  }

  // APP_BASE_URL becomes the callback and post-logout URL. A relative value, a
  // non-http scheme, or one carrying a path/query/credentials is refused rather
  // than normalised, because normalising is where a redirect target gets
  // decided by accident.
  const badBaseUrls = [
    '127.0.0.1:5273',
    '/app',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'https://cockpit.example.test/app',
    'https://cockpit.example.test/?x=1',
    'https://cockpit.example.test/#f',
    'https://user:pass@cockpit.example.test/',
    'not a url',
  ];

  for (const url of badBaseUrls) {
    it(`the base URL ${JSON.stringify(url)}`, () => {
      const result = readAuth0Config({ ...FIXTURE_AUTH0_ENV, APP_BASE_URL: url });
      expect(result.ok).toBe(false);
    });
  }
});

describe('the client this app builds', () => {
  const config = (() => {
    const result = readAuth0Config(FIXTURE_AUTH0_ENV);
    if (!result.ok) throw new Error('the fixture environment must be valid');
    return result.config;
  })();

  it('answers exactly the routes AUTH_ROUTES allowlists', () => {
    // THE ASSERTION THAT KEEPS THE ALLOWLIST HONEST. `routes` is `private` in
    // the SDK's declaration, so reading it needs a cast -- which is the point:
    // there is no supported way to ask the client what it answers, so the only
    // alternative to this cast is a hard-coded copy of the SDK's defaults that
    // rots silently. A cast that fails loudly beats a constant that does not.
    const declared = (auth0ClientFor(config) as unknown as { routes: Record<string, string> })
      .routes;

    for (const [name, path] of Object.entries(AUTH_ROUTES)) {
      expect(declared[name], `the SDK's ${name} route`).toBe(path);
    }
  });

  it('keeps the session options the security argument rests on', () => {
    // THE GAP A CODE REVIEW FOUND. Four `Auth0Client` options carried a
    // paragraph of reasoning in ./auth0.ts and no test at all, and each
    // survived being flipped with the whole suite green. These are the ones
    // the constructed client actually exposes; the two it does not are
    // handled in the test below, honestly rather than by pretending.
    //
    //   * `rolling: true` with a 12-hour idle limit and a 7-day ceiling. The
    //     gate extends it through `extendSession`, not the SDK middleware.
    //   * the `__Host-` prefix is REFUSED by a browser if the cookie carries a
    //     `Domain`, which is what stops a sibling `*.vercel.app` deployment --
    //     somebody else's -- setting a cookie that shadows this one.
    //   * `secure: true` is FORCED rather than sniffed from `appBaseUrl`, and
    //     a `__Host-` cookie without it is refused outright.
    //
    // READ THROUGH A CAST, like `routes` above and for the same reason: there
    // is no supported way to ask a client what it was configured with, so the
    // choice is a cast that fails loudly or a hard-coded copy of the SDK's
    // defaults that rots silently. The shape is asserted BEFORE the values, so
    // an SDK that moves them fails with "re-find these" rather than passing
    // vacuously on four `undefined`s.
    const client = auth0ClientFor(config) as unknown as {
      sessionStore?: {
        rolling?: boolean;
        absoluteDuration?: number;
        inactivityDuration?: number;
        sessionCookieName?: string;
        cookieConfig?: { secure?: boolean; sameSite?: string; path?: string };
      };
      transactionStore?: { cookieOptions?: { secure?: boolean; sameSite?: string } };
    };

    const store = client.sessionStore;
    expect(store, 'the SDK no longer exposes a session store; re-find these options').toBeDefined();
    expect(store?.cookieConfig, 'the SDK moved cookieConfig; re-find it').toBeDefined();

    // ROLLING: 12 hours idle, 7 days at most. Both numbers are restated so
    // moving either is a diff somebody has to justify.
    expect(store?.rolling).toBe(true);
    expect(store?.inactivityDuration).toBe(SESSION_IDLE_SECONDS);
    expect(SESSION_IDLE_SECONDS).toBe(12 * 60 * 60);

    // THE VALUE, NOT JUST THE WIRING. `toBe(SESSION_SECONDS)` alone is a
    // tautology -- doubling the constant moves both sides and the assertion
    // stays green, which a mutation run demonstrated. Both are asserted: that
    // the option was passed, and that the number is still ONE WEEK. It was
    // eight hours until 2026-10-05; `SESSION_SECONDS` carries the argument for
    // the change, and this line is the deliberate re-statement that makes
    // moving it a diff somebody has to justify rather than a silent tune.
    expect(store?.absoluteDuration).toBe(SESSION_SECONDS);
    expect(SESSION_SECONDS).toBe(7 * 24 * 60 * 60);

    expect(store?.sessionCookieName).toBe(SESSION_COOKIE);
    expect(store?.sessionCookieName?.startsWith('__Host-')).toBe(true);
    expect(store?.cookieConfig?.secure).toBe(true);
    expect(store?.cookieConfig?.sameSite).toBe('lax');
    expect(store?.cookieConfig?.path).toBe('/');

    // The short-lived state/PKCE cookie. `Lax` is correct here because the
    // callback is a top-level GET navigation, which a Lax cookie IS sent on.
    expect(client.transactionStore?.cookieOptions?.secure).toBe(true);
    expect(client.transactionStore?.cookieOptions?.sameSite).toBe('lax');
  });

  it('forces `secure` over an http base URL, which is the case that distinguishes it', () => {
    // THE ASSERTION ABOVE CANNOT SEE THIS ONE. The fixture's `APP_BASE_URL` is
    // https, and the SDK derives `secure` from the base URL's protocol -- so
    // deleting `secure: true` from ./auth0.ts leaves `cookieConfig.secure`
    // true anyway and the test stays green. A mutation run showed exactly
    // that.
    //
    // The case the option exists for is an HTTP base URL: the e2e suite runs
    // the whole app on `http://127.0.0.1:5273`, where the sniff would give
    // `false` -- and a `__Host-` cookie without `Secure` is refused by the
    // browser outright, so the suite would not be exercising the cookie
    // production sets. Chromium treats loopback as trustworthy, so a `Secure`
    // cookie IS stored there. This is the only configuration in which the
    // forcing is observable, which is why it gets its own case.
    const httpResult = readAuth0Config({
      ...FIXTURE_AUTH0_ENV,
      APP_BASE_URL: 'http://127.0.0.1:5273/',
    });
    if (!httpResult.ok) throw new Error('an http origin must still be a valid configuration');

    const overHttp = auth0ClientFor(httpResult.config) as unknown as {
      sessionStore?: { cookieConfig?: { secure?: boolean } };
    };
    expect(
      overHttp.sessionStore?.cookieConfig?.secure,
      'a __Host- cookie without Secure is refused by the browser outright',
    ).toBe(true);
  });

  it('cannot check two options, and here is what covers them instead', () => {
    // `beforeSessionSaved` AND `enableAccessTokenEndpoint` ARE NOT
    // INTROSPECTABLE. Measured, not assumed: the constructed client's own
    // property names are exactly `middleware`, `routes`, `transactionStore`,
    // `sessionStore` and `provider` (`middleware` arrived with @auth0/nextjs-auth0 4.35). Neither option appears on any of them -- the SDK closes
    // over both -- so there is no cast that reaches them and no assertion this
    // file can make. Saying so is the point; a test that asserted
    // `undefined === undefined` would look like coverage and be worse than
    // nothing.
    const client = auth0ClientFor(config) as unknown as Record<string, unknown>;
    expect(Object.getOwnPropertyNames(client).sort()).toEqual([
      'middleware',
      'provider',
      'routes',
      'sessionStore',
      'transactionStore',
    ]);

    // WHAT COVERS THEM ANYWAY:
    //
    //   * `enableAccessTokenEndpoint: false` is defence in depth, and the
    //     ACTUAL control is one layer up. `/auth/access-token` is not in
    //     `AUTH_ROUTES`, so ./gate.ts never hands the SDK a request for it and
    //     the path is gated like `/nonsense` -- which ./gate.test.ts asserts
    //     directly ("gates every SDK route this app does not mount"). The flag
    //     regressing would not open the endpoint; the allowlist regressing
    //     would, and that is tested.
    //   * `beforeSessionSaved` has NO equivalent second layer, and this is the
    //     honest gap in the file. Losing it means the SDK filters `amr` out of
    //     the session and `isPasskeyAuthentication` sees `undefined` on every
    //     request -- which fails CLOSED (nobody signs in) rather than open, so
    //     it is an availability regression rather than a security one, and it
    //     is caught by the first real sign-in and by `npm run check:gate`'s
    //     "a passkey session is accepted" check against the production build.
    //     `keepPasskeyEvidence` and `projectSessionUser` are unit-tested below;
    //     what is untested is that the client was handed them.
    expect(AUTH_ROUTES).not.toHaveProperty('accessToken');
  });

  it('does not answer the endpoints this app never asked for', () => {
    // The SDK's table has twenty-one entries. These four are the ones with a
    // real cost: an access-token endpoint hands a credential to the browser, and
    // the embedded passkey endpoints are a second authentication surface beside
    // Universal Login. None is in AUTH_ROUTES, so ./gate.ts never hands the SDK
    // a request for them -- this asserts the other half, that we have not
    // allowlisted them by forgetting to look.
    const notAllowlisted = [
      'accessToken',
      'profile',
      'passkeyRegister',
      'passwordlessStart',
      'connectAccount',
      'mfaAssociate',
    ];
    for (const name of notAllowlisted) {
      expect(Object.keys(AUTH_ROUTES), name).not.toContain(name);
    }
  });

  it('is the same instance for the same configuration', () => {
    // Two clients would mean two discovery caches and two sets of transaction
    // state, and Next re-evaluates modules on every hot update -- which is why
    // the instance is pinned to globalThis rather than to a module `let`.
    expect(auth0ClientFor(config)).toBe(auth0ClientFor(config));
  });

  it('is a NEW instance when the configuration changes', () => {
    // Otherwise a test that stubs the environment, or a deployment whose secret
    // is rotated in place, keeps serving a client built from the old values.
    const other = readAuth0Config({ ...FIXTURE_AUTH0_ENV, AUTH0_CLIENT_ID: 'a-different-client' });
    if (!other.ok) throw new Error('unreachable');
    expect(auth0ClientFor(other.config)).not.toBe(auth0ClientFor(config));
  });
});

describe('what a login asks for', () => {
  it('asks for no refresh token, which nothing here uses', () => {
    // `offline_access` put a refresh token in every session cookie, and a
    // refresh token outlives sign-out.
    expect(AUTHORIZATION_PARAMETERS.scope.split(' ')).not.toContain('offline_access');
    expect(AUTHORIZATION_PARAMETERS.scope.split(' ').sort()).toEqual([
      'email',
      'openid',
      'profile',
    ]);
    expect(AUTHORIZATION_PARAMETERS.prompt).toBe('login');
  });
});

describe('the callback', () => {
  const config = (() => {
    const result = readAuth0Config(FIXTURE_AUTH0_ENV);
    if (!result.ok) throw new Error(result.problem);
    return result.config;
  })();

  it('answers a callback with no parameters with the sign-in page, not a 500', async () => {
    // Through the real client: the SDK refuses the missing `state` before any
    // network call, and the hook turns that refusal into a redirect.
    silenceLog();
    const client = auth0ClientFor(config);
    const response = await client.middleware(new NextRequest('https://cockpit.test/auth/callback'));
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`https://cockpit.test${SIGN_IN_PATH}`);
  });

  it('logs the reason and tells the browser nothing', async () => {
    silenceLog();
    const response = finishCallback(new Error('The state parameter is missing.'), {}, config);
    expect(response.status).toBe(303);
    expect(await response.text()).not.toContain('state');
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('state parameter'));
  });

  it('goes where the login meant to on success', () => {
    const response = finishCallback(null, { returnTo: '/contract?x=1' }, config);
    expect(response.headers.get('location')).toBe('https://cockpit.test/contract?x=1');
    expect(finishCallback(null, {}, config).headers.get('location')).toBe('https://cockpit.test/');
  });

  it('never leaves the origin, whatever returnTo says', () => {
    for (const returnTo of [
      'https://evil.test/',
      '//evil.test/x',
      'https://cockpit.test.evil.test/',
    ]) {
      expect(finishCallback(null, { returnTo }, config).headers.get('location'), returnTo).toBe(
        'https://cockpit.test/',
      );
    }
  });
});

describe('extendSession', () => {
  it('rewrites the session cookie with a deadline no later than the idle limit', async () => {
    const config = (() => {
      const result = readAuth0Config(FIXTURE_AUTH0_ENV);
      if (!result.ok) throw new Error(result.problem);
      return result.config;
    })();
    const client = auth0ClientFor(config);
    const cookie = await fixtureSessionCookie(['swk']);
    const request = new NextRequest('https://cockpit.test/contract', {
      headers: { cookie: `${SESSION_COOKIE}=${cookie}` },
    });
    const session = await client.getSession(request);
    if (session === null) throw new Error('the fixture cookie did not decrypt');

    const response = NextResponse.next();
    await extendSession(client, request, response, session);

    // The SDK also expires any stale chunk cookies (`__0`, `__1`...) with an
    // empty value; only the cookies that carry the session are about expiry.
    const written = response.cookies
      .getAll()
      .filter((c) => c.name.startsWith(SESSION_COOKIE) && c.value !== '');
    expect(written.length, 'no session cookie was written').toBeGreaterThan(0);
    for (const c of written) {
      expect(c.maxAge).toBeGreaterThan(SESSION_IDLE_SECONDS - 60);
      expect(c.maxAge).toBeLessThanOrEqual(SESSION_IDLE_SECONDS);
    }
  });

  it('never extends past the absolute limit after sign-in', async () => {
    const config = (() => {
      const result = readAuth0Config(FIXTURE_AUTH0_ENV);
      if (!result.ok) throw new Error(result.problem);
      return result.config;
    })();
    const client = auth0ClientFor(config);
    const nowSeconds = Math.floor(Date.now() / 1000);
    // Signed in a week ago less one hour: one hour of life left, however busy.
    const cookie = await generateSessionCookie(
      {
        user: { sub: 'auth0|old', [AUTHN_METHODS_CLAIM]: ['passkey'] },
        tokenSet: { accessToken: 'a', idToken: 'i', expiresAt: 0 },
        internal: { sid: 'old-session', createdAt: nowSeconds - SESSION_SECONDS + 3600 },
      },
      { secret: FIXTURE_AUTH0_SECRET },
    );
    const request = new NextRequest('https://cockpit.test/contract', {
      headers: { cookie: `${SESSION_COOKIE}=${cookie}` },
    });
    const session = await client.getSession(request);
    if (session === null) throw new Error('the fixture cookie did not decrypt');

    const response = NextResponse.next();
    await extendSession(client, request, response, session);
    const written = response.cookies
      .getAll()
      .filter((c) => c.name.startsWith(SESSION_COOKIE) && c.value !== '');
    expect(written.length).toBeGreaterThan(0);
    for (const c of written) expect(c.maxAge).toBeLessThanOrEqual(3600);
  });
});

describe('the session projection', () => {
  it('keeps amr, which is the whole reason the hook exists', () => {
    // Without the hook the SDK calls `filterDefaultIdTokenClaims`, which drops
    // the standard claims -- `amr` among them -- and every request then sees
    // `undefined`. That fails closed, so the symptom is "nobody can sign in",
    // which is safe and completely opaque.
    const projected = projectSessionUser({ sub: 'auth0|1', amr: ['swk'] });
    expect(projected['amr']).toEqual(['swk']);
  });

  it('keeps the sub, which is the only value the role table is keyed by', () => {
    expect(projectSessionUser({ sub: 'auth0|1' }).sub).toBe('auth0|1');
  });

  it('drops every claim this app did not ask for', () => {
    // A POSITIVE PROJECTION, not a filter. The session lives in a cookie the
    // browser holds and sends on every request, so what goes in it is decided
    // here rather than by whatever a tenant Action happens to add later.
    const projected = projectSessionUser({
      sub: 'auth0|1',
      email: 'someone@example.test',
      email_verified: true,
      name: 'Someone',
      amr: ['swk'],
      [AUTHN_METHODS_CLAIM]: ['passkey'],
      picture: 'https://example.test/p.png',
      'https://example.test/roles': ['admin'],
      nickname: 'nick',
      updated_at: '2026-01-01',
    });

    expect(Object.keys(projected).sort()).toEqual([
      'amr',
      'email',
      'email_verified',
      AUTHN_METHODS_CLAIM,
      'name',
      'sub',
    ]);
    // ONE Action claim is wanted; every OTHER one is still dropped. The
    // namespaced roles claim above is the case that matters -- a tenant that
    // starts asserting authorisation must not have it land in this session.
    expect(projected['https://example.test/roles']).toBeUndefined();
  });

  it('carries the Action claim through, or the gate judges undefined', () => {
    // THE REGRESSION THIS PINS COST A PRODUCTION OUTAGE IN THE OTHER DIRECTION.
    // The projection is an allowlist, so a claim absent from it is dropped
    // before the session is saved. Adding the Action to the tenant WITHOUT
    // adding the key here would leave `passkeyEvidence` reading `undefined` and
    // refusing every user -- with the Action installed, deployed, and visibly
    // running in the Auth0 logs. Nothing else would look wrong.
    const projected = projectSessionUser({
      sub: 'auth0|1',
      [AUTHN_METHODS_CLAIM]: ['passkey'],
    });

    expect(projected[AUTHN_METHODS_CLAIM]).toEqual(['passkey']);
    expect(isPasskeyAuthentication(passkeyEvidence(projected))).toBe(true);
  });

  it('keeps email_verified only as a real boolean', () => {
    expect(projectSessionUser({ sub: 'auth0|1', email_verified: false })['email_verified']).toBe(
      false,
    );
    for (const odd of ['true', 1, null, undefined]) {
      // Not a boolean on purpose: the SDK's type says boolean, a token need not.
      const projected = projectSessionUser({
        sub: 'auth0|1',
        email_verified: odd as unknown as boolean,
      });
      expect('email_verified' in projected, String(odd)).toBe(false);
    }
  });

  it('omits an absent email rather than storing undefined', () => {
    const projected = projectSessionUser({ sub: 'auth0|1', amr: ['swk'] });
    expect('email' in projected).toBe(false);
  });

  it('leaves everything except the user untouched', () => {
    // `tokenSet` carries the ID token the SDK needs for `id_token_hint` on
    // logout. Projecting the whole session rather than the user would break
    // signing out, which is the one flow nobody tests by hand.
    const session = {
      user: { sub: 'auth0|1', amr: ['swk'], picture: 'x' },
      tokenSet: { accessToken: 'a', idToken: 'i', expiresAt: 1 },
      internal: { sid: 's', createdAt: 2 },
    };
    const kept = keepPasskeyEvidence(session);
    expect(kept.tokenSet).toEqual(session.tokenSet);
    expect(kept.internal).toEqual(session.internal);
    expect(kept.user).toEqual({ sub: 'auth0|1', amr: ['swk'] });
  });
});
