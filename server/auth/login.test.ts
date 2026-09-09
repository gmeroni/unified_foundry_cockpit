// POST /api/login: what succeeds, what fails, and the requirement that every
// failure looks the same.
//
// CALLED DIRECTLY with a real `Request`, which is what app/api/login/route.ts
// hands it and hands back -- the same shape db/api.test.ts uses, and for the
// same reason. It is also the only way to compare two responses field by field,
// which is what "identical for wrong-password and unconfigured-hash" actually
// requires and what a browser test could only approximate.
//
// EVERY TEST HERE TAKES AT LEAST A SECOND. `LOGIN_MIN_RESPONSE_MS` holds every
// response to a fixed floor, deliberately, so a login test cannot be fast. The
// node project's 30s per-test timeout is what makes that fine; e2e/auth.setup.ts
// signs in ONCE for the whole browser suite for the same reason.

import { describe, expect, it, vi } from 'vitest';
import { FIXTURE_ENV, FIXTURE_HASH, FIXTURE_PASSWORD, FIXTURE_SECRET } from './fixture.ts';
import {
  DEFAULT_DESTINATION,
  handleLogin,
  isSameOrigin,
  LOGIN_MIN_RESPONSE_MS,
  RETRY_PATH,
  safeDestination,
} from './login.ts';
import { SESSION_COOKIE, readAuthConfig, verifySession, type AuthEnv } from './session.ts';

const ORIGIN = 'https://cockpit.example.test';
const LOGIN_URL = `${ORIGIN}/api/login`;

/** A form POST the way a browser sends one: urlencoded, with `Sec-Fetch-Site`. */
function post(fields: Record<string, string>, headers: Record<string, string> = {}): Request {
  return new Request(LOGIN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'sec-fetch-site': 'same-origin',
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  });
}

/** Everything about a response that a client can observe, in one comparable value. */
async function observable(response: Response) {
  return {
    status: response.status,
    headers: [...response.headers.entries()].sort(),
    body: await response.text(),
  };
}

function sessionFrom(response: Response): string | undefined {
  const cookie = response.headers.get('set-cookie');
  if (cookie === null) return undefined;
  const match = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(cookie);
  return match?.[1];
}

function verifies(token: string, env: AuthEnv = FIXTURE_ENV): boolean {
  const config = readAuthConfig(env);
  return config.ok && verifySession(config.config, token);
}

describe('a correct password', () => {
  it('sets a session cookie that verifies, and lands on the cockpit', async () => {
    const response = await handleLogin(post({ password: FIXTURE_PASSWORD }), FIXTURE_ENV);

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(DEFAULT_DESTINATION);

    const token = sessionFrom(response);
    expect(token, 'the session cookie').toBeDefined();
    expect(verifies(token!)).toBe(true);
  });

  it('sets it HttpOnly, Secure, SameSite=Lax and __Host-, on the wire', async () => {
    // ./session.test.ts pins `sessionCookie`'s output; this pins that THIS
    // endpoint is what sends it, unmodified. The two together are what make the
    // attribute set a property of the deployment rather than of a helper nothing
    // calls.
    const response = await handleLogin(post({ password: FIXTURE_PASSWORD }), FIXTURE_ENV);
    const cookie = response.headers.get('set-cookie') ?? '';

    expect(cookie.startsWith(`${SESSION_COOKIE}=`)).toBe(true);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
  });

  it('is never cached', async () => {
    const response = await handleLogin(post({ password: FIXTURE_PASSWORD }), FIXTURE_ENV);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('returns to where the gate was heading', async () => {
    const response = await handleLogin(
      post({ password: FIXTURE_PASSWORD, next: '/demand' }),
      FIXTURE_ENV,
    );
    expect(response.headers.get('location')).toBe('/demand');
  });
});

describe('EVERY failure is the same response', () => {
  // THE EXPLICIT REQUIREMENT OF THIS PHASE. A deployment that answers
  // differently when no hash is configured tells an outsider which deployments
  // are worth attacking, at the moment they are most worth attacking.
  //
  // Compared field by field rather than by status code: a difference in
  // `Set-Cookie`, in `Location`, or in the body would each be the same leak.
  const failures: ReadonlyArray<readonly [string, Request, AuthEnv]> = [
    ['the wrong password', post({ password: 'definitely-not-the-password' }), FIXTURE_ENV],
    ['an empty password', post({ password: '' }), FIXTURE_ENV],
    ['no password field at all', post({}), FIXTURE_ENV],
    [
      'a correct password with NO AUTH_PASSWORD_HASH configured',
      post({ password: FIXTURE_PASSWORD }),
      { AUTH_SECRET: FIXTURE_SECRET },
    ],
    [
      'a correct password with a MALFORMED AUTH_PASSWORD_HASH',
      post({ password: FIXTURE_PASSWORD }),
      { AUTH_SECRET: FIXTURE_SECRET, AUTH_PASSWORD_HASH: 'not-a-hash' },
    ],
    [
      'a correct password with NO AUTH_SECRET configured',
      post({ password: FIXTURE_PASSWORD }),
      { AUTH_PASSWORD_HASH: FIXTURE_HASH },
    ],
    [
      'a correct password with an AUTH_SECRET below the floor',
      post({ password: FIXTURE_PASSWORD }),
      { AUTH_SECRET: 'too-short', AUTH_PASSWORD_HASH: FIXTURE_HASH },
    ],
    ['nothing configured at all', post({ password: FIXTURE_PASSWORD }), {}],
    [
      'a body that is not a form',
      new Request(LOGIN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'sec-fetch-site': 'same-origin' },
        body: '{"password":"whatever"}',
      }),
      FIXTURE_ENV,
    ],
  ];

  it('is a bare 303 to /login?retry=1 with no cookie', async () => {
    const baseline = await observable(await handleLogin(post({ password: 'wrong' }), FIXTURE_ENV));

    expect(baseline.status).toBe(303);
    expect(baseline.body).toBe('');
    expect(Object.fromEntries(baseline.headers)).toMatchObject({
      location: RETRY_PATH,
      'cache-control': 'no-store',
    });
    // The one that matters: no session, however the failure happened.
    expect(baseline.headers.map(([name]) => name)).not.toContain('set-cookie');
  });

  for (const [name, request, env] of failures) {
    it(`answers ${name} exactly as it answers a wrong password`, async () => {
      // A fresh wrong-password baseline per case, so nothing is compared against
      // a response captured under a different environment.
      const wrong = await observable(
        await handleLogin(post({ password: 'definitely-not-the-password' }), FIXTURE_ENV),
      );
      const actual = await observable(await handleLogin(request, env));

      expect(actual).toEqual(wrong);
    });
  }

  it('says nothing about the environment in the body or the headers', async () => {
    const response = await handleLogin(post({ password: FIXTURE_PASSWORD }), {});
    const sent = JSON.stringify(await observable(response));

    expect(sent).not.toContain('AUTH_SECRET');
    expect(sent).not.toContain('AUTH_PASSWORD_HASH');
    expect(sent).not.toContain('scrypt');
    expect(sent).not.toContain('not set');
  });

  it('never puts a stack in a response', async () => {
    const response = await handleLogin(post({ password: FIXTURE_PASSWORD }), {
      AUTH_SECRET: FIXTURE_SECRET,
      AUTH_PASSWORD_HASH: 'not-a-hash',
    });
    const sent = JSON.stringify(await observable(response));

    expect(sent).not.toContain('at ');
    expect(sent).not.toContain('.ts:');
    expect(sent).not.toContain('Error');
  });
});

describe('what the OPERATOR is told, since the client is told nothing', () => {
  // THE HALF THE FIRST DRAFT PROMISED AND DID NOT HAVE. `password.ts`'s header
  // said a thrown scrypt error was "reported by the caller against a reference";
  // no caller reported anything. So a deployment where scrypt cannot run -- a
  // `maxmem` refusal after someone raised `N`, a memory-constrained function --
  // was byte-identical to a permanently wrong password WITH NO SERVER-SIDE
  // SIGNAL AT ALL. An outage whose only symptom is "the password stopped
  // working", and nothing in the log.
  //
  // The response must stay identical, which the describe above pins across
  // every failure. This pins the other side: the log line exists, names a
  // reference, and distinguishes the two causes for the one person who needs
  // them distinguished.

  /**
   * `handleLogin` over a `verifyPassword` that reports `'error'`.
   *
   * MOCKED, AND IT HAS TO BE, which is worth a line because a mock in a file
   * whose other 30 tests use the real crypto looks like laziness. `'error'` is
   * essentially UNREACHABLE from a parseable `AUTH_PASSWORD_HASH` -- that is the
   * point of `parseScryptHash`'s bounds: every N, r, p and length it admits is
   * one scrypt will run. What remains is the environment (an allocation failure
   * on a saturated instance), which a test cannot manufacture.
   *
   * So the collaborator's OUTPUT is stubbed and the subject is what `handleLogin`
   * does with it. `vi.resetModules()` + `vi.doMock` + a dynamic import is the
   * pattern server/state.test.ts already uses for db/store.ts, and it keeps the
   * mock inside this one function.
   */
  async function loginWithVerdict(verdict: 'yes' | 'no' | 'error') {
    vi.resetModules();
    vi.doMock('./password.ts', async (importOriginal) => ({
      ...(await importOriginal<typeof import('./password.ts')>()),
      verifyPassword: () => Promise.resolve(verdict),
    }));
    try {
      const { handleLogin: handle } = await import('./login.ts');
      return await handle(post({ password: FIXTURE_PASSWORD }), FIXTURE_ENV);
    } finally {
      vi.doUnmock('./password.ts');
      vi.resetModules();
    }
  }

  it('logs a reference when scrypt cannot run, and still answers the refusal', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    let response: Response;
    try {
      response = await loginWithVerdict('error');

      expect(logged).toHaveBeenCalledOnce();
      const line = String(logged.mock.calls[0]?.[0]);
      expect(line).toContain('scrypt');
      expect(line).toMatch(/ref [0-9A-Z]+/);
      // And the log carries no password, which is the rule password.ts is built
      // around and the reason `verifyPassword` discards the error object.
      expect(line).not.toContain(FIXTURE_PASSWORD);
    } finally {
      logged.mockRestore();
    }

    // The client half: the same refusal as everything else, so the log is the
    // ONLY place the difference appears.
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(RETRY_PATH);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('logs NOTHING for a `no` from the same mock, so the verdict is what decides', async () => {
    // The counter-test to the mock rather than to the code: same harness, same
    // handler, one different verdict. If `handleLogin` logged on every refusal
    // this would fail, and if it logged on none the case above would.
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await loginWithVerdict('no');
      expect(logged).not.toHaveBeenCalled();
      expect(response.headers.get('location')).toBe(RETRY_PATH);
    } finally {
      logged.mockRestore();
    }
  });

  it('answers a REAL wrong password with no log at all', async () => {
    // The same counter-test without the mock, against the real scrypt: a typo
    // must not write a line. Otherwise an operator's log fills with one entry
    // per mistyped password and buries the one that means the deployment is
    // broken.
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await handleLogin(post({ password: 'definitely-not-the-password' }), FIXTURE_ENV);
      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it('answers a MISCONFIGURED deployment with its own line', async () => {
    // The third cause, and the one that was already logged. Named separately so
    // an operator reading the log can tell "no hash is set" from "the hash is
    // set and scrypt will not run".
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await handleLogin(post({ password: FIXTURE_PASSWORD }), {});
      expect(logged).toHaveBeenCalledOnce();
      expect(String(logged.mock.calls[0]?.[0])).toContain('AUTH_SECRET');
    } finally {
      logged.mockRestore();
    }
  });
});

describe('the constant response floor', () => {
  // It is a TIMING-ORACLE ELIMINATOR, not a rate limiter, and ./login.ts's
  // header says so in as many words. What it removes: "no password field"
  // returning in microseconds while "wrong password" costs a full scrypt
  // derivation, which is a measurement of whether this deployment has a hash
  // configured and lets an attacker strip the cheap rejections out of a loop.
  const elapsed = async (request: Request, env: AuthEnv) => {
    const started = Date.now();
    await handleLogin(request, env);
    return Date.now() - started;
  };

  // A small allowance below the floor: `Date.now()` is millisecond-resolution
  // and `setTimeout` may fire a tick early. Asserting `>= floor` exactly has
  // made suites flaky before.
  const NEARLY = LOGIN_MIN_RESPONSE_MS - 20;

  it('holds a WRONG password to the floor', async () => {
    expect(await elapsed(post({ password: 'wrong' }), FIXTURE_ENV)).toBeGreaterThanOrEqual(NEARLY);
  });

  it('holds a MISSING FIELD to the same floor, though it does no work', async () => {
    // The cheapest branch, and the one that would otherwise return instantly.
    expect(await elapsed(post({}), FIXTURE_ENV)).toBeGreaterThanOrEqual(NEARLY);
  });

  it('holds an UNCONFIGURED deployment to the same floor', async () => {
    // The branch that never reaches scrypt at all.
    expect(await elapsed(post({ password: FIXTURE_PASSWORD }), {})).toBeGreaterThanOrEqual(NEARLY);
  });

  it('holds a SUCCESS to the same floor, which is the half that is easy to forget', async () => {
    // A success that returns faster than a failure is the same oracle read from
    // the other side.
    expect(await elapsed(post({ password: FIXTURE_PASSWORD }), FIXTURE_ENV)).toBeGreaterThanOrEqual(
      NEARLY,
    );
  });
});

describe('the cross-origin refusal', () => {
  it('is a 403 with no body, and does NOT wait', async () => {
    // Not folded into the password refusal, deliberately: no password was
    // compared and no guess was made, so answering `/login?retry=1` would tell a
    // cross-site attacker their POST was at least evaluated. And nothing is
    // hidden behind a delay here, so there is none.
    const started = Date.now();
    const response = await handleLogin(
      post({ password: FIXTURE_PASSWORD }, { 'sec-fetch-site': 'cross-site' }),
      FIXTURE_ENV,
    );

    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.text()).toBe('');
    expect(Date.now() - started).toBeLessThan(LOGIN_MIN_RESPONSE_MS);
  });

  it('refuses same-site as well as cross-site, because a sibling subdomain is not us', async () => {
    const response = await handleLogin(
      post({ password: FIXTURE_PASSWORD }, { 'sec-fetch-site': 'same-site' }),
      FIXTURE_ENV,
    );
    expect(response.status).toBe(403);
  });
});

describe('isSameOrigin', () => {
  const withHeaders = (headers: Record<string, string>) =>
    new Request(LOGIN_URL, { method: 'POST', headers });

  it('trusts Sec-Fetch-Site when the client sends it', () => {
    expect(isSameOrigin(withHeaders({ 'sec-fetch-site': 'same-origin' }))).toBe(true);
    expect(isSameOrigin(withHeaders({ 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(isSameOrigin(withHeaders({ 'sec-fetch-site': 'none' }))).toBe(false);
  });

  it('falls back to Origin against the request`s own host', () => {
    expect(isSameOrigin(withHeaders({ origin: ORIGIN }))).toBe(true);
    expect(isSameOrigin(withHeaders({ origin: 'https://evil.example' }))).toBe(false);
    expect(isSameOrigin(withHeaders({ origin: 'not a url' }))).toBe(false);
  });

  it('allows a request with NEITHER header, because that is not a browser', () => {
    // The deliberate hole, and it is not one: a client that sends no
    // `Sec-Fetch-Site` and no `Origin` cannot be driven cross-site by a web
    // page, so there is no CSRF to prevent. It is what keeps `curl` and a
    // scripted check usable without a test-mode carve-out in security code.
    expect(isSameOrigin(withHeaders({}))).toBe(true);
  });

  it('reads only the FIRST Sec-Fetch-Site value it is given', () => {
    // A header a proxy appended to rather than replaced. `same-origin,
    // cross-site` must not be read as same-origin.
    expect(isSameOrigin(withHeaders({ 'sec-fetch-site': 'same-origin, cross-site' }))).toBe(false);
  });
});

describe('safeDestination', () => {
  it('keeps a same-origin path', () => {
    expect(safeDestination('/demand')).toBe('/demand');
    expect(safeDestination('/contract')).toBe('/contract');
  });

  it('refuses every open redirect', () => {
    // Each of these is a shape that has shipped somewhere. `//evil.example` is
    // the one that catches people: a browser reads it as an absolute URL.
    const hostile = [
      'https://evil.example',
      '//evil.example',
      '//evil.example/demand',
      'http://evil.example',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '/\\evil.example',
      '\\\\evil.example',
      'demand',
      '',
    ];
    for (const value of hostile) {
      expect(safeDestination(value), value).toBe(DEFAULT_DESTINATION);
    }
  });

  it('refuses a path with whitespace in it', () => {
    // A tab or a newline in a `Location` header is a header-splitting attempt
    // and browsers disagree about how they strip it.
    expect(safeDestination('/dem and')).toBe(DEFAULT_DESTINATION);
    expect(safeDestination('/demand\nSet-Cookie: x=y')).toBe(DEFAULT_DESTINATION);
    expect(safeDestination('/demand\tx')).toBe(DEFAULT_DESTINATION);
  });

  it('refuses anything that is not a string', () => {
    // `FormData.get` returns a `File` for a file input, and `null` for a missing
    // field. Both arrive here.
    expect(safeDestination(null)).toBe(DEFAULT_DESTINATION);
    expect(safeDestination(undefined)).toBe(DEFAULT_DESTINATION);
    expect(safeDestination(42)).toBe(DEFAULT_DESTINATION);
    expect(safeDestination({ toString: () => '/demand' })).toBe(DEFAULT_DESTINATION);
  });

  it('keeps a hostile `next` out of the redirect end to end', async () => {
    // Through the handler, not just the validator, because the validator being
    // right is only useful if the handler calls it.
    const response = await handleLogin(
      post({ password: FIXTURE_PASSWORD, next: '//evil.example' }),
      FIXTURE_ENV,
    );
    expect(response.headers.get('location')).toBe(DEFAULT_DESTINATION);
  });
});

describe('the request body is bounded', () => {
  it('refuses a declared body far larger than a login form', async () => {
    // The same `Content-Length` guard `readBody` in db/api.ts uses, with the
    // same limitation: a chunked request declares nothing, and then the
    // platform's own body limit is what stops it.
    const response = await handleLogin(
      new Request(LOGIN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'sec-fetch-site': 'same-origin',
          'content-length': String(64 * 1024 * 1024),
        },
        body: new URLSearchParams({ password: FIXTURE_PASSWORD }).toString(),
      }),
      FIXTURE_ENV,
    );

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(RETRY_PATH);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
