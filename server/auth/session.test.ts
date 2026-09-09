// The session cookie: what verifies, what does not, and what happens when the
// deployment is misconfigured.
//
// THE FAIL-CLOSED TESTS ARE THE ONES THAT MATTER. A regression in "a valid
// cookie verifies" is a deployment nobody can use, which is discovered in
// seconds. A regression in "a missing AUTH_SECRET refuses everything" is a
// deployment with client contract values on an open URL, which is discovered by
// someone else. So `readAuthConfig` gets more cases than `verifySession` does.
//
// NO ENVIRONMENT STUBBING. `readAuthConfig` takes its environment as an argument
// and `verifySession` takes its config, for the reason `bootSnapshot` takes
// `mayAutoSeed`: a policy a test cannot vary is a policy only production has ever
// run. `processAuthEnv()` is the one place `process.env` is read and it has a
// test of its own at the bottom.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_ENV, FIXTURE_HASH, FIXTURE_SECRET, tamperSignature } from './fixture.ts';
import {
  MIN_SECRET_LENGTH,
  mintSession,
  processAuthEnv,
  readAuthConfig,
  readCookie,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  sessionCookie,
  sessionToken,
  UNAUTHENTICATED_ERROR,
  verifySession,
  type AuthConfig,
  type AuthEnv,
} from './session.ts';

/** The configured deployment. Every `verifySession` test starts from this. */
function config(env: AuthEnv = FIXTURE_ENV): AuthConfig {
  const result = readAuthConfig(env);
  expect(result.ok, 'the fixture environment must be a valid configuration').toBe(true);
  if (!result.ok) throw new Error('unreachable');
  return result.config;
}

const NOW = Date.UTC(2026, 8, 8, 12, 0, 0);

describe('readAuthConfig fails CLOSED', () => {
  // Each of these has to produce a problem rather than a config, because every
  // caller reads "no config" as "refuse". The names are what goes to the server
  // log; none of them is ever sent to a client.
  const refused: ReadonlyArray<readonly [string, AuthEnv]> = [
    ['AUTH_SECRET absent', { AUTH_PASSWORD_HASH: FIXTURE_HASH }],
    ['AUTH_SECRET blank', { AUTH_SECRET: '', AUTH_PASSWORD_HASH: FIXTURE_HASH }],
    [
      'AUTH_SECRET one character short of the floor',
      { AUTH_SECRET: 'x'.repeat(MIN_SECRET_LENGTH - 1), AUTH_PASSWORD_HASH: FIXTURE_HASH },
    ],
    ['AUTH_PASSWORD_HASH absent', { AUTH_SECRET: FIXTURE_SECRET }],
    ['AUTH_PASSWORD_HASH blank', { AUTH_SECRET: FIXTURE_SECRET, AUTH_PASSWORD_HASH: '' }],
    [
      'AUTH_PASSWORD_HASH a plain password',
      { AUTH_SECRET: FIXTURE_SECRET, AUTH_PASSWORD_HASH: 'not-a-hash-at-all-really' },
    ],
    ['neither set', {}],
  ];

  for (const [name, env] of refused) {
    it(`refuses with ${name}`, () => {
      const result = readAuthConfig(env);
      expect(result.ok).toBe(false);
      // A problem string, so the operator's log line says which half is wrong.
      expect(result.ok === false && result.problem.length).toBeGreaterThan(0);
    });
  }

  it('accepts exactly at the secret floor, so the boundary is not off by one', () => {
    const result = readAuthConfig({
      AUTH_SECRET: 'x'.repeat(MIN_SECRET_LENGTH),
      AUTH_PASSWORD_HASH: FIXTURE_HASH,
    });
    expect(result.ok).toBe(true);
  });

  it('never verifies ANY token when it refuses', () => {
    // The property the refusal exists for, spelled out. There is no config to
    // pass, so this is really a statement about the shape: a caller that cannot
    // obtain an AuthConfig cannot call verifySession at all, and that is enforced
    // by the type. The runtime half is in ./gate.test.ts and
    // ./require-session.test.ts, which drive the real callers with a broken
    // environment and assert they refuse.
    const result = readAuthConfig({});
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty('config');
  });
});

describe('a minted session', () => {
  it('verifies with the config that minted it', () => {
    expect(verifySession(config(), mintSession(config(), NOW), NOW)).toBe(true);
  });

  it('is three dot-separated fields, version first, with the expiry in the clear', () => {
    const token = mintSession(config(), NOW);
    const [version, expiry, signature] = token.split('.');

    expect(token.split('.')).toHaveLength(3);
    expect(version).toBe('1');
    expect(Number(expiry)).toBe(Math.floor(NOW / 1000) + SESSION_TTL_SECONDS);
    // 32 bytes of HMAC-SHA-256, base64url, unpadded.
    expect(signature).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('lasts eight hours and not a second more', () => {
    const token = mintSession(config(), NOW);
    const expiresAt = NOW + SESSION_TTL_SECONDS * 1000;

    expect(SESSION_TTL_SECONDS).toBe(8 * 60 * 60);
    expect(verifySession(config(), token, expiresAt - 1000)).toBe(true);
    expect(verifySession(config(), token, expiresAt + 1000)).toBe(false);
  });
});

describe('verifySession refuses', () => {
  it('a missing cookie', () => {
    expect(verifySession(config(), undefined, NOW)).toBe(false);
    expect(verifySession(config(), null, NOW)).toBe(false);
    expect(verifySession(config(), '', NOW)).toBe(false);
  });

  it('an EXPIRED token, signature and all', () => {
    // Minted honestly, then read a day later. The signature still verifies --
    // that is the point of testing it separately from a forgery.
    const token = mintSession(config(), NOW);
    expect(verifySession(config(), token, NOW + 24 * 60 * 60 * 1000)).toBe(false);
  });

  it('a TAMPERED signature, flipped one character', () => {
    const token = mintSession(config(), NOW);
    const tampered = tamperSignature(token);

    // Same length, genuinely different bytes -- so this has to fail on the
    // COMPARISON rather than on the length check in front of it.
    // `tamperSignature` carries why flipping the last CHARACTER does not work,
    // and why three of these tests passed on it anyway.
    expect(tampered).toHaveLength(token.length);
    expect(tampered).not.toBe(token);
    expect(verifySession(config(), tampered, NOW)).toBe(false);
  });

  it('an EXTENDED expiry, which is the forgery that would actually be attempted', () => {
    // The attacker's move: take a real cookie and move its expiry out. The
    // expiry is in the signed payload, so the signature no longer matches.
    const token = mintSession(config(), NOW);
    const [version, expiry, signature] = token.split('.') as [string, string, string];
    const later = String(Number(expiry) + 10 * 365 * 24 * 60 * 60);

    expect(verifySession(config(), `${version}.${later}.${signature}`, NOW)).toBe(false);
  });

  it('an expiry spelled differently from the one that was signed', () => {
    // THE TEST THAT FOUND A REAL WEAKNESS. `verifySession` used to re-serialise
    // the parsed expiry before signing, so `1.01770000000.<sig>` verified against
    // a token minted as `1.1770000000.<sig>` -- both serialise to the same string,
    // so the HMAC matched. Harmless in effect (same instant, nothing gained) and
    // wrong in principle: a signature that covers "any spelling that parses the
    // same way" is not a signature over the token. The fix signs the exact bytes
    // of the payload; `0${expiry}` is the case that fails without it.
    //
    // The other three were already refused by the digits-only check, and they
    // stay because they are the shapes `Number` is lenient about: `Number(' 1 ')`
    // is 1 and `Number('+1')` is 1.
    const token = mintSession(config(), NOW);
    const [, expiry, signature] = token.split('.') as [string, string, string];

    for (const spelling of [` ${expiry}`, `${expiry} `, `+${expiry}`, `0${expiry}`]) {
      expect(verifySession(config(), `1.${spelling}.${signature}`, NOW), spelling).toBe(false);
    }
  });

  it('a token signed with a DIFFERENT secret', () => {
    const other = config({
      AUTH_SECRET: `${FIXTURE_SECRET}-but-different`,
      AUTH_PASSWORD_HASH: FIXTURE_HASH,
    });
    expect(verifySession(config(), mintSession(other, NOW), NOW)).toBe(false);
  });

  it('a token signed under a DIFFERENT PASSWORD HASH -- rotation signs everyone out', () => {
    // THE PROPERTY THE KEY DERIVATION EXISTS FOR. Paste a new
    // AUTH_PASSWORD_HASH into Vercel because the old password leaked, and every
    // cookie minted under it stops verifying immediately. Without this, whoever
    // has the leaked cookie stays signed in for up to eight more hours -- which
    // is the exact window the rotation was performed to close.
    //
    // The salt makes every mint of the same password a different hash, so a
    // second `auth:hash` run on the SAME password also rotates. That is the
    // conservative direction and is worth knowing rather than discovering.
    const rotated = config({
      AUTH_SECRET: FIXTURE_SECRET,
      AUTH_PASSWORD_HASH: FIXTURE_HASH.replace('$G1s3', '$G2s3'),
    });

    expect(verifySession(config(), mintSession(rotated, NOW), NOW)).toBe(false);
    expect(verifySession(rotated, mintSession(config(), NOW), NOW)).toBe(false);
  });

  it('everything that is not a token at all', () => {
    const junk = [
      'garbage',
      '1',
      '1.',
      '1..',
      '1.2',
      '1.2.3.4',
      '2.9999999999.AAAA', // a version this code has never minted
      `1.${Math.floor(NOW / 1000) + 3600}.`, // signed payload, empty signature
      `1.${Math.floor(NOW / 1000) + 3600}.!!!!`, // not base64url
      `1.not-a-number.${'A'.repeat(43)}`,
      `1.${Math.floor(NOW / 1000) + 3600}.${'A'.repeat(10)}`, // right shape, wrong length
    ];

    for (const token of junk) {
      expect(verifySession(config(), token, NOW), token).toBe(false);
    }
  });
});

describe('the Set-Cookie value', () => {
  const header = sessionCookie('token-value');

  it('is named with the __Host- prefix, which the browser enforces', () => {
    expect(SESSION_COOKIE).toBe('__Host-ufrm_session');
    expect(header.startsWith(`${SESSION_COOKIE}=token-value;`)).toBe(true);
  });

  // One `it` per attribute, so a failure names which protection was dropped
  // rather than reporting a string diff.
  it('is HttpOnly, so script cannot read it even past the CSP', () => {
    expect(header).toContain('HttpOnly');
  });

  it('is Secure, which __Host- also requires', () => {
    expect(header).toContain('Secure');
  });

  it('is SameSite=Lax, so a cross-site POST carries no session', () => {
    expect(header).toContain('SameSite=Lax');
    // NOT `None`, which would send it on every cross-site request and hand any
    // page on the internet the ability to drive `PUT /api/state`.
    expect(header).not.toContain('SameSite=None');
  });

  it('is Path=/, which __Host- requires and the gate wants', () => {
    expect(header).toContain('Path=/');
  });

  it('carries no Domain, which __Host- forbids', () => {
    // A `Domain` would let a sibling subdomain of the deployment set a cookie
    // that shadows this one. The prefix makes the browser refuse it; this is the
    // assertion that we never try.
    expect(header).not.toContain('Domain');
  });

  it('expires at the same eight hours the signature does', () => {
    expect(header).toContain(`Max-Age=${SESSION_TTL_SECONDS}`);
  });
});

describe('what an unauthenticated request is told', () => {
  it('is one fixed sentence with nothing interpolated into it', () => {
    // The requirement: a refusal must not reveal whether a cookie arrived,
    // whether it was expired rather than forged, or whether this deployment has
    // a password configured. A constant is what makes that checkable by reading.
    expect(UNAUTHENTICATED_ERROR).toBe(
      'Not signed in. Open this deployment in a browser, sign in, and try again.',
    );
    expect(UNAUTHENTICATED_ERROR).not.toContain('AUTH_');
    expect(UNAUTHENTICATED_ERROR).not.toContain('cookie');
    expect(UNAUTHENTICATED_ERROR).not.toContain('expired');
  });
});

describe('readCookie, the ONE reader both checks use', () => {
  // It lived in require-session.ts, and the gate read the cookie through
  // `NextRequest.cookies` instead: two parsers that disagreed about
  // percent-decoding and about which of a duplicated name wins. Both failed
  // closed, and "two implementations of what the cookie IS" is still the shape a
  // hole grows in. These are the cases that pin the one that remains.

  it('reads a value that contains = signs', () => {
    // Base64 padding is `=`, so splitting on every `=` rather than the first
    // would truncate a token. Our tokens are unpadded base64url, which is
    // exactly why this is worth pinning: it works by accident today and would
    // break the day the encoding changes.
    expect(readCookie('a=b=c=d', 'a')).toBe('b=c=d');
  });

  it('trims whitespace around the pair, which is how browsers join them', () => {
    expect(readCookie('  x=1 ;  target=value  ; y=2', 'target')).toBe('value');
  });

  it('strips the optional double quotes RFC 6265 permits', () => {
    expect(readCookie('target="value"', 'target')).toBe('value');
    // But not a single stray quote, which is part of the value.
    expect(readCookie('target="value', 'target')).toBe('"value');
  });

  it('skips a malformed pair rather than abandoning the scan', () => {
    // A client sending one junk cookie must not be able to HIDE a valid session
    // behind it -- which is what a parse that aborted on the first bad pair
    // would do, and it would look like "the user is signed out" rather than
    // like a bug.
    expect(readCookie('junk; target=value', 'target')).toBe('value');
    expect(readCookie('=novalue; target=value', 'target')).toBe('value');
  });

  it('does not match a cookie whose name merely ends with the one asked for', () => {
    expect(readCookie('not__Host-ufrm_session=x', SESSION_COOKIE)).toBeUndefined();
    expect(readCookie('__Host-ufrm_session_other=x', SESSION_COOKIE)).toBeUndefined();
  });

  it('answers undefined for a missing header and a missing name', () => {
    expect(readCookie(null, 'x')).toBeUndefined();
    expect(readCookie('a=1; b=2', 'x')).toBeUndefined();
  });

  it('does NOT percent-decode, so a re-spelled token does not verify', () => {
    // THE FAIL-CLOSED DIRECTION, and the reason the reader does not decode. Our
    // token is `1.<digits>.<base64url>` -- all cookie-safe, so no browser ever
    // encodes it and there is nothing to decode. Decoding would make `%31.…`
    // verify as `1.…`, which is a SECOND SPELLING of a token: exactly the
    // confusion `verifySession` signs the exact bytes to avoid.
    const token = mintSession(config(), NOW);
    const encoded = `%31${token.slice(1)}`;

    expect(readCookie(`${SESSION_COOKIE}=${encoded}`, SESSION_COOKIE)).toBe(encoded);
    expect(verifySession(config(), encoded, NOW)).toBe(false);
    // And the plain one still does, so this is not "nothing verifies".
    expect(verifySession(config(), token, NOW)).toBe(true);
  });

  it('is what sessionToken reads a Request with', () => {
    // The one-line wrapper both checks actually call. Pinned so that a change to
    // either call site has to go through this.
    const token = mintSession(config(), NOW);
    const request = new Request('https://cockpit.example.test/api/state', {
      headers: { cookie: `theme=dark; ${SESSION_COOKIE}=${token}; other=1` },
    });

    expect(sessionToken(request)).toBe(token);
    expect(sessionToken(new Request('https://cockpit.example.test/'))).toBeUndefined();
  });
});

describe('processAuthEnv', () => {
  // THE ONE PLACE `process.env` IS TOUCHED, and the only place a typo in a
  // variable NAME could hide: every other test in this file injects its
  // environment, so `AUTH_SECRETT` would leave the whole suite green and the
  // deployment refusing every request.
  //
  // AN EARLIER VERSION OF THIS TEST COULD NOT CATCH THAT. It asserted
  // `Object.keys(processAuthEnv())`, which are the keys of the object LITERAL --
  // unconditionally both present whatever `process.env` is read from. It passed
  // on precisely the code the comment above it described as the danger. So it
  // asserts the VALUES now, against sentinels only the right names can produce.
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads AUTH_SECRET and AUTH_PASSWORD_HASH from process.env by those names', () => {
    vi.stubEnv('AUTH_SECRET', 'sentinel-secret');
    vi.stubEnv('AUTH_PASSWORD_HASH', 'sentinel-hash');

    expect(processAuthEnv()).toEqual({
      AUTH_SECRET: 'sentinel-secret',
      AUTH_PASSWORD_HASH: 'sentinel-hash',
    });
  });

  it('is what readAuthConfig reads when nothing is passed', () => {
    // The wiring, not just the reader: `readAuthConfig()`'s default parameter is
    // the production call, and every other test overrides it.
    vi.stubEnv('AUTH_SECRET', FIXTURE_SECRET);
    vi.stubEnv('AUTH_PASSWORD_HASH', FIXTURE_HASH);
    expect(readAuthConfig().ok).toBe(true);

    vi.stubEnv('AUTH_SECRET', '');
    expect(readAuthConfig().ok).toBe(false);
  });
});
