// The configuration and the sessions every auth test uses.
//
// NOTHING HERE IS A SECRET, and the reason is stronger than it used to be. The
// file this replaces held a real scrypt hash of a real string, minted by a real
// script, because the thing under test was a password verifier and a fixture
// built inside the test would only have proved the verifier agreed with itself.
// There is no password now: Auth0 holds the credential, this app holds a
// configuration and a session shape, and both are inert values.
//
// The tenant coordinates below are invented. `cockpit.test` and
// `tenant.example.test` are reserved names that resolve to nothing, so a test
// that accidentally reached the network would fail rather than talk to somebody.
// Nothing here corresponds to the real tenant, and the real one's values are in
// `.env.local`, which git refuses to see.
//
// A `.ts` MODULE RATHER THAN A `.test.ts` ONE, because several test files share
// it and vitest.config.ts's node project includes `server/**/*.test.ts` -- a
// `fixture.test.ts` would be collected as a test file with no tests in it, which
// vitest reports as a failure.

import { generateSessionCookie } from '@auth0/nextjs-auth0/testing';
import { SESSION_COOKIE, type Auth0Env } from './auth0.ts';
import { AUTHN_METHODS_CLAIM } from './passkey.ts';
import { FIXTURE_AUTH0_SECRET } from './published-secrets.ts';

/**
 * 48 characters, over `MIN_SECRET_LENGTH`. Fixed, so a cookie is reproducible
 * across a test file. Defined in ./published-secrets.ts, because it is public:
 * `readAuth0Config` accepts it only for a loopback or `.test` origin, which is
 * why `APP_BASE_URL` below is `cockpit.test`.
 */
export { FIXTURE_AUTH0_SECRET };

/** The environment a correctly configured deployment has. Spread and override to break one part of it. */
export const FIXTURE_AUTH0_ENV: Auth0Env = {
  AUTH0_DOMAIN: 'tenant.example.test',
  AUTH0_CLIENT_ID: 'unit-test-client-id',
  AUTH0_CLIENT_SECRET: 'unit-test-client-secret',
  AUTH0_SECRET: FIXTURE_AUTH0_SECRET,
  APP_BASE_URL: 'https://cockpit.test',
};

/** The `sub` the fixture sessions carry. Auth0's own shape: `<connection>|<id>`. */
export const FIXTURE_SUB = 'auth0|000000000000000000000001';

/**
 * A real, correctly-encrypted session cookie VALUE for a given `amr`.
 *
 * `generateSessionCookie` IS THE SDK'S OWN TEST HELPER --
 * `@auth0/nextjs-auth0/testing` -- and using it rather than hand-rolling a JWE
 * is what makes these tests exercise the real session store: the cookie is
 * encrypted with the same secret, in the same format, and is read back by the
 * same `decrypt` a production request goes through. A hand-made cookie would
 * test a parser nobody ships.
 *
 * IT IS NOT A TEST-MODE BYPASS, and the distinction matters because this repo
 * has a rule against those. Nothing in the app changes shape for a test: the
 * gate decrypts this cookie, reads its `amr`, and refuses it if it is wrong --
 * which is exactly what makes `amr: ['pwd']` a usable test input. A bypass would
 * be a branch in the app that skips the check; this is a caller that holds a
 * valid credential, the way e2e/auth.ts held a valid password.
 *
 * THE POINT OF PARAMETERISING `amr` is that it makes the security property
 * testable from outside: the same helper mints the session that must be let in
 * and the session that must be refused, so the two differ in exactly one value.
 */
export function fixtureSessionCookie(
  amr: unknown,
  sub: string = FIXTURE_SUB,
  secret: string = FIXTURE_AUTH0_SECRET,
): Promise<string> {
  return generateSessionCookie(
    {
      user: { sub, email: 'fixture@example.test', amr },
      tokenSet: { accessToken: 'fixture-access-token', idToken: 'fixture-id-token', expiresAt: 0 },
    },
    { secret },
  );
}

/**
 * A session cookie carrying the post-login ACTION's claim, which is the shape a
 * production session has: Auth0 sends no `amr`, and the Action writes
 * `event.authentication.methods` into `AUTHN_METHODS_CLAIM` instead.
 *
 * `amr` is left out unless given, because "absent" is the real case and a
 * fixture that always set it would hide a check that never reads the claim. That
 * is not hypothetical: server/auth/gate.ts read only `amr` for three months
 * while ./access.ts read the claim, and every gate test used `amr`.
 */
export function fixtureActionSessionCookie(
  methods: unknown,
  {
    amr,
    sub = FIXTURE_SUB,
    secret = FIXTURE_AUTH0_SECRET,
  }: { amr?: unknown; sub?: string; secret?: string } = {},
): Promise<string> {
  return generateSessionCookie(
    {
      user: {
        sub,
        email: 'fixture@example.test',
        ...(amr === undefined ? {} : { amr }),
        [AUTHN_METHODS_CLAIM]: methods,
      },
      tokenSet: { accessToken: 'fixture-access-token', idToken: 'fixture-id-token', expiresAt: 0 },
    },
    { secret },
  );
}

/** The same cookie as a `Cookie:` header value, which is what most callers want. */
export async function fixtureCookieHeader(
  amr: unknown,
  sub: string = FIXTURE_SUB,
  secret: string = FIXTURE_AUTH0_SECRET,
): Promise<string> {
  return `${SESSION_COOKIE}=${await fixtureSessionCookie(amr, sub, secret)}`;
}
