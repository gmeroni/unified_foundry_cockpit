// The session cookie: what it says, how it is signed, and when it stops being
// believed.
//
// ONE COOKIE, NO SERVER STATE. There is one password and no user identity, so
// there is nothing to look up: the cookie carries its own expiry and a signature
// over it, and a request is authenticated if and only if the signature verifies
// and the expiry has not passed. No session table, nothing to sweep, nothing
// that breaks when the database is down -- which matters more than it sounds,
// because an empty configured database REFUSES to open (db/store.ts's
// `EmptyStoreError`), and a gate that needed the store would make the deployment
// that has loaded no data the one deployment nobody can sign in to read the
// remedy on.
//
// THE TOKEN, in full:
//
//     1.<expiry, seconds since epoch>.<HMAC-SHA-256 over "1.<expiry>", base64url>
//
// A version field because a format without one cannot be changed; the expiry in
// the clear because it is not a secret and putting it in the signed payload is
// what stops it being edited.
//
// THE KEY IS DERIVED, NOT USED RAW, and that buys one property worth the four
// lines it costs:
//
//     key = HMAC-SHA-256(AUTH_SECRET, "ufrm-session-v1\n" + AUTH_PASSWORD_HASH)
//
//   * ROTATING THE PASSWORD INVALIDATES EVERY LIVE SESSION. Paste a new
//     `AUTH_PASSWORD_HASH` into Vercel and the derived key changes, so every
//     cookie minted under the old password stops verifying. Without this,
//     changing the password because it leaked would leave whoever has the leaked
//     cookie signed in for up to eight more hours -- the exact window the change
//     was made to close. It also costs nothing to verify: it is one extra HMAC
//     per request, and the cookie carries no fingerprint of the hash, so there is
//     nothing new on the wire.
//   * DOMAIN SEPARATION. The literal prefix means this key cannot collide with
//     any other use of `AUTH_SECRET` a later phase invents.
//
// IT IS STILL SIGNED WITH `AUTH_SECRET`: without that secret the key cannot be
// computed, so a forged cookie needs the secret and not merely the hash (which
// is a public-ish string -- it is pasted into a dashboard and its whole point is
// that it can be).
//
// FAILS CLOSED, EVERYWHERE. `readAuthConfig` returns a problem rather than a
// config when either variable is missing, too short or malformed, and every
// caller treats a problem as "refuse". A deployment with no `AUTH_SECRET` is
// therefore a deployment where NOTHING authenticates and NOTHING is reachable --
// not one where the gate is off. That direction is the whole point: this repo has
// already argued it once, in `shouldAutoSeed`'s header, against a rule whose
// failure mode was "seed the real database".
//
// NODE CRYPTO, AND THAT IS LEGAL HERE. `proxy.ts` -- Next 16's replacement for
// `middleware.ts` -- runs on the NODE runtime by default and the `runtime`
// segment option is not even available in it (node_modules/next/dist/docs/
// 01-app/03-api-reference/03-file-conventions/proxy.md, "Runtime"). So one
// implementation serves the proxy, the route handlers and the tests. Moving any
// of them to the Edge runtime would mean porting this file to
// `crypto.subtle` -- which is possible, and is not a change to make silently.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { parseScryptHash, type ScryptHash } from './password.ts';

/**
 * The cookie name, with the strongest prefix a browser enforces.
 *
 * `__Host-` is not decoration: a browser REFUSES to store a `__Host-` cookie
 * unless it is `Secure`, has `Path=/` and carries no `Domain`. That last one is
 * the valuable half -- without it a cookie set on a sibling subdomain of the
 * deployment could shadow this one, and the prefix makes that impossible in the
 * browser rather than in a comment. `Secure` is then implied, and enforced by
 * the same rule.
 *
 * WHICH MEANS THIS COOKIE DOES NOT WORK OVER PLAIN HTTP except on a
 * "potentially trustworthy" origin -- `localhost` and the loopback literals,
 * which Chrome and Firefox both treat as secure. That covers `npm run dev` and
 * the e2e suite (127.0.0.1) and nothing else, which is the correct set.
 */
export const SESSION_COOKIE = '__Host-ufrm_session';

/** Eight hours: a working day, so nobody is signed out mid-edit, and no longer. */
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

/**
 * What a request without a valid session is told, and all it is told.
 *
 * FIXED TEXT, so there is nothing to interpolate and therefore nothing to leak.
 * It does not say whether a cookie arrived, whether it was expired rather than
 * forged, or whether this deployment has a password configured at all -- the
 * last of those is an explicit requirement of this phase. Same rule and same
 * reason as db/api.ts's INTERNAL_ERROR.
 *
 * HERE, in the module both checks already depend on, rather than in ./gate.ts
 * where it was first written. ./require-session.ts is the second, deliberately
 * independent check and its whole claim is that it does not import the gate; a
 * shared constant living in the gate would quietly make that claim false. And
 * the two refusals have to say the SAME thing: two different bodies would tell a
 * client which of the two checks it tripped.
 */
export const UNAUTHENTICATED_ERROR =
  'Not signed in. Open this deployment in a browser, sign in, and try again.';

/**
 * The floor on `AUTH_SECRET`.
 *
 * 32 characters is 192 bits at base64url density and ~160 bits even of lazy
 * keyboard mashing -- far past any forgery budget. The floor exists because the
 * failure it prevents is silent: a two-character `AUTH_SECRET` produces cookies
 * that verify perfectly and can be forged offline, and nothing about the running
 * app would look different. `scripts/auth-hash.mjs` prints a fresh 64-character
 * one so nobody has to invent it.
 */
export const MIN_SECRET_LENGTH = 32;

/** Exactly the two variables this layer reads. Narrow, so a test can supply them without touching `process.env`. */
export interface AuthEnv {
  readonly AUTH_SECRET?: string | undefined;
  readonly AUTH_PASSWORD_HASH?: string | undefined;
}

/** The verified configuration: a signing key, and the hash to compare a password against. */
export interface AuthConfig {
  readonly key: Buffer;
  readonly hash: ScryptHash;
}

/**
 * Why this deployment cannot authenticate anyone, for the SERVER LOG only.
 *
 * A string constant per cause, and none of them is ever sent to a client: the
 * requirement is that a login failure must not reveal whether a hash is even
 * configured, and "AUTH_PASSWORD_HASH is not set" in a response body is exactly
 * that revelation. These are what `console.error` gets, next to the reference the
 * client is given -- the same trade db/reference.ts makes for driver errors, for
 * the same reason and with the same two halves.
 */
export type AuthConfigProblem =
  | 'AUTH_SECRET is not set'
  | 'AUTH_SECRET is shorter than the 32-character minimum'
  | 'AUTH_PASSWORD_HASH is not set'
  | 'AUTH_PASSWORD_HASH is not a scrypt$N$r$p$salt$key string with in-range parameters';

export type AuthConfigResult =
  | { readonly ok: true; readonly config: AuthConfig }
  | { readonly ok: false; readonly problem: AuthConfigProblem };

/**
 * `process.env`, narrowed to the two names, read through STATIC property access.
 *
 * Static on purpose: Next inlines `process.env.FOO` at build time for some
 * targets, and a dynamic `env[name]` lookup is the shape that silently reads
 * `undefined` there. A function rather than a module-scope constant because the
 * proxy documentation is explicit that a proxy must not rely on module state,
 * and because a test that stubs the environment has to be able to see the change.
 */
export function processAuthEnv(): AuthEnv {
  return {
    AUTH_SECRET: process.env.AUTH_SECRET,
    AUTH_PASSWORD_HASH: process.env.AUTH_PASSWORD_HASH,
  };
}

/**
 * Both variables, checked, and the signing key derived -- or the one sentence
 * saying which of them is wrong.
 *
 * PURE, and takes its environment as an argument, for the reason
 * `server/state.ts`'s `bootError` is pure: the decision IS the safety property,
 * and a safety property a test cannot call a hundred times without a console to
 * silence is a comment. The `processAuthEnv()` default is the production wiring.
 */
export function readAuthConfig(env: AuthEnv = processAuthEnv()): AuthConfigResult {
  const secret = env.AUTH_SECRET;
  if (secret === undefined || secret === '')
    return { ok: false, problem: 'AUTH_SECRET is not set' };
  if (secret.length < MIN_SECRET_LENGTH) {
    return { ok: false, problem: 'AUTH_SECRET is shorter than the 32-character minimum' };
  }

  const encoded = env.AUTH_PASSWORD_HASH;
  if (encoded === undefined || encoded === '') {
    return { ok: false, problem: 'AUTH_PASSWORD_HASH is not set' };
  }
  const hash = parseScryptHash(encoded);
  if (hash === null) {
    return {
      ok: false,
      problem: 'AUTH_PASSWORD_HASH is not a scrypt$N$r$p$salt$key string with in-range parameters',
    };
  }

  return { ok: true, config: { key: deriveSigningKey(secret, encoded), hash } };
}

/** See the header: one HMAC, so rotating the password retires every cookie signed under the old one. */
function deriveSigningKey(secret: string, encodedHash: string): Buffer {
  return createHmac('sha256', secret).update(`ufrm-session-v1\n${encodedHash}`).digest();
}

const TOKEN_VERSION = '1';

/**
 * The signature over the EXACT BYTES of the payload.
 *
 * A STRING AND NOT A PARSED EXPIRY, and that is a fix rather than a style. The
 * first version of this took `expiresAtSeconds: number` and re-serialised it,
 * so verification compared the presented signature against a signature computed
 * from `Number(rawExpiry)` -- which meant `1.01770000000.<sig>` verified against
 * a token minted as `1.1770000000.<sig>`, because both serialise to the same
 * string. Harmless in effect (the expiry is the same instant, so nothing is
 * gained) and wrong in principle: a signature has to cover what was sent, or
 * "the same token" starts meaning "any spelling that parses the same way".
 * `session.test.ts`'s "an expiry spelled differently" case is what found it.
 */
function sign(key: Buffer, payload: string): Buffer {
  return createHmac('sha256', key).update(payload).digest();
}

/** A token good for `SESSION_TTL_SECONDS` from `nowMs`. */
export function mintSession(config: AuthConfig, nowMs: number = Date.now()): string {
  const expiresAtSeconds = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const payload = `${TOKEN_VERSION}.${expiresAtSeconds}`;
  return `${payload}.${sign(config.key, payload).toString('base64url')}`;
}

/**
 * Is this token one we signed, and is it still in date?
 *
 * THE ORDER IS SIGNATURE THEN MEANING, and that is not merely tidy: nothing in
 * the payload is interpreted until the payload is known to be ours. Both
 * outcomes are the same `false`, so the order leaks nothing either way -- what
 * it buys is that an unsigned token never reaches a parse.
 *
 * `timingSafeEqual` on the raw bytes, with the length checked first because it
 * throws on a mismatch. The length of OUR signature is always 32 bytes, so a
 * different length is a token we did not mint and there is nothing to compare;
 * refusing on length reveals only the length, which the attacker chose.
 *
 * REJECTS EVERYTHING IT DOES NOT RECOGNISE: a missing cookie, an empty string,
 * the wrong number of dot-separated fields, a version that is not `1`, an expiry
 * that is not digits, base64url that is not base64url. There is no branch here
 * that returns `true` without a verified signature.
 */
export function verifySession(
  config: AuthConfig,
  token: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (token === null || token === undefined) return false;

  // Split at the LAST dot, so the payload is whatever the signature covered
  // rather than a re-assembly of parsed fields. A token with the wrong number of
  // fields then fails on the signature, and the shape check below is about what
  // the payload MEANS rather than about finding the signature.
  const lastDot = token.lastIndexOf('.');
  if (lastDot <= 0) return false;
  const payload = token.slice(0, lastDot);
  const rawSignature = token.slice(lastDot + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(rawSignature)) return false;

  const presented = Buffer.from(rawSignature, 'base64url');
  const expected = sign(config.key, payload);
  if (presented.length !== expected.length) return false;
  if (!timingSafeEqual(presented, expected)) return false;

  // Only now is the payload trusted enough to read. Digits only, so a version or
  // an expiry this code never minted cannot be interpreted at all.
  const parts = payload.split('.');
  if (parts.length !== 2) return false;
  const [version, rawExpiry] = parts as [string, string];
  if (version !== TOKEN_VERSION) return false;
  if (!/^\d+$/.test(rawExpiry)) return false;

  return Number(rawExpiry) * 1000 > nowMs;
}

/**
 * Read one cookie out of a `Cookie` header.
 *
 * HERE, AND USED BY BOTH CHECKS. ./gate.ts and ./require-session.ts each verify
 * the session, and for one draft they read the cookie DIFFERENTLY: the gate
 * through `NextRequest.cookies`, which `decodeURIComponent`s the value and --
 * being Map-backed -- keeps the LAST of a duplicated name, and require-session
 * through a hand-written parser that did neither. Both still failed closed,
 * because `/api/state` requires both to pass and neither can produce a valid
 * signature. But two parsers that disagree about what "the cookie" is are the
 * shape of a hole rather than a hole, and this repo has already spent a review
 * on a check that held in three of the four places it was needed. One parser.
 *
 * NO PERCENT-DECODING, and that is a decision rather than an omission. A token
 * this module mints is `1.<digits>.<base64url>` -- every character of which is
 * cookie-safe, so no browser ever encodes it and there is nothing to decode. A
 * `decodeURIComponent` here would only add a throw on malformed input to catch,
 * and would make `%31.…` verify as `1.…`, which is a second spelling of a
 * token: exactly the class of confusion `verifySession` signs the exact bytes to
 * avoid. A percent-encoded token therefore does not verify, which is the
 * fail-closed direction; `session.test.ts` pins it.
 *
 * The parse is strict about the only thing that matters -- which bytes are the
 * value. Names are split on the FIRST `=` (a value may contain `=`; base64
 * padding does), whitespace around the pair is trimmed, and an optional pair of
 * double quotes is stripped because RFC 6265 permits a quoted value and some
 * proxies add them. A malformed pair is SKIPPED rather than aborting the scan: a
 * client sending one junk cookie must not be able to hide a valid session behind
 * it.
 */
export function readCookie(header: string | null, name: string): string | undefined {
  if (header === null) return undefined;
  for (const pair of header.split(';')) {
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    if (pair.slice(0, eq).trim() !== name) continue;
    const raw = pair.slice(eq + 1).trim();
    return raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
  }
  return undefined;
}

/** The session token this request carries, if any. One line, so both checks spell it the same way. */
export function sessionToken(request: Request): string | undefined {
  return readCookie(request.headers.get('cookie'), SESSION_COOKIE);
}

/**
 * The `Set-Cookie` value, spelled out rather than assembled by a helper.
 *
 * Every attribute here is doing a job:
 *   * `HttpOnly` -- script cannot read it, so an XSS that gets past the CSP
 *     still cannot exfiltrate the session.
 *   * `Secure` -- required by the `__Host-` prefix, and it means the cookie
 *     never travels in clear.
 *   * `SameSite=Lax` -- the cookie is NOT sent on a cross-site POST, which is
 *     what stops another origin's page from driving a `PUT /api/state` with the
 *     user's session. It IS sent on a top-level cross-site navigation, which is
 *     what makes a bookmarked link work.
 *   * `Path=/` -- required by `__Host-`, and correct: the gate covers every path.
 *   * `Max-Age` -- the browser's copy of the same eight hours the signature
 *     enforces. The signature is the authority; this only stops the browser
 *     hoarding a token that stopped working.
 */
export function sessionCookie(token: string): string {
  return [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    `Max-Age=${SESSION_TTL_SECONDS}`,
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
  ].join('; ');
}
