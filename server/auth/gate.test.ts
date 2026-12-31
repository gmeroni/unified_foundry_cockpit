// The gate's decision, path by path.
//
// CALLED DIRECTLY, with a real `NextRequest` and reading a real `NextResponse` --
// the same shape db/api.test.ts uses for `handleStateRequest`, and for the same
// reason: `proxy.ts` hands Next exactly this function and hands back exactly
// this response, so this exercises the production path rather than a harness's
// impression of it. What it CANNOT show is that Next still invokes `proxy.ts` at
// all; that is a file convention, so nothing imports it. e2e/gate.spec.ts is the
// half that drives a real server, and it is not optional.
//
// THE ALLOWLIST GETS A CASE PER ENTRY AND A CASE PER NEAR-MISS. `proxy.ts`
// deliberately exports no `matcher`, so this function is the entire boundary
// between an outsider and 23 client projects. A `startsWith` where an equality
// belongs -- `/auth/login` as a prefix rather than an exact match -- makes
// `/auth/login-as-admin` public, and nothing about the running app looks
// different.
//
// THE SESSIONS ARE REAL. `fixtureSessionCookie` in ./fixture.ts mints them with
// `generateSessionCookie` from `@auth0/nextjs-auth0/testing`, encrypted with
// the same secret and read back by the same `decrypt` a production request goes
// through. So `amr: ['pwd']` is a genuine input to the real check rather than a
// stub of it, and the difference between the session that is admitted and the
// session that is refused is exactly one claim.

import { NextRequest, NextResponse } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_PATHS,
  contentSecurityPolicy,
  gate,
  hasOnlyAllowedAuthParams,
  isAuthRoute,
  isPublicAsset,
  isPublicPath,
  PUBLIC_PATHS,
  REAUTH_COOKIE,
  safeReturnTo,
  securityHeaders,
} from './gate.ts';
import {
  AUTH_ROUTES,
  DENIED_PATH,
  LOGIN_PATH,
  SESSION_COOKIE,
  SESSION_IDLE_SECONDS,
  SIGN_IN_PATH,
} from './auth0.ts';
import { FIXTURE_AUTH0_ENV, fixtureActionSessionCookie, fixtureSessionCookie } from './fixture.ts';
import { AUTHN_METHODS_CLAIM } from './passkey.ts';

const ORIGIN = 'https://cockpit.example.test';

/** A request, optionally carrying a session cookie value and one more `name=value` cookie. */
function request(
  path: string,
  {
    cookie,
    alsoCookie,
    method = 'GET',
    headers = {},
  }: {
    cookie?: string;
    alsoCookie?: string;
    method?: string;
    headers?: Record<string, string>;
  } = {},
): NextRequest {
  const cookies = [
    ...(cookie === undefined ? [] : [`${SESSION_COOKIE}=${cookie}`]),
    ...(alsoCookie === undefined ? [] : [alsoCookie]),
  ];
  return new NextRequest(new URL(path, ORIGIN), {
    method,
    headers: {
      ...headers,
      ...(cookies.length === 0 ? {} : { cookie: cookies.join('; ') }),
    },
  });
}

/** A session this gate accepts: a real cookie carrying a platform-passkey `amr`. */
function passkeyCookie(): Promise<string> {
  return fixtureSessionCookie(['swk']);
}

/** `NextResponse.next()` marks itself with this header; a redirect or a JSON body does not. */
function isPassThrough(response: NextResponse): boolean {
  return response.headers.get('x-middleware-next') === '1';
}

// `gate` logs once per refused request, which is deliberate and loud. Silenced
// so a passing run is quiet, and kept as a spy so the tests can assert the log
// HAPPENED -- an operator with no log line and a client with no explanation is
// the worst of both.
let logged: ReturnType<typeof vi.spyOn> | undefined;

afterEach(() => {
  logged?.mockRestore();
  logged = undefined;
});

function silenceLog(): ReturnType<typeof vi.spyOn> {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  return logged;
}

describe('isPublicPath', () => {
  const PUBLIC = [
    '/auth/login',
    '/auth/callback',
    '/auth/logout',
    '/denied',
    '/sign-in',
    '/robots.txt',
    '/_next/static/chunks/main.js',
  ];
  const GATED = [
    '/',
    '/capacity',
    '/demand',
    '/contract',
    '/data',
    '/admin',
    '/no-access',
    '/api/state',
    '/api/admin/users',
    '/_next/data/build/index.json',
  ];

  for (const path of PUBLIC) {
    it(`lets ${path} through`, () => {
      expect(isPublicPath(path)).toBe(true);
    });
  }

  for (const path of GATED) {
    it(`gates ${path}`, () => {
      expect(isPublicPath(path)).toBe(false);
    });
  }

  it('gates `/no-access`, which is the one that looks like it should be public', () => {
    // It is the page a PENDING user is sent to, so the instinct is to allowlist
    // it beside `/denied`. That would be wrong, and the difference is the whole
    // reason there are two pages: a `/denied` visitor holds a session the GATE
    // refuses, so a gated page could never be shown to them. A `/no-access`
    // visitor holds a session the gate ACCEPTS -- only the role refuses -- so
    // the page is reachable while gated, and allowlisting it would advertise
    // to an anonymous crawler that this deployment has an approval queue.
    expect(isPublicPath('/no-access')).toBe(false);
  });

  it('gates every SDK route this app does not mount', () => {
    // The SDK's handler matches twenty-one exact paths. Three are mounted; a
    // prefix allowlist of `/auth/` would have opened the other eighteen,
    // including an access-token endpoint and an embedded-passkey surface, plus
    // every one a future SDK version adds.
    const unmounted = [
      '/auth/profile',
      '/auth/access-token',
      '/auth/backchannel-logout',
      '/auth/connect-account',
      '/auth/passkey/register',
      '/auth/mfa/enroll',
    ];
    for (const path of unmounted) expect(isPublicPath(path), path).toBe(false);
  });

  it('gates the SDK portal prefixes the session settings keep unmounted', () => {
    // The gate hands `auth0.middleware()` ONLY the exact `AUTH_ROUTES`, and
    // extends the rolling session itself (`extendSession` in ./auth0.ts), so
    // `/me/` and `/my-org/` -- the hosted My Account and My Organization
    // portals, which are NOT under `/auth/` -- never become reachable. This is
    // the assertion that comment leans on.
    for (const path of ['/me', '/me/settings', '/my-org', '/my-org/members']) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });

  it('gates near-misses of every exact entry', () => {
    // The bypasses a `startsWith` would open. Each of these is a real URL an
    // attacker can type, and every one of them would be public if the
    // allowlist entries were prefixes rather than exact matches.
    const nearMisses = [
      '/login-as-admin',
      '/auth/login-as-admin',
      '/auth/loginx',
      '/auth/login/../../api/state',
      '/auth/callback-hijack',
      '/denied-not-really',
      '/denied/../api/state',
      '/sign-in-x',
      '/sign-inx',
      '/sign-in/more',
      '/Sign-in',
      '/sign-in/../api/state',
      '/robots.txt.map',
      '/admin-panel',
    ];
    for (const path of nearMisses) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });

  it('gates a percent-encoded traversal as the path it really is', async () => {
    // `new URL()` decodes `%2E%2E` to `..` and collapses it, so the gate sees
    // `/api/state` and answers 401. Driven through `gate`, because feeding
    // `isPublicPath` the raw string would never be what the gate receives.
    for (const path of ['/denied/%2E%2E/api/state', '/sign-in/%2E%2E/api/state']) {
      expect(new URL(path, ORIGIN).pathname, path).toBe('/api/state');
      const response = await gate(request(path), { env: FIXTURE_AUTH0_ENV, isDev: false });
      expect(response.status, path).toBe(401);
    }
  });

  it('passes an encoded-slash traversal under the static prefix only as an asset', async () => {
    // `%2F` stays encoded, so the prefix holds and the gate treats it as a static
    // asset (framework answers 404). It must carry no session data or CSP.
    const response = await gate(request('/_next/static/..%2F..%2Fapi%2Fstate'), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    expect(isPassThrough(response)).toBe(true);
    expect(response.headers.get('content-security-policy')).toBeNull();
  });

  it('gates the static prefix itself, and anything that merely looks like it', () => {
    expect(isPublicAsset('/_next/static/chunks/main.js')).toBe(true);
    for (const path of ['/_next/static', '/_next/staticx/a.js', '/x/_next/static/a.js']) {
      expect(isPublicAsset(path), path).toBe(false);
    }
  });

  it('does NOT allowlist the image optimiser', () => {
    // `/_next/image` takes a `url` parameter and fetches it server-side, so
    // allowlisting it hands an unauthenticated caller a fetch primitive and a
    // content-type oracle. This app ships no `next/image` at all.
    expect(isPublicPath('/_next/image?url=%2Ffoo.png&w=64&q=75')).toBe(false);
    expect(isPublicAsset('/_next/image')).toBe(false);
  });

  it('treats a single trailing slash as the same path', () => {
    // Next normalises `/denied/` to `/denied` before routing, and this makes
    // that true HERE rather than inherited -- so a change to
    // `skipTrailingSlashRedirect` cannot turn `/denied/` into a gated path
    // that redirects to itself.
    expect(isPublicPath('/denied/')).toBe(true);
    expect(isPublicPath('/sign-in/')).toBe(true);
    expect(isPublicPath('/auth/login/')).toBe(true);
    expect(isPublicPath('//denied')).toBe(false);
  });

  it('is the union of the three lists, with nothing outside them', () => {
    // The property `isPublicPath`'s docblock claims. If a fourth source of
    // public-ness is ever added without being folded in here, this fails.
    for (const path of [...PUBLIC_PATHS, ...AUTH_PATHS]) {
      expect(isPublicPath(path), path).toBe(true);
    }
    expect(AUTH_PATHS).toEqual(Object.values(AUTH_ROUTES));
    expect(isAuthRoute('/auth/login')).toBe(true);
    expect(isAuthRoute('/auth/login/more')).toBe(false);
  });
});

describe('the login route is public, and is not simply handed over', () => {
  // `handleLogin` in the SDK forwards every query parameter except `returnTo`
  // into Auth0's `/authorize`. The route MUST be public -- login cannot
  // complete otherwise -- so without a filter it is an open proxy for
  // authorization parameters, from anyone on the internet.
  const FORWARDED = [
    'screen_hint=login',
    'screen_hint=none',
    'screen_hint=SIGNUP',
    'screen_hint=',
    'screen_hint=signup&screen_hint=signup',
    'screen_hint=signup&connection=x',
    'returnTo=%2Fa&returnTo=%2Fb',
    'connection=Username-Password-Authentication',
    'prompt=none',
    'login_hint=someone%40example.test',
    'organization=org_abc',
    'audience=https%3A%2F%2Fexample.test%2Fapi',
    'invitation=inv_abc',
  ];

  for (const query of FORWARDED) {
    it(`refuses /auth/login?${query}`, () => {
      expect(hasOnlyAllowedAuthParams(new URL(`/auth/login?${query}`, ORIGIN))).toBe(false);
    });
  }

  it('allows the parameters this app itself sends', () => {
    expect(hasOnlyAllowedAuthParams(new URL('/auth/login?returnTo=%2Fcapacity', ORIGIN))).toBe(
      true,
    );
    expect(hasOnlyAllowedAuthParams(new URL('/auth/login', ORIGIN))).toBe(true);
  });

  it('allows screen_hint=signup, the one value /sign-in sends, and only that value', () => {
    for (const path of ['/auth/login', '/auth/logout']) {
      expect(hasOnlyAllowedAuthParams(new URL(`${path}?screen_hint=signup`, ORIGIN)), path).toBe(
        true,
      );
    }
    const both = new URL('/auth/login?returnTo=%2Fcapacity&screen_hint=signup', ORIGIN);
    expect(hasOnlyAllowedAuthParams(both)).toBe(true);
  });

  it('refuses returnTo ALONGSIDE a forwarded parameter', () => {
    // The bypass a "does it contain returnTo" check would leave open.
    expect(hasOnlyAllowedAuthParams(new URL('/auth/login?returnTo=%2F&connection=x', ORIGIN))).toBe(
      false,
    );
  });

  it('refuses prototype-property names, which an `in` check would admit', () => {
    for (const name of ['__proto__', 'constructor', 'toString']) {
      expect(hasOnlyAllowedAuthParams(new URL(`/auth/login?${name}=signup`, ORIGIN)), name).toBe(
        false,
      );
    }
  });

  it('exempts the callback, whose query is the authorization server s response', () => {
    // `code`, `state`, `iss` and `error` are not this app's to filter. The SDK
    // validates `state` against the transaction cookie, which is the check
    // that matters there.
    const callback = new URL(
      `${AUTH_ROUTES.callback}?code=abc&state=xyz&iss=https%3A%2F%2Ft`,
      ORIGIN,
    );
    expect(hasOnlyAllowedAuthParams(callback)).toBe(true);
  });

  it('refuses the forwarded parameter through `gate`, not only through the predicate', async () => {
    silenceLog();
    const response = await gate(request('/auth/login?screen_hint=login'), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    expect(response.status).toBe(303);
    expect(isPassThrough(response)).toBe(false);
  });

  it('lets screen_hint=signup through `gate` to the SDK, not to the sign-in page', async () => {
    // The sign-up door. A 303 to /sign-in here would be a loop for the page that
    // sent the visitor to this route.
    const response = await gate(request('/auth/login?screen_hint=signup'), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    const location = new URL(response.headers.get('location') ?? '', ORIGIN);
    expect(location.pathname).not.toBe(SIGN_IN_PATH);
  });

  it('does not remember the login route itself as a place to return to', async () => {
    // Without this, refusing `/auth/login?connection=x` redirects to
    // `/sign-in?returnTo=%2Fauth%2Flogin`, and the page's doors would send the
    // visitor round the login route for nothing. A login route is not a
    // destination; it is the way to one.
    silenceLog();
    const response = await gate(request('/auth/login?connection=x'), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    const location = new URL(response.headers.get('location') ?? '', ORIGIN);
    expect(location.pathname).toBe(SIGN_IN_PATH);
    expect(location.searchParams.get('returnTo')).toBeNull();
  });

  it('does not remember any public path as a place to return to', async () => {
    // `/denied` and `/robots.txt` answer without a session, so they can only
    // reach the refusal path when the deployment is misconfigured -- and
    // "sign in, then we will show you robots.txt" is not a promise worth
    // making.
    silenceLog();
    for (const path of ['/denied', '/sign-in', '/robots.txt']) {
      const response = await gate(request(path), {
        env: { ...FIXTURE_AUTH0_ENV, AUTH0_SECRET: undefined },
        isDev: false,
      });
      // Both are served, not refused -- they are read before the config. This
      // asserts the pair stays that way, which is what makes the clause above
      // belt-and-braces rather than load-bearing.
      expect(isPassThrough(response), path).toBe(true);
    }
  });
});

describe('gate, with no session', () => {
  it('redirects a browser to the sign-in page, carrying where it was going', async () => {
    const response = await gate(request('/capacity'), { env: FIXTURE_AUTH0_ENV, isDev: false });
    expect(response.status).toBe(303);
    const location = new URL(response.headers.get('location') ?? '');
    expect(location.pathname).toBe(SIGN_IN_PATH);
    expect(location.searchParams.get('returnTo')).toBe('/capacity');
  });

  it('serves /sign-in itself without a session and without redirecting', async () => {
    const response = await gate(request('/sign-in?returnTo=%2Fcapacity'), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    expect(isPassThrough(response)).toBe(true);
  });

  it('sends a deployment that cannot authenticate anybody to /sign-in too', async () => {
    silenceLog();
    const response = await gate(request('/capacity'), {
      env: { ...FIXTURE_AUTH0_ENV, AUTH0_SECRET: undefined },
      isDev: false,
    });
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe(SIGN_IN_PATH);
  });

  it('answers an API caller 401 with a fixed sentence and no data', async () => {
    const response = await gate(request('/api/state'), { env: FIXTURE_AUTH0_ENV, isDev: false });
    expect(response.status).toBe(401);
    const body = await response.text();
    expect(body).not.toContain('projects');
    expect(body).not.toContain('rateConfig');
    expect(JSON.parse(body).error).toContain('Not signed in');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('does not remember a subresource as the place to return to', async () => {
    // Found by watching a dev server log: a browser asks for `/favicon.ico`
    // unprompted, and a gate that remembered it landed the user on a 404 after
    // signing in.
    const response = await gate(
      request('/favicon.ico', { headers: { 'sec-fetch-dest': 'image' } }),
      { env: FIXTURE_AUTH0_ENV, isDev: false },
    );
    const location = new URL(response.headers.get('location') ?? '');
    expect(location.searchParams.get('returnTo')).toBeNull();
  });

  it('does not promise to re-send a POST after signing in', async () => {
    const response = await gate(request('/api/nonsense', { method: 'POST' }), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    // An API path, so a 401 rather than a redirect -- and nothing remembered.
    expect(response.status).toBe(401);
  });

  it('serves the client bundle with nosniff and NOTHING else', async () => {
    const response = await gate(request('/_next/static/chunks/main.js'), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    expect(isPassThrough(response)).toBe(true);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    // A CSP on a `.js` file governs nothing and would carry a nonce nothing on
    // that response can use.
    expect(response.headers.get('content-security-policy')).toBeNull();
    expect(response.headers.get('x-robots-tag')).toBeNull();
  });
});

describe('gate, with a session', () => {
  it('lets a passkey session through, with the nonce on the request', async () => {
    const response = await gate(request('/capacity', { cookie: await passkeyCookie() }), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    expect(isPassThrough(response)).toBe(true);
    const csp = response.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("frame-ancestors 'none'");
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
  });

  it('extends the rolling session on every admitted request', async () => {
    // The idle limit only rolls if something rewrites the cookie: the SDK's
    // middleware never sees these paths, so the gate does it.
    const response = await gate(request('/capacity', { cookie: await passkeyCookie() }), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    expect(isPassThrough(response)).toBe(true);
    const written = response.cookies
      .getAll()
      .filter((c) => c.name.startsWith(SESSION_COOKIE) && c.value !== '');
    expect(written.length, 'the session cookie was not re-issued').toBeGreaterThan(0);
    for (const c of written) {
      expect(c.maxAge).toBeGreaterThan(SESSION_IDLE_SECONDS - 60);
      expect(c.maxAge).toBeLessThanOrEqual(SESSION_IDLE_SECONDS);
    }
  });

  it('does not re-issue a session it refuses', async () => {
    silenceLog();
    const response = await gate(
      request('/api/state', { cookie: await fixtureSessionCookie(['pwd']) }),
      {
        env: FIXTURE_AUTH0_ENV,
        isDev: false,
      },
    );
    const written = response.cookies
      .getAll()
      .filter((c) => c.name.startsWith(SESSION_COOKIE) && c.value !== '');
    expect(written).toEqual([]);
  });

  it('REFUSES A PASSWORD LOGIN, and sends a browser to /denied rather than looping', async () => {
    // The tenant is supposed to have no password connection, and that is a
    // dashboard setting anyone with the dashboard can change with no diff.
    // This is the half of the rule that lives in git.
    //
    // 403 AND `/denied`, NOT 401 AND `/auth/login`: Auth0 still holds its own
    // session, so a redirect back to the login route returns a fresh code,
    // which mints the same refused session, forever.
    const log = silenceLog();
    const response = await gate(
      request('/capacity', { cookie: await fixtureSessionCookie(['pwd']) }),
      {
        env: FIXTURE_AUTH0_ENV,
        isDev: false,
      },
    );
    expect(response.status).toBe(303);
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe(DENIED_PATH);
    expect(log).toHaveBeenCalled();
  });

  it('refuses a password login on an API path with 403, not 401', async () => {
    silenceLog();
    const response = await gate(
      request('/api/state', { cookie: await fixtureSessionCookie(['pwd']) }),
      {
        env: FIXTURE_AUTH0_ENV,
        isDev: false,
      },
    );
    expect(response.status).toBe(403);
  });

  it('refuses a password login even when a passkey is present too', async () => {
    // `["pwd","swk","mfa"]` is a STRONGER login than a passkey alone, and this
    // deployment refuses it anyway: a password login is evidence the tenant
    // has drifted from "no password connection". A policy choice, stated.
    silenceLog();
    const response = await gate(
      request('/api/state', { cookie: await fixtureSessionCookie(['pwd', 'swk', 'mfa']) }),
      { env: FIXTURE_AUTH0_ENV, isDev: false },
    );
    expect(response.status).toBe(403);
  });

  it('accepts a roaming authenticator as well as a platform one', async () => {
    const response = await gate(request('/', { cookie: await fixtureSessionCookie(['hwk']) }), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    expect(isPassThrough(response)).toBe(true);
  });

  it('refuses every malformed amr', async () => {
    silenceLog();
    for (const amr of [undefined, null, 'swk', [], ['swk', 42], ['otp'], ['mfa'], ['pop'], {}]) {
      const response = await gate(
        request('/api/state', { cookie: await fixtureSessionCookie(amr) }),
        {
          env: FIXTURE_AUTH0_ENV,
          isDev: false,
        },
      );
      expect(response.status, JSON.stringify(amr)).toBe(403);
    }
  });

  it('refuses a cookie encrypted with a DIFFERENT secret', async () => {
    // A forged or replayed session from another deployment. The SDK's own
    // decrypt is what refuses it; this asserts the gate turns that into a
    // refusal rather than a 500.
    silenceLog();
    const foreign = await fixtureSessionCookie(
      ['swk'],
      'auth0|elsewhere',
      'a-different-48-character-secret-for-another-app!',
    );
    const response = await gate(request('/api/state', { cookie: foreign }), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    expect(response.status).toBe(401);
  });

  it('refuses a cookie that is not a JWE at all', async () => {
    silenceLog();
    const response = await gate(request('/api/state', { cookie: 'not-a-token' }), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    expect(response.status).toBe(401);
  });
});

describe('gate, judging the Action claim the way access.ts does', () => {
  // THE BUG THIS BLOCK PINS, seen on production 3 times out of 3 on 2026-12-16:
  // the first session after a passkey SIGN-UP landed on /denied, and signing in
  // again with the same passkey worked. The gate read only `amr`, which Auth0
  // does not send; ./access.ts reads the post-login Action's claim first. Two
  // checks judging two different claims, and the gate runs first.
  //
  // A sign-up is a WebAuthn REGISTRATION, not an authentication, and Auth0's
  // docs say a passkey created at sign-up is not reported the way a passkey
  // log-in is. So that session may carry no evidence at all. It is not refused
  // for using the wrong method: it is sent to log in once, interactively
  // (`prompt: login`), and comes back with real evidence.

  it('admits a session whose Action claim names a passkey and that carries no amr', async () => {
    const response = await gate(
      request('/capacity', { cookie: await fixtureActionSessionCookie(['passkey']) }),
      { env: FIXTURE_AUTH0_ENV, isDev: false },
    );
    expect(isPassThrough(response)).toBe(true);
  });

  it('judges the Action claim OVER amr, so a password on the claim is refused', async () => {
    // The same precedence as `passkeyEvidence`. If the gate kept its own rule,
    // this session would pass the gate on `amr` and be refused by access.ts --
    // the inconsistency that caused the bug, the other way round.
    silenceLog();
    const response = await gate(
      request('/capacity', { cookie: await fixtureActionSessionCookie(['pwd'], { amr: ['swk'] }) }),
      { env: FIXTURE_AUTH0_ENV, isDev: false },
    );
    expect(response.status).toBe(303);
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe(DENIED_PATH);
    expect(response.cookies.get(REAUTH_COOKIE)).toBeUndefined();
  });

  for (const [label, cookie] of [
    ['an EMPTY Action claim', () => fixtureActionSessionCookie([])],
    ['no Action claim and no amr', () => fixtureSessionCookie(undefined)],
  ] as const) {
    it(`sends a session with ${label} to log in again, once, instead of to /denied`, async () => {
      const log = silenceLog();
      const response = await gate(request('/capacity', { cookie: await cookie() }), {
        env: FIXTURE_AUTH0_ENV,
        isDev: false,
      });
      expect(response.status).toBe(303);
      const location = new URL(response.headers.get('location') ?? '');
      expect(location.pathname).toBe(LOGIN_PATH);
      expect(location.searchParams.get('returnTo')).toBe('/capacity');
      // THE MARKER IS WHAT MAKES IT "ONCE". `__Host-`, so Secure, path `/`,
      // no Domain; HttpOnly because no script needs it; Lax so it survives
      // the top-level redirect back from Auth0's domain.
      const marker = response.cookies.get(REAUTH_COOKIE);
      expect(marker?.value).toBe('1');
      expect(marker?.secure).toBe(true);
      expect(marker?.httpOnly).toBe(true);
      expect(marker?.path).toBe('/');
      expect(marker?.sameSite).toBe('lax');
      expect(marker?.maxAge).toBeGreaterThan(0);
      expect(log).toHaveBeenCalled();
    });
  }

  it('sends a SECOND evidence-free session to /denied rather than round again', async () => {
    // A tenant whose Action is not installed mints evidence-free sessions every
    // time. Without the marker that is a login loop the user can only escape
    // by giving up; with it, the second pass lands on the terminal page.
    silenceLog();
    const response = await gate(
      request('/capacity', {
        cookie: await fixtureActionSessionCookie([]),
        alsoCookie: `${REAUTH_COOKIE}=1`,
      }),
      { env: FIXTURE_AUTH0_ENV, isDev: false },
    );
    expect(response.status).toBe(303);
    expect(new URL(response.headers.get('location') ?? '').pathname).toBe(DENIED_PATH);
  });

  it('answers an evidence-free session on an API path with 403, and sets no marker', async () => {
    // `fetch` cannot follow a login round trip, and a 303 to HTML would be the
    // lie `refuse` exists to avoid. The page the user is on does the bounce.
    silenceLog();
    const response = await gate(
      request('/api/state', { cookie: await fixtureActionSessionCookie([]) }),
      { env: FIXTURE_AUTH0_ENV, isDev: false },
    );
    expect(response.status).toBe(403);
    expect(response.cookies.get(REAUTH_COOKIE)).toBeUndefined();
  });

  it('still sends a malformed claim to /denied: only ABSENT evidence earns a retry', async () => {
    silenceLog();
    for (const methods of ['passkey', ['passkey', 42], {}, ['federated'], ['otp']]) {
      const response = await gate(
        request('/capacity', { cookie: await fixtureActionSessionCookie(methods) }),
        { env: FIXTURE_AUTH0_ENV, isDev: false },
      );
      expect(
        new URL(response.headers.get('location') ?? '').pathname,
        JSON.stringify(methods),
      ).toBe(DENIED_PATH);
      expect(response.cookies.get(REAUTH_COOKIE), JSON.stringify(methods)).toBeUndefined();
    }
  });

  it('logs BOTH raw values, so one line says which claim was wrong', async () => {
    // The 2026-12-16 sign-up refusal could not be diagnosed from its log line,
    // because it described only the value the gate judged.
    const log = silenceLog();
    await gate(
      request('/capacity', { cookie: await fixtureActionSessionCookie(['pwd'], { amr: ['swk'] }) }),
      { env: FIXTURE_AUTH0_ENV, isDev: false },
    );
    const line = log.mock.calls.map((call: unknown[]) => call.join(' ')).join('\n');
    expect(line).toContain('amr=["swk"]');
    expect(line).toContain(`${AUTHN_METHODS_CLAIM}=["pwd"]`);
  });
});

describe('gate, misconfigured', () => {
  // The branch whose regression would be invisible. A deployment with no
  // `AUTH0_SECRET` must refuse EVERY request AND every login -- not serve them.
  const BROKEN: Array<[string, Partial<typeof FIXTURE_AUTH0_ENV>]> = [
    ['no AUTH0_DOMAIN', { AUTH0_DOMAIN: undefined }],
    ['an AUTH0_DOMAIN with a scheme', { AUTH0_DOMAIN: 'https://tenant.example.test' }],
    ['an AUTH0_DOMAIN with a path', { AUTH0_DOMAIN: 'tenant.example.test/evil' }],
    ['an AUTH0_DOMAIN with credentials', { AUTH0_DOMAIN: 'evil.test\\@tenant.example.test' }],
    ['no AUTH0_CLIENT_ID', { AUTH0_CLIENT_ID: undefined }],
    ['no AUTH0_CLIENT_SECRET', { AUTH0_CLIENT_SECRET: undefined }],
    ['no AUTH0_SECRET', { AUTH0_SECRET: undefined }],
    ['a short AUTH0_SECRET', { AUTH0_SECRET: 'too-short' }],
    ['no APP_BASE_URL', { APP_BASE_URL: undefined }],
    ['an APP_BASE_URL that is not an origin', { APP_BASE_URL: 'https://cockpit.test/somewhere' }],
    ['an empty AUTH0_SECRET', { AUTH0_SECRET: '' }],
  ];

  for (const [name, override] of BROKEN) {
    it(`refuses a gated page with ${name}`, async () => {
      const log = silenceLog();
      const env = { ...FIXTURE_AUTH0_ENV, ...override };
      const response = await gate(request('/capacity'), { env, isDev: false });
      expect(isPassThrough(response)).toBe(false);
      expect(response.status).toBe(303);
      // The operator's half of the trade: the reason reaches the log, never
      // the client.
      expect(log).toHaveBeenCalled();
    });

    it(`refuses the LOGIN ROUTE with ${name}, rather than half-working`, async () => {
      // A deployment that cannot authenticate anybody must not offer a login
      // that fails somewhere inside the SDK, in a shape nothing here chose.
      const log = silenceLog();
      const env = { ...FIXTURE_AUTH0_ENV, ...override };
      const response = await gate(request(AUTH_ROUTES.login), { env, isDev: false });
      expect(isPassThrough(response)).toBe(false);
      expect(log).toHaveBeenCalled();
    });

    it(`refuses /api/state with ${name}, and tells the client nothing`, async () => {
      const env = { ...FIXTURE_AUTH0_ENV, ...override };
      silenceLog();
      const response = await gate(request('/api/state'), { env, isDev: false });
      expect(response.status).toBe(401);
      const body = await response.text();
      expect(body).not.toContain('AUTH0');
      expect(body).not.toContain('tenant');
      expect(body).not.toContain('secret');
    });
  }

  it('still serves /robots.txt, /denied and /sign-in when it cannot authenticate anybody', async () => {
    // Both are read BEFORE the configuration, deliberately: neither carries
    // data, and `/denied` is the only exit from a refused session.
    const env = { ...FIXTURE_AUTH0_ENV, AUTH0_SECRET: undefined };
    for (const path of ['/robots.txt', DENIED_PATH, SIGN_IN_PATH]) {
      const response = await gate(request(path), { env, isDev: false });
      expect(isPassThrough(response), path).toBe(true);
    }
  });

  it('still serves the client bundle, because it is read before the configuration too', async () => {
    const env = { ...FIXTURE_AUTH0_ENV, AUTH0_SECRET: undefined };
    const response = await gate(request('/_next/static/chunks/main.js'), { env, isDev: false });
    expect(isPassThrough(response)).toBe(true);
  });
});

describe('the security headers', () => {
  it('are on a refusal, which is what a crawler actually receives', async () => {
    const response = await gate(request('/contract'), { env: FIXTURE_AUTH0_ENV, isDev: false });
    expect(response.headers.get('x-robots-tag')).toContain('noindex');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
  });

  it('isolate the origin, restrict features, and observe Trusted Types', async () => {
    const response = await gate(request('/contract'), { env: FIXTURE_AUTH0_ENV, isDev: false });
    expect(response.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(response.headers.get('permissions-policy')).toBe(
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    );
    expect(response.headers.get('reporting-endpoints')).toBe('csp-endpoint="/api/csp-report"');
    expect(response.headers.get('content-security-policy-report-only')).toBe(
      "require-trusted-types-for 'script'; report-to csp-endpoint",
    );
    expect(response.headers.get('content-security-policy')).not.toContain('trusted-types');
  });

  it('refuse a cross-site or same-site write to the API and let everything else through to the auth check', async () => {
    const send = (method: string, site?: string, path = '/api/state') =>
      gate(request(path, { method, headers: site ? { 'sec-fetch-site': site } : {} }), {
        env: FIXTURE_AUTH0_ENV,
        isDev: false,
      });
    expect((await send('PUT', 'cross-site')).status).toBe(403);
    expect((await send('POST', 'cross-site', '/api/csp-report')).status).toBe(403);
    // A sibling subdomain is same-site on a custom domain; the app never is.
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect((await send(method, 'same-site')).status, method).toBe(403);
    }
    expect((await send('PATCH', 'SAME-SITE', '/api/admin/users')).status).toBe(403);
    // Not a write from another origin: reaches the session check, which answers 401 unsigned.
    for (const site of ['same-origin', 'none', undefined]) {
      expect((await send('PUT', site)).status).toBe(401);
    }
    expect((await send('GET', 'cross-site')).status).toBe(401);
    expect((await send('GET', 'same-site')).status).toBe(401);
  });

  it('keep the URL out of the referer sent to the Auth0 tenant', async () => {
    // A path in this app names a client engagement, and the redirect this gate
    // issues is the one request that goes to a third party.
    const response = await gate(request('/contract'), { env: FIXTURE_AUTH0_ENV, isDev: false });
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('send HSTS only over https', () => {
    expect(securityHeaders(true)['Strict-Transport-Security']).toContain('max-age=63072000');
    expect(securityHeaders(false)['Strict-Transport-Security']).toBeUndefined();
  });

  it('read the proxy header rather than the URL, which is what Vercel sets', async () => {
    const overHttp = await gate(
      new NextRequest(new URL('/capacity', 'http://127.0.0.1:5273'), {
        headers: { 'x-forwarded-proto': 'https' },
      }),
      { env: FIXTURE_AUTH0_ENV, isDev: false },
    );
    expect(overHttp.headers.get('strict-transport-security')).toContain('max-age');
  });

  it('take only the FIRST value of a comma-joined x-forwarded-proto', async () => {
    // Behind two proxies the header is `https, http`. Trusting the last value
    // would drop HSTS on every request that passed through one.
    const response = await gate(
      new NextRequest(new URL('/capacity', 'http://127.0.0.1:5273'), {
        headers: { 'x-forwarded-proto': 'https, http' },
      }),
      { env: FIXTURE_AUTH0_ENV, isDev: false },
    );
    expect(response.headers.get('strict-transport-security')).toContain('max-age');
  });
});

describe('the content security policy', () => {
  it('nonces scripts and forbids framing in production', () => {
    const csp = contentSecurityPolicy('NONCE', false);
    expect(csp).toContain("script-src 'self' 'nonce-NONCE' 'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("'strict-dynamic' 'report-sample'");
    expect(csp).toContain('report-to csp-endpoint');
    // For browsers without `report-to`; the route accepts their content type.
    expect(csp).toContain('report-uri /api/csp-report');
    expect(csp).toContain('upgrade-insecure-requests');
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain("style-src 'self' 'unsafe-inline'");
  });

  it('does not name the Auth0 origin anywhere', () => {
    // Universal Login is a full-page NAVIGATION, and a CSP governs what a
    // document may LOAD. Nothing here fetches, embeds or frames the tenant, so
    // an entry would be a hole with no caller.
    const csp = contentSecurityPolicy('NONCE', false);
    expect(csp).not.toContain('auth0.com');
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain('frame-src');
  });

  it('relaxes exactly three directives in development, and no more', () => {
    const dev = contentSecurityPolicy('NONCE', true);
    expect(dev).toContain("'unsafe-eval'");
    expect(dev).toContain("style-src 'self' 'unsafe-inline'");
    expect(dev).not.toContain('upgrade-insecure-requests');
    // The ones that must NOT differ.
    expect(dev).toContain("frame-ancestors 'none'");
    expect(dev).toContain("object-src 'none'");
    expect(dev).toContain("form-action 'self'");
  });

  it('mints a different nonce per request', async () => {
    // READ OFF THE CSP, not off `x-nonce`. On a PASS-THROUGH the nonce goes to
    // the REQUEST -- `NextResponse.next({ request: { headers } })` -- because
    // that is where app/layout.tsx and Next's own script tagger read it from;
    // the response carries it only inside the policy. An earlier draft of this
    // test read `response.headers.get('x-nonce')`, got `null` from both calls,
    // and would have passed if `newNonce()` were replaced by a constant.
    const nonceOf = (csp: string | null): string => {
      const found = /'nonce-([A-Za-z0-9_-]+)'/.exec(csp ?? '');
      expect(found, 'the pass-through response must carry a nonced CSP').not.toBeNull();
      return found?.[1] ?? '';
    };

    const one = await gate(request('/', { cookie: await passkeyCookie() }), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    const two = await gate(request('/', { cookie: await passkeyCookie() }), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });

    const first = nonceOf(one.headers.get('content-security-policy'));
    expect(first).not.toBe('');
    expect(first).not.toBe(nonceOf(two.headers.get('content-security-policy')));
  });

  it('puts the SAME nonce on the request, which is where the render reads it', async () => {
    // `pass()` sets `x-nonce` and the CSP on the REQUEST as well as the
    // response, and both halves are load-bearing: app/layout.tsx reads
    // `x-nonce` for `<ThemeScript>`, and Next's `getScriptNonceFromHeader`
    // parses the request CSP to nonce its own chunks. A nonce in the policy
    // that the document never receives blocks every script in the app.
    const response = await gate(request('/', { cookie: await passkeyCookie() }), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    // Next encodes an overridden request header onto the response under this
    // prefix; it is how `NextResponse.next({ request })` is transported.
    const forwarded = response.headers.get('x-middleware-request-x-nonce');
    const inPolicy = /'nonce-([A-Za-z0-9_-]+)'/.exec(
      response.headers.get('content-security-policy') ?? '',
    )?.[1];
    expect(forwarded, 'the nonce must reach the render, not only the browser').toBe(inPolicy);
  });

  it('does not depend on NODE_ENV for WHICH PATHS are public', () => {
    // A draft had a `NODE_ENV`-keyed extra prefix in the allowlist. The
    // allowlist is a pure function of the path, and `isDev` reaches only the
    // CSP -- this is what says so.
    // `vi.stubEnv` RATHER THAN AN ASSIGNMENT THROUGH `any`. `NODE_ENV` is typed
    // as a literal union, so writing to it needs a cast -- and vitest has a
    // purpose-built helper that restores the original itself, which is both
    // typed and harder to leak out of the test.
    for (const value of ['development', 'production', 'test'] as const) {
      vi.stubEnv('NODE_ENV', value);
      expect(isPublicPath('/_next/webpack-hmr'), value).toBe(false);
      expect(isPublicPath('/api/state'), value).toBe(false);
    }
    vi.unstubAllEnvs();
  });
});

describe('safeReturnTo', () => {
  it('keeps a relative path, with its query', () => {
    expect(safeReturnTo('/capacity')).toBe('/capacity');
    expect(safeReturnTo('/demand?quarter=Q3.26&q=a')).toBe('/demand?quarter=Q3.26&q=a');
  });

  it('falls back to / for anything that is not a same-origin path', () => {
    for (const raw of [
      '//evil.com',
      '/\\evil',
      '/a\\b',
      'https://x',
      'javascript:alert(1)',
      'capacity',
      '/a\nb',
      '/a\u0000b',
      '/a\u007fb',
    ]) {
      expect(safeReturnTo(raw), JSON.stringify(raw)).toBe('/');
    }
  });

  it('falls back to / for the routes that would loop', () => {
    for (const raw of [
      '/auth/login',
      '/auth/logout?returnTo=%2F',
      '/auth/callback',
      '/auth',
      '/sign-in',
      '/sign-in/',
      '/sign-in?returnTo=%2Fx',
    ]) {
      expect(safeReturnTo(raw), raw).toBe('/');
    }
  });

  it('keeps a path that only resembles those routes', () => {
    for (const raw of ['/sign-inx', '/authors', '/sign-in-help']) {
      expect(safeReturnTo(raw), raw).toBe(raw);
    }
  });

  it('falls back to / for empty, null and undefined', () => {
    for (const raw of ['', null, undefined]) expect(safeReturnTo(raw)).toBe('/');
  });
});

describe('gate, /auth/login with a returnTo', () => {
  const env = { env: FIXTURE_AUTH0_ENV, isDev: false } as const;

  it('sends a returnTo that is not a safe app path to /sign-in, without starting a login', async () => {
    for (const returnTo of [
      '/auth/login',
      '/auth/logout',
      '/sign-in',
      'https://evil.example/',
      '//evil.example',
      '/\\evil',
    ]) {
      const response = await gate(
        request(`/auth/login?returnTo=${encodeURIComponent(returnTo)}`, {
          headers: { 'sec-fetch-site': 'same-origin' },
        }),
        env,
      );
      expect(response.status, returnTo).toBe(303);
      const location = new URL(response.headers.get('location') ?? '');
      expect(location.origin, returnTo).toBe(ORIGIN);
      expect(location.pathname, returnTo).toBe('/sign-in');
      expect(response.headers.get('set-cookie'), returnTo).toBeNull();
    }
  });
});

describe('gate, /auth/logout', () => {
  const env = { env: FIXTURE_AUTH0_ENV, isDev: false } as const;
  const refusedLogout = (r: NextResponse): void => {
    expect(r.status).toBe(303);
    expect(new URL(r.headers.get('location') ?? '').origin).toBe(ORIGIN);
    expect(new URL(r.headers.get('location') ?? '').pathname).toBe('/');
    expect(r.headers.get('clear-site-data')).toBeNull();
    expect(r.headers.get('set-cookie')).toBeNull();
  };

  it('refuses a cross-site or same-site navigation without signing out', async () => {
    for (const site of ['cross-site', 'same-site']) {
      refusedLogout(
        await gate(request('/auth/logout', { headers: { 'sec-fetch-site': site } }), env),
      );
    }
  });

  it('falls back to Origin and Referer when there is no Fetch Metadata', async () => {
    refusedLogout(
      await gate(request('/auth/logout', { headers: { origin: 'https://evil.example' } }), env),
    );
    refusedLogout(
      await gate(request('/auth/logout', { headers: { referer: 'https://evil.example/x' } }), env),
    );
  });

  it('signs out a same-origin navigation, with Clear-Site-Data', async () => {
    const cases: Record<string, string>[] = [
      { 'sec-fetch-site': 'same-origin' },
      { 'sec-fetch-site': 'none' },
      { referer: `${ORIGIN}/capacity` },
    ];
    for (const headers of cases) {
      const r = await gate(request('/auth/logout', { headers }), env);
      expect(r.headers.get('clear-site-data')).toBe('"storage"');
    }
  });

  it('refuses a returnTo that is not a same-origin relative path', async () => {
    for (const to of [
      'https://evil.example/',
      '//evil.example',
      '/\\evil.example',
      'x',
      '/auth/login',
    ]) {
      refusedLogout(
        await gate(
          request(`/auth/logout?returnTo=${encodeURIComponent(to)}`, {
            headers: { 'sec-fetch-site': 'same-origin' },
          }),
          env,
        ),
      );
    }
  });
});

describe('gate, /api/csp-report', () => {
  const env = { env: FIXTURE_AUTH0_ENV, isDev: false } as const;

  it('admits an unauthenticated POST with a reports content type, and nothing else', async () => {
    for (const type of ['application/csp-report', 'application/reports+json; charset=utf-8']) {
      const r = await gate(
        request('/api/csp-report', { method: 'POST', headers: { 'content-type': type } }),
        env,
      );
      expect(isPassThrough(r), type).toBe(true);
    }
    const refused: [string, string, Record<string, string>][] = [
      ['GET', '/api/csp-report', {}],
      ['PUT', '/api/csp-report', { 'content-type': 'application/csp-report' }],
      ['POST', '/api/csp-report', { 'content-type': 'application/json' }],
      ['POST', '/api/csp-report', {}],
      ['POST', '/api/csp-report/x', { 'content-type': 'application/csp-report' }],
      ['POST', '/api/state', { 'content-type': 'application/csp-report' }],
    ];
    for (const [method, path, headers] of refused) {
      const r = await gate(request(path, { method, headers }), env);
      expect(r.status, `${method} ${path}`).toBe(401);
    }
  });
});

describe('gate, response headers', () => {
  it('never echoes the nonce as a response header', async () => {
    const r = await gate(request('/auth/logout', { headers: { 'sec-fetch-site': 'cross-site' } }), {
      env: FIXTURE_AUTH0_ENV,
      isDev: false,
    });
    expect(r.headers.get('x-nonce')).toBeNull();
    const refused = await gate(request('/contract'), { env: FIXTURE_AUTH0_ENV, isDev: false });
    expect(refused.headers.get('x-nonce')).toBeNull();
  });
});
