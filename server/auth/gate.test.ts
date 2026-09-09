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
// belongs -- `/login` as a prefix rather than an exact match -- makes
// `/api/login-as-admin` public, and nothing about the running app looks
// different.

import { NextResponse } from 'next/server';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contentSecurityPolicy, gate, isPublicPath, LOGIN_PATH, securityHeaders } from './gate.ts';
import { FIXTURE_ENV, tamperSignature } from './fixture.ts';
import { mintSession, readAuthConfig, SESSION_COOKIE, type AuthEnv } from './session.ts';

const ORIGIN = 'https://cockpit.example.test';

/** A request, optionally carrying a session cookie. */
function request(
  path: string,
  { cookie, method = 'GET' }: { cookie?: string; method?: string } = {},
): NextRequest {
  return new NextRequest(new URL(path, ORIGIN), {
    method,
    headers: cookie === undefined ? {} : { cookie: `${SESSION_COOKIE}=${cookie}` },
  });
}

/** A cookie this gate will accept, minted from the fixture environment. */
function validCookie(env: AuthEnv = FIXTURE_ENV): string {
  const config = readAuthConfig(env);
  if (!config.ok) throw new Error('the fixture environment must be valid');
  return mintSession(config.config);
}

/** `NextResponse.next()` marks itself with this header; a redirect or a JSON body does not. */
function isPassThrough(response: NextResponse): boolean {
  return response.headers.get('x-middleware-next') === '1';
}

// `gate` logs once per refused request when the deployment is misconfigured,
// which is deliberate and loud. Silenced so a passing run is quiet, and kept as
// a spy so the tests can assert the log HAPPENED -- an operator with no log line
// and a client with no explanation is the worst of both.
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
  const PUBLIC = ['/login', '/api/login', '/robots.txt', '/_next/static/chunks/main.js'];
  const GATED = [
    '/',
    '/capacity',
    '/demand',
    '/contract',
    '/data',
    '/api/state',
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

  it('gates near-misses of the two exact entries', () => {
    // The bypasses a `startsWith` would open. Each of these is a real URL an
    // attacker can type, and every one of them would be public if `/login` and
    // `/api/login` were prefixes rather than exact matches.
    const nearMisses = [
      '/login-as-admin',
      '/login/../api/state',
      '/api/login-as-admin',
      '/api/login/state',
      '/robots.txt.map',
      '/loginx',
    ];
    for (const path of nearMisses) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });

  it('treats a single trailing slash as the same path', () => {
    // Next normalises `/login/` to `/login` before routing, and this makes that
    // true HERE rather than inherited -- so a change to `skipTrailingSlashRedirect`
    // cannot turn `/login/` into a gated path that redirects to itself.
    expect(isPublicPath('/login/')).toBe(true);
    expect(isPublicPath('/')).toBe(false);
  });

  it('has NO development relaxation, so the environment cannot widen it', () => {
    // A draft had one: a dev-only `/_next/` prefix, on the assumption that
    // gating `next dev`'s hot-reload transport would fill every console. It was
    // keyed on NODE_ENV -- the one variable whose being wrong would have made it
    // a real hole -- and it turned out to buy nothing: `npm run test:e2e` passes
    // all sixteen specs with a clean console without it, and a dev server logs
    // `[HMR] connected`, because that channel is a WebSocket UPGRADE that Next
    // answers before routing.
    //
    // So `isPublicPath` takes the path and NOTHING else. This test is what says
    // so: a re-added environment parameter would not compile past it.
    expect(isPublicPath('/_next/data/build/index.json')).toBe(false);
    expect(isPublicPath('/_next/webpack-hmr')).toBe(false);
    expect(isPublicPath.length, 'isPublicPath takes the path and nothing else').toBe(1);
  });

  it('does not allowlist the image optimiser, which this app does not use', () => {
    // `/_next/image` was in PUBLIC_PREFIXES for one draft. It takes a `url` and
    // fetches it server-side, so allowlisting it hands an unauthenticated caller
    // a fetch primitive -- answered with no CSP and no `nosniff`, because that
    // branch adds no headers at all. This app ships no `next/image` (the favicon
    // is a data URI), so the entry protected nothing.
    //
    // A pathname, because that is all `gate` ever passes it -- the query is
    // stripped by `new URL(request.url).pathname`. The end-to-end version is
    // below: the optimiser's own URL, query and all, is refused by `gate`.
    expect(isPublicPath('/_next/image')).toBe(false);
    expect(isPublicPath('/_next/image/')).toBe(false);
  });

  it('refuses an image-optimiser request end to end', () => {
    const response = gate(
      new NextRequest(new URL('/_next/image?url=%2Fapi%2Fstate&w=16&q=1', ORIGIN)),
      { env: FIXTURE_ENV, isDev: false },
    );
    expect(response.status).toBe(303);
    expect(isPassThrough(response)).toBe(false);
  });
});

describe('gate with a valid session', () => {
  it('lets a gated page through', () => {
    const response = gate(request('/demand', { cookie: validCookie() }), {
      env: FIXTURE_ENV,
      isDev: false,
    });
    expect(isPassThrough(response)).toBe(true);
  });

  it('lets /api/state through', () => {
    const response = gate(request('/api/state', { cookie: validCookie() }), {
      env: FIXTURE_ENV,
      isDev: false,
    });
    expect(isPassThrough(response)).toBe(true);
  });
});

describe('gate without a session', () => {
  it('redirects a page to the login form, remembering where it was going', () => {
    const response = gate(request('/contract'), { env: FIXTURE_ENV, isDev: false });

    expect(response.status).toBe(303);
    const location = new URL(response.headers.get('location') ?? '');
    expect(location.pathname).toBe(LOGIN_PATH);
    expect(location.searchParams.get('next')).toBe('/contract');
    expect(isPassThrough(response)).toBe(false);
  });

  it('omits ?next for the cockpit, because it is the default', () => {
    const response = gate(request('/'), { env: FIXTURE_ENV, isDev: false });
    expect(new URL(response.headers.get('location') ?? '').searchParams.has('next')).toBe(false);
  });

  it('omits ?next for a non-GET, because it will not re-POST for you', () => {
    const response = gate(request('/demand', { method: 'POST' }), {
      env: FIXTURE_ENV,
      isDev: false,
    });
    expect(new URL(response.headers.get('location') ?? '').searchParams.has('next')).toBe(false);
  });

  it('omits ?next for anything that is not a document navigation', () => {
    // FOUND IN A DEV SERVER LOG, not by reasoning: the first line it printed was
    // `GET /login?next=%2Ffavicon.ico`. A browser asks for `/favicon.ico`
    // unprompted, the gate refused it like any other path, and remembered it --
    // so signing in landed the user on a 404 instead of the page they wanted.
    //
    // `Sec-Fetch-Dest` is the distinction: `image` for a favicon, `empty` for a
    // `next/link` prefetch or an RSC fetch, `style` for a stylesheet, and
    // `document` only for a real navigation.
    for (const dest of ['image', 'empty', 'style', 'script', 'font']) {
      const response = gate(
        new NextRequest(new URL('/favicon.ico', ORIGIN), { headers: { 'sec-fetch-dest': dest } }),
        { env: FIXTURE_ENV, isDev: false },
      );
      expect(new URL(response.headers.get('location') ?? '').searchParams.has('next'), dest).toBe(
        false,
      );
    }

    // And a real navigation still gets one, so this is not "never remember".
    const navigation = gate(
      new NextRequest(new URL('/demand', ORIGIN), { headers: { 'sec-fetch-dest': 'document' } }),
      { env: FIXTURE_ENV, isDev: false },
    );
    expect(new URL(navigation.headers.get('location') ?? '').searchParams.get('next')).toBe(
      '/demand',
    );
  });

  it('answers /api/state with 401 and not a redirect', async () => {
    // NOT a 303, and the reason is not cosmetic: `saveToServer` in
    // src/state/persistence.ts would FOLLOW a redirect, get the login page's
    // HTML, and report whatever `res.ok` said about it. A 401 lands in that
    // function's `!res.ok` branch, which keeps the edit and tells the user.
    const response = gate(request('/api/state'), { env: FIXTURE_ENV, isDev: false });

    expect(response.status).toBe(401);
    expect(response.status).not.toBe(303);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect((await response.json()) as { error: string }).toMatchObject({
      error: expect.stringContaining('Not signed in') as unknown as string,
    });
  });

  it('refuses a TAMPERED cookie', () => {
    // `tamperSignature` rather than a last-character flip, which decodes to the
    // same 32 bytes and is therefore not tampering -- see that helper.
    const tampered = tamperSignature(validCookie());
    const response = gate(request('/demand', { cookie: tampered }), {
      env: FIXTURE_ENV,
      isDev: false,
    });
    expect(response.status).toBe(303);
  });

  it('refuses a cookie signed with someone else`s secret', () => {
    const foreign = validCookie({
      AUTH_SECRET: 'a-completely-different-secret-over-32-chars',
      AUTH_PASSWORD_HASH: FIXTURE_ENV.AUTH_PASSWORD_HASH,
    });
    const response = gate(request('/demand', { cookie: foreign }), {
      env: FIXTURE_ENV,
      isDev: false,
    });
    expect(response.status).toBe(303);
  });

  it('still serves /login and /robots.txt', () => {
    for (const path of [LOGIN_PATH, '/robots.txt']) {
      expect(isPassThrough(gate(request(path), { env: FIXTURE_ENV, isDev: false })), path).toBe(
        true,
      );
    }
  });
});

describe('gate when the deployment is MISCONFIGURED', () => {
  // The direction that matters. A gate that opens when its configuration is
  // missing is worse than no gate, because it looks like one.
  const broken: ReadonlyArray<readonly [string, AuthEnv]> = [
    ['no AUTH_SECRET', { AUTH_PASSWORD_HASH: FIXTURE_ENV.AUTH_PASSWORD_HASH }],
    ['no AUTH_PASSWORD_HASH', { AUTH_SECRET: FIXTURE_ENV.AUTH_SECRET }],
    ['neither', {}],
  ];

  for (const [name, env] of broken) {
    it(`refuses a page with ${name}, even carrying a cookie that would otherwise verify`, () => {
      silenceLog();
      const response = gate(request('/demand', { cookie: validCookie() }), { env, isDev: false });

      expect(response.status).toBe(303);
      expect(isPassThrough(response)).toBe(false);
    });

    it(`refuses /api/state with ${name}`, () => {
      silenceLog();
      const response = gate(request('/api/state', { cookie: validCookie() }), {
        env,
        isDev: false,
      });
      expect(response.status).toBe(401);
    });
  }

  it('logs WHICH half is missing, against a reference, and tells the client neither', async () => {
    const spy = silenceLog();
    const response = gate(request('/api/state'), { env: {}, isDev: false });

    expect(spy).toHaveBeenCalledOnce();
    const line = String(spy.mock.calls[0]?.[0]);
    expect(line).toContain('AUTH_SECRET');
    expect(line).toMatch(/ref [0-9A-Z]+/);

    // And the response says none of it. This is the explicit requirement: a
    // refusal must not reveal whether the deployment has a password configured.
    const body = await response.text();
    expect(body).not.toContain('AUTH_SECRET');
    expect(body).not.toContain('AUTH_PASSWORD_HASH');
    expect(body).not.toContain('not set');
  });
});

describe('the CSP', () => {
  it('carries the request`s nonce and strict-dynamic', () => {
    const csp = contentSecurityPolicy('NONCE123', false);
    expect(csp).toContain("script-src 'self' 'nonce-NONCE123' 'strict-dynamic'");
  });

  it('is in Next`s own nonce format, so the framework scripts get it too', () => {
    // Next parses the nonce out of the request CSP with
    // `/^'nonce-([A-Za-z0-9+/_-]+={0,2})'$/` after splitting on ';' and
    // whitespace (next/dist/server/app-render/get-script-nonce-from-header.js).
    // If the directive were spelled differently -- a comma, no space, the nonce
    // in `default-src` only -- the framework's bootstrap would be blocked and
    // the app would render as a blank page with a console full of CSP errors.
    // This reproduces that parse rather than trusting the format.
    const nonce = 'AbC-_012345678901234567';
    const directive = contentSecurityPolicy(nonce, false)
      .split(';')
      .map((d) => d.trim())
      .find((d) => d.startsWith('script-src'));

    expect(directive).toBeDefined();
    const found = directive
      ?.split(/\s+/)
      .slice(1)
      .map((source) => /^'nonce-([A-Za-z0-9+/_-]+={0,2})'$/.exec(source.trim()))
      .find((match) => match !== null);
    expect(found?.[1]).toBe(nonce);
  });

  it('nonces inline <style> in production and allows style ATTRIBUTES always', () => {
    // Two different directives on purpose. React sets `style` ATTRIBUTES at 20
    // sites (the funding split bars, the boot panel) and a nonce cannot be
    // attached to an attribute -- `style-src-attr` is the narrow directive for
    // exactly that, so inline `<style>` ELEMENTS stay nonce-only. Without the
    // attr directive the app renders unstyled in the places that matter most,
    // and the CSP gets reverted rather than understood.
    const prod = contentSecurityPolicy('N', false);
    expect(prod).toContain("style-src 'self' 'nonce-N'");
    expect(prod).toContain("style-src-attr 'unsafe-inline'");

    // Development needs `'unsafe-inline'` on `style-src` too: `next dev` injects
    // stylesheets through its hot-reload client, which arrives without a nonce.
    const dev = contentSecurityPolicy('N', true);
    expect(dev).toContain("style-src 'self' 'unsafe-inline'");
  });

  it('never allows unsafe-eval or unsafe-inline SCRIPT in production', () => {
    const prod = contentSecurityPolicy('N', false);
    expect(prod).not.toContain("'unsafe-eval'");
    const scriptSrc = prod
      .split(';')
      .map((d) => d.trim())
      .find((d) => d.startsWith('script-src'));
    expect(scriptSrc).not.toContain("'unsafe-inline'");

    // Development does need it -- React uses `eval` to rebuild server stacks in
    // the browser -- which is why the assertion above is conditional and this one
    // records the exception.
    expect(contentSecurityPolicy('N', true)).toContain("'unsafe-eval'");
  });

  it('closes framing, base-uri, object-src and form-action', () => {
    const csp = contentSecurityPolicy('N', false);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("object-src 'none'");
    // `form-action 'self'` is what stops the login form being retargeted at
    // someone else's collector by an injected `<form action>`.
    expect(csp).toContain("form-action 'self'");
  });

  it('upgrades insecure requests in production and NOT in development', () => {
    // The dev server and the e2e suite are plain http on 127.0.0.1. Upgrading
    // their subresources to https would break every one of them.
    expect(contentSecurityPolicy('N', false)).toContain('upgrade-insecure-requests');
    expect(contentSecurityPolicy('N', true)).not.toContain('upgrade-insecure-requests');
  });

  it('is a FRESH nonce per request', () => {
    // A predictable nonce is the same as no nonce. Two requests, two policies.
    const first = gate(request('/login'), { env: FIXTURE_ENV, isDev: false });
    const second = gate(request('/login'), { env: FIXTURE_ENV, isDev: false });
    expect(first.headers.get('content-security-policy')).not.toBe(
      second.headers.get('content-security-policy'),
    );
  });
});

describe('the nonce reaches the render', () => {
  it('is on the REQUEST as x-nonce and in the request`s own CSP header', () => {
    // Both are load-bearing and they do different jobs. Next reads the REQUEST's
    // `Content-Security-Policy` to nonce its own scripts; `x-nonce` is what
    // app/layout.tsx reads for `<ThemeScript>`, the one inline script this repo
    // wrote. `NextResponse.next({ request: { headers } })` encodes the overridden
    // request headers on the response, which is what these assertions read.
    const response = gate(request('/demand', { cookie: validCookie() }), {
      env: FIXTURE_ENV,
      isDev: false,
    });

    const overridden = response.headers.get('x-middleware-override-headers') ?? '';
    expect(overridden.split(',')).toContain('x-nonce');
    expect(overridden.split(',')).toContain('content-security-policy');

    const nonce = response.headers.get('x-middleware-request-x-nonce');
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(response.headers.get('x-middleware-request-content-security-policy')).toContain(
      `'nonce-${nonce}'`,
    );
    // The same policy the browser is given, so the nonce the render uses is the
    // nonce the browser will accept.
    expect(response.headers.get('content-security-policy')).toBe(
      response.headers.get('x-middleware-request-content-security-policy'),
    );
  });
});

describe('the security headers', () => {
  it('tell crawlers to stay away, on every response the gate produces', () => {
    // On the REFUSAL specifically, because that is the response an
    // unauthenticated crawler actually receives -- and it is the one a
    // `next.config.ts` `headers()` entry would be least certain to cover, which
    // is why they are set here.
    const refused = gate(request('/contract'), { env: FIXTURE_ENV, isDev: false });
    expect(refused.headers.get('x-robots-tag')).toContain('noindex');
    expect(refused.headers.get('x-robots-tag')).toContain('nofollow');

    const passed = gate(request('/login'), { env: FIXTURE_ENV, isDev: false });
    expect(passed.headers.get('x-robots-tag')).toContain('noindex');
  });

  it('set nosniff, no-referrer and DENY', () => {
    const headers = securityHeaders(false);
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    // The URL of a page in this app names a client engagement. It does not
    // travel to whatever the user clicks through to.
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(headers['X-Frame-Options']).toBe('DENY');
  });

  it('send HSTS only over https', () => {
    // Sending it from http://127.0.0.1 is ignored by browsers today; pinning
    // `localhost` to https is a foot-gun with a two-year memory if that changes.
    expect(securityHeaders(true)['Strict-Transport-Security']).toContain('max-age=');
    expect(securityHeaders(false)['Strict-Transport-Security']).toBeUndefined();
  });

  it('read Vercel`s x-forwarded-proto, which is what actually carries the scheme', () => {
    // Vercel terminates TLS and forwards the original scheme in a header, so a
    // check on `new URL(request.url).protocol` alone would decide "not https"
    // for every deployed request.
    const forwarded = new NextRequest(new URL('/login', 'http://cockpit.example.test'), {
      headers: { 'x-forwarded-proto': 'https' },
    });
    expect(
      gate(forwarded, { env: FIXTURE_ENV, isDev: false }).headers.get('strict-transport-security'),
    ).toContain('max-age=');
  });
});

describe('static assets', () => {
  it('pass through with nosniff and nothing else', () => {
    const response = gate(request('/_next/static/chunks/main.js'), {
      env: FIXTURE_ENV,
      isDev: false,
    });
    expect(isPassThrough(response)).toBe(true);

    // `nosniff` DOES mean something on a chunk: it stops a mistyped response
    // being sniffed as HTML and run in this origin. A draft left it off with
    // "a static asset needs neither", which was one header too generous.
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');

    // And the two that genuinely govern nothing here stay off: a CSP whose
    // nonce nothing on this response can use, and a robots directive for
    // something that is not a page.
    expect(response.headers.get('content-security-policy')).toBeNull();
    expect(response.headers.get('x-robots-tag')).toBeNull();
  });

  it('pass through even when the deployment is misconfigured, and log nothing', () => {
    // They are public, so the config is never consulted -- which is what keeps a
    // broken deployment's log from filling with one line per chunk.
    const spy = silenceLog();
    expect(
      isPassThrough(gate(request('/_next/static/chunks/main.js'), { env: {}, isDev: false })),
    ).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });
});
