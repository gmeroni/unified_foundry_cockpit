// The SECOND check, on the endpoint that hands over the whole dataset.
//
// WHY IT HAS TESTS OF ITS OWN rather than sharing ./gate.test.ts's: the claim
// this module makes is that it is INDEPENDENT of the gate. A test file that
// exercised both through one harness would pass just as happily if
// `requireSession` delegated to `gate`, which is the thing it must not do.
//
// AND WHY THAT INDEPENDENCE IS WORTH A FILE. `GET /api/state` returns 23 client
// projects with euro contract values and 15 named people in one response. The
// gate's allowlist is a pure function with a test per entry, and it is still a
// list of strings one edit away from containing `/api`. Next's own proxy
// documentation is explicit that a matcher change or a route refactor can
// silently remove proxy coverage, and that authorization belongs inside the
// handler as well.
//
// THE COOKIE READER IS TESTED IN ./session.test.ts, not here. It used to live in
// this module, and the gate read the cookie a different way -- two parsers that
// disagreed. Both now share `readCookie`/`sessionToken` in ./session.ts, so its
// cases belong beside the verifier they feed.

import { describe, expect, it, vi } from 'vitest';
import { FIXTURE_ENV, FIXTURE_HASH, FIXTURE_SECRET, tamperSignature } from './fixture.ts';
import { hasValidSession, requireSession } from './require-session.ts';
import {
  mintSession,
  readAuthConfig,
  SESSION_COOKIE,
  UNAUTHENTICATED_ERROR,
  type AuthEnv,
} from './session.ts';

const URL_ = 'https://cockpit.example.test/api/state';

function withCookie(header: string | undefined, method = 'GET'): Request {
  return new Request(URL_, {
    method,
    headers: header === undefined ? {} : { cookie: header },
  });
}

function validToken(env: AuthEnv = FIXTURE_ENV): string {
  const config = readAuthConfig(env);
  if (!config.ok) throw new Error('the fixture environment must be valid');
  return mintSession(config.config);
}

describe('requireSession lets a valid session through', () => {
  it('answers null, which is how the route composes it', () => {
    // `null` means proceed, so app/api/state/route.ts reads
    // `requireSession(request) ?? handleStateRequest(...)` -- one expression in
    // which forgetting the guard is a type error rather than a missing branch.
    expect(requireSession(withCookie(`${SESSION_COOKIE}=${validToken()}`), FIXTURE_ENV)).toBeNull();
  });

  it('finds the cookie among others a browser also sends', () => {
    const header = `theme=dark; ${SESSION_COOKIE}=${validToken()}; _vercel_jwt=abc.def.ghi`;
    expect(requireSession(withCookie(header), FIXTURE_ENV)).toBeNull();
  });
});

describe('requireSession refuses', () => {
  const refusals: ReadonlyArray<readonly [string, string | undefined, AuthEnv]> = [
    ['no Cookie header at all', undefined, FIXTURE_ENV],
    ['a Cookie header with other cookies only', 'theme=dark; other=1', FIXTURE_ENV],
    ['an empty session cookie', `${SESSION_COOKIE}=`, FIXTURE_ENV],
    ['junk in the session cookie', `${SESSION_COOKIE}=not-a-token`, FIXTURE_ENV],
  ];

  for (const [name, header, env] of refusals) {
    it(`${name}`, async () => {
      const response = requireSession(withCookie(header), env);

      expect(response).not.toBeNull();
      expect(response!.status).toBe(401);
      expect(response!.headers.get('cache-control')).toBe('no-store');
      expect((await response!.json()) as { error: string }).toEqual({
        error: UNAUTHENTICATED_ERROR,
      });
    });
  }

  it('a TAMPERED signature', () => {
    // `tamperSignature` and not a last-character flip. 43 base64url characters
    // carry 32 bytes, so the final character's low two bits are discarded and
    // 'A' through 'D' decode identically -- THIS TEST IS THE ONE THAT CAUGHT
    // THAT, by being the only one of four to fail on it.
    const tampered = tamperSignature(validToken());
    expect(requireSession(withCookie(`${SESSION_COOKIE}=${tampered}`), FIXTURE_ENV)).not.toBeNull();
  });

  it('a cookie signed with a different secret', () => {
    const foreign = validToken({
      AUTH_SECRET: 'an-entirely-different-secret-over-32-chars',
      AUTH_PASSWORD_HASH: FIXTURE_HASH,
    });
    expect(requireSession(withCookie(`${SESSION_COOKIE}=${foreign}`), FIXTURE_ENV)).not.toBeNull();
  });

  it('a PUT as firmly as a GET', () => {
    // The write path separately, because a guard that covered reads and not
    // writes would let an outsider REPLACE the client dataset while being unable
    // to read it -- which is worse.
    expect(requireSession(withCookie(undefined, 'PUT'), FIXTURE_ENV)).not.toBeNull();
  });

  it('EVERYTHING when the deployment is misconfigured, valid cookie or not', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const broken: AuthEnv[] = [
        { AUTH_PASSWORD_HASH: FIXTURE_HASH },
        { AUTH_SECRET: FIXTURE_SECRET },
        {},
      ];
      for (const env of broken) {
        const response = requireSession(withCookie(`${SESSION_COOKIE}=${validToken()}`), env);
        expect(response, JSON.stringify(env)).not.toBeNull();
        expect(response!.status).toBe(401);
      }
      // Logged, once per refused request, with a reference and the reason. The
      // operator's half of the trade the client's fixed sentence makes.
      expect(logged).toHaveBeenCalledTimes(3);
      expect(String(logged.mock.calls[0]?.[0])).toMatch(/ref [0-9A-Z]+/);
    } finally {
      logged.mockRestore();
    }
  });

  it('and says nothing a client could learn anything from', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = requireSession(withCookie(undefined), {});
      const body = await response!.text();

      // The explicit requirement: not whether a cookie arrived, not whether it
      // was expired rather than forged, not whether a hash is configured.
      expect(body).not.toContain('AUTH_');
      expect(body).not.toContain('cookie');
      expect(body).not.toContain('expired');
      // And no fragment of the dataset, which is what a 200 here would carry.
      expect(body).not.toContain('projects');
    } finally {
      logged.mockRestore();
    }
  });
});

describe('hasValidSession is the decision BOTH surfaces share', () => {
  // app/(cockpit)/layout.tsx calls this directly and answers a `redirect()`,
  // because the five pages render the same ~124 KB of client data into their RSC
  // payload that /api/state returns as a body. For one draft the endpoint was
  // checked twice and the pages once; this is the predicate that closed it, and
  // the layout is a Server Component that no vitest project matches -- so these
  // are the only tests the shared half can have.

  it('accepts a valid cookie header', () => {
    expect(hasValidSession(`${SESSION_COOKIE}=${validToken()}`, 'test', FIXTURE_ENV)).toBe(true);
  });

  it('refuses no header, a foreign cookie, a tampered one and an expired one', () => {
    expect(hasValidSession(null, 'test', FIXTURE_ENV)).toBe(false);
    expect(hasValidSession('theme=dark', 'test', FIXTURE_ENV)).toBe(false);
    expect(
      hasValidSession(`${SESSION_COOKIE}=${tamperSignature(validToken())}`, 'test', FIXTURE_ENV),
    ).toBe(false);
    // Minted honestly, an hour past its eight, so the signature verifies and the
    // expiry does not.
    const expired = `1.${Math.floor(Date.now() / 1000) - 60}.${'A'.repeat(43)}`;
    expect(hasValidSession(`${SESSION_COOKIE}=${expired}`, 'test', FIXTURE_ENV)).toBe(false);
  });

  it('refuses on a misconfigured deployment, and names the SURFACE in the log', () => {
    // The `where` argument exists for the operator: a broken deployment refuses
    // every request from both surfaces, and the log is the only place that says
    // which one is being read. It reaches the log and nowhere else -- the client
    // gets the same fixed sentence either way, which the describe above pins.
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(hasValidSession(`${SESSION_COOKIE}=${validToken()}`, 'cockpit layout', {})).toBe(
        false,
      );
      const line = String(logged.mock.calls[0]?.[0]);
      expect(line).toContain('cockpit layout');
      expect(line).toMatch(/ref [0-9A-Z]+/);
    } finally {
      logged.mockRestore();
    }
  });
});
