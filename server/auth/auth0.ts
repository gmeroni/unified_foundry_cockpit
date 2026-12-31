// The Auth0 client, its configuration, and the three routes this app exposes.
//
// AUTH0 OWNS IDENTITY; THIS APP OWNS AUTHORISATION. That split is the whole
// design of the phase. Auth0 holds the users, the passkeys, the invitations, the
// dashboard and the audit log; db/roles.ts holds who may write the cockpit. The
// two meet at exactly one value -- the `sub` -- and nothing else crosses.
//
// -------------------------------------------------------------------------
// THE SDK DOES NOT FAIL CLOSED, SO THIS FILE DOES
// -------------------------------------------------------------------------
//
// `new Auth0Client({})` with no configuration at all does NOT throw. Read
// `validateAndExtractRequiredOptions` in
// node_modules/@auth0/nextjs-auth0/dist/server/client.js: it collects the
// missing names, builds an error message, and then calls `console.error` and
// returns the object with `undefined` in it. The constructor carries on. So a
// deployment with no `AUTH0_DOMAIN` gets a client that looks constructed and
// fails somewhere later, in a shape nothing here chose.
//
// That is the opposite of what the gate this replaces did, and the old
// behaviour is the one worth keeping: a deployment that cannot authenticate
// anybody must refuse EVERY request, not serve them. `readAuth0Config` below is
// that check, and it is a pure function so `auth0.test.ts` can run every branch
// of it -- including "this deployment has no secret", which is the branch whose
// regression would be invisible.
//
// -------------------------------------------------------------------------
// WHY `APP_BASE_URL` IS REQUIRED RATHER THAN INFERRED
// -------------------------------------------------------------------------
//
// The SDK will resolve a base URL from the incoming request when `APP_BASE_URL`
// is unset. That is convenient and it is a header the caller controls: the
// callback URL, the post-logout URL and the `returnTo` validation are all built
// from it, so a request arriving with a forged `Host` gets an authorization
// redirect pointing somewhere else. Auth0's allowed-callback list is the thing
// that actually stops the code being delivered -- but "a second system's
// allowlist is what stops this" is not a property to rely on in the file that
// builds the URL. The Auth0 skill's Vercel reference says the same thing in one
// line: "do not derive it from an untrusted request header in code."
//
// So it is required, and a deployment without it refuses everything. The cost is
// one environment variable per environment, listed in .env.example.
//
// -------------------------------------------------------------------------
// THE SESSION ROLLS: 12 HOURS IDLE, 7 DAYS AT MOST
// -------------------------------------------------------------------------
//
// `rolling: true`, `inactivityDuration` 12 h (`SESSION_IDLE_SECONDS`),
// `absoluteDuration` 7 d (`SESSION_SECONDS`). A session dies 12 hours after
// its last request, and 7 days after sign-in however busy it was. Until
// 2026-12-27 it was a fixed 7-day cookie, so a copied cookie stayed good for a
// week after its owner signed out; the idle limit cuts that to 12 hours for
// anybody who walks away, without signing out the person still working.
//
// The cookie is still the whole session (stateless, a JWE), so sign-out cannot
// kill a copy of it; only expiry and `app_user.revoked_at` do. Ending every
// session of a person server-side needs a "valid after" stamp on `app_user`,
// which is a migration and is not built.
//
// HOW IT IS EXTENDED, AND WHY NOT BY THE SDK'S MIDDLEWARE. The SDK extends a
// rolling session in `auth0.middleware()`, which would mean handing it every
// request -- and that handler is not only the routes below: read `handler` in
// dist/server/auth-client.js and the last two branches before the fallthrough
// are `startsWith("/me/")` and `startsWith("/my-org/")`, the hosted My Account
// and My Organization portals. Running it on every path would mount two
// prefixes this app never asked for, ahead of the gate. So the SDK handler is
// still invoked ONLY for the exact paths in `AUTH_ROUTES` (`/me/anything` is
// gated like any other path; `server/auth/gate.test.ts` pins it), and the gate
// extends an admitted session itself with `extendSession` below, which rewrites
// the cookie through the SDK's own store and nothing else.

import { AUTHN_METHODS_CLAIM } from './passkey.ts';
import { PUBLISHED_AUTH0_SECRETS } from './published-secrets.ts';
import { failureReference } from '../../db/reference.ts';
import { Auth0Client } from '@auth0/nextjs-auth0/server';
import type { SessionData, User } from '@auth0/nextjs-auth0/types';
// `next/server.js`, WITH THE EXTENSION, because plain-Node scripts load this
// file (scripts/check-gate.mjs and the e2e setup reach it through e2e/auth.ts).
// `next` has no `exports` map, so Node's ESM resolver finds `server.js` only
// when asked for it by name; the bundlers and vitest accept either form. The
// SDK imports it the same way.
import { NextResponse } from 'next/server.js';
import type { NextRequest } from 'next/server';

/**
 * The ABSOLUTE limit: one week from sign-in, however active the session. It
 * was eight hours until 2026-10-05, and the session did not roll until
 * 2026-12-27 (see `SESSION_IDLE_SECONDS` for what changed).
 *
 * THE ARGUMENT FOR EIGHT HOURS WAS NOT WRONG, IT WAS ANSWERED. It read: a
 * working day, so nobody is signed out mid-edit, and no longer -- the same
 * number the shared-password cookie used, on the grounds that the argument did
 * not depend on how the session was obtained. That last clause is the part
 * that stopped being true. The shared password was a secret anybody could
 * replay, so a short window was the only thing limiting a leak; a passkey
 * cannot be replayed, and `isPasskeyAuthentication` re-reads the evidence on
 * EVERY request rather than trusting the cookie because it is young.
 *
 * SO THE COST OF THE SHORT WINDOW WAS BEING PAID TWICE. The session did not
 * roll then, so eight hours was eight hours of WALL CLOCK, not of idleness: a
 * reader who opened the cockpit at nine was signed out at five mid-sentence,
 * and the re-entry was worse than the interruption (see the note on silent
 * re-authentication below `authorizationParameters`). A week is a hard
 * ceiling -- the idle limit extends on use, this does not -- and revocation is
 * immediate regardless, because `app_user` is read per request and a revoked
 * row bites on the next one.
 *
 * The user asked for a week on 2026-10-05 after being signed out repeatedly
 * on the preview. It is their data and their risk; this records the reasoning
 * so the next reader can re-open it rather than guess what the number meant.
 */
export const SESSION_SECONDS = 7 * 24 * 60 * 60;

/**
 * The INACTIVITY limit: twelve hours after the last request, the session is
 * gone.
 *
 * Twelve, not eight, so a working day plus an evening look-in does not end in
 * a sign-in prompt -- the complaint that moved `SESSION_SECONDS` to a week --
 * and short enough that a cookie copied from a machine its owner has left is
 * dead by the next morning rather than good for the rest of the week.
 */
export const SESSION_IDLE_SECONDS = 12 * 60 * 60;

/**
 * The session cookie name, with the strongest prefix a browser enforces.
 *
 * `__Host-` is not decoration, and on `*.vercel.app` it is doing real work: a
 * browser REFUSES to store a `__Host-` cookie that carries a `Domain`, so no
 * sibling subdomain can set one that shadows this. Sibling subdomains of
 * `vercel.app` are OTHER PEOPLE'S DEPLOYMENTS, which makes that a live concern
 * rather than a theoretical one.
 *
 * The prefix also requires `Secure` and `Path=/`, which is why `secure` is
 * forced below rather than left to the SDK's protocol sniff.
 */
export const SESSION_COOKIE = '__Host-ufrm_session';

/**
 * What a request without a valid session is told, and all it is told.
 *
 * FIXED TEXT, so there is nothing to interpolate and therefore nothing to leak.
 * It does not say whether a cookie arrived, whether it was expired rather than
 * forged, whether the login used the wrong method, or whether this deployment is
 * configured at all. Same rule and same reason as db/api.ts's INTERNAL_ERROR,
 * and the same single sentence the password gate used, so the change of provider
 * is not observable from outside.
 */
export const UNAUTHENTICATED_ERROR =
  'Not signed in. Open this deployment in a browser, sign in, and try again.';

/**
 * Exactly the environment this module reads. Narrow, so a test can supply it
 * without touching `process.env`.
 */
export interface Auth0Env {
  readonly AUTH0_DOMAIN?: string | undefined;
  readonly AUTH0_CLIENT_ID?: string | undefined;
  readonly AUTH0_CLIENT_SECRET?: string | undefined;
  readonly AUTH0_SECRET?: string | undefined;
  readonly APP_BASE_URL?: string | undefined;
  /** Not an Auth0 setting: ./identity.ts reads it to key `app_user` by tenant. */
  readonly VERCEL_ENV?: string | undefined;
}

export interface Auth0Config {
  readonly domain: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly secret: string;
  readonly appBaseUrl: string;
}

/**
 * Why this deployment cannot authenticate anyone, for the SERVER LOG only.
 *
 * A string per cause, and none is ever sent to a client: a refusal must not
 * reveal whether the deployment is configured. These go to `console.error` next
 * to a `failureReference()`, which is the same trade db/reference.ts makes for
 * driver errors.
 */
export type Auth0ConfigProblem =
  | 'AUTH0_DOMAIN is not set'
  | 'AUTH0_DOMAIN must be a bare hostname, with no scheme and no path'
  | 'AUTH0_CLIENT_ID is not set'
  | 'AUTH0_CLIENT_SECRET is not set'
  | 'AUTH0_SECRET is not set'
  | 'AUTH0_SECRET is shorter than the 32-character minimum'
  | 'AUTH0_SECRET is a value published in this repository'
  | 'AUTH0_SECRET is too repetitive to be random'
  | 'APP_BASE_URL is not set'
  | 'APP_BASE_URL is not an absolute http(s) origin';

export type Auth0ConfigResult =
  | { readonly ok: true; readonly config: Auth0Config }
  | { readonly ok: false; readonly problem: Auth0ConfigProblem };

/**
 * The floor on `AUTH0_SECRET`, which encrypts the session cookie.
 *
 * The same 32 characters the previous cookie-signing secret required, for the
 * same reason: the failure a short one causes is silent. `AUTH0_SECRET` is what
 * the stateless session store encrypts with, so a guessable one is a forgeable
 * session, and nothing about the running app would look different. The Vercel
 * integration mints a long one; this floor is for the day somebody sets it by
 * hand.
 */
export const MIN_SECRET_LENGTH = 32;

/**
 * The floor on `AUTH0_SECRET`'s ESTIMATED entropy, in bits.
 *
 * A guard against DEGENERATE values -- `xxxx…`, `abcabc…`, a word repeated to
 * length -- and not a strength meter. The estimate is the string's Shannon
 * entropy per character times its length, which is what a random string of
 * that alphabet would carry. `openssl rand -hex 32` (what Auth0 documents)
 * scores about 240; a 32-character hex string about 116; 32 copies of one
 * character scores 0. A passphrase can score high and still be guessable,
 * which is why the published values are refused by name as well.
 *
 * WHY 64, WELL UNDER A RANDOM VALUE'S SCORE. The estimate of a SHORT random
 * string varies: across two million random 32-character hex strings the
 * lowest scored about 86, and about one in ten thousand scored under 96. A
 * floor that close refuses real secrets, at boot, by chance. 64 sits far
 * below anything a random 32-character value scores and still far above the
 * degenerate shapes it exists for (one character with one odd one out scores
 * under 10; two runs of sixteen score 32).
 */
export const MIN_SECRET_ENTROPY_BITS = 64;

/**
 * Shannon entropy per character times length: an upper bound, for a floor.
 *
 * ZERO FOR A REPEATED PATTERN. Per-character frequencies cannot see order, so
 * `abcd` sixteen times scores like 64 characters drawn from four -- 128 bits --
 * while holding four characters' worth. A string that is a shorter string
 * repeated is scored as that shorter string, once.
 */
export function estimatedEntropyBits(value: string): number {
  const period = shortestPeriod(value);
  if (period < [...value].length) return estimatedEntropyBits([...value].slice(0, period).join(''));
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  const length = [...value].length;
  let perChar = 0;
  for (const count of counts.values()) {
    const p = count / length;
    perChar -= p * Math.log2(p);
  }
  return perChar * length;
}

/**
 * The length of the shortest prefix that, repeated (the last copy possibly
 * cut short), spells `value`. The full length when nothing repeats.
 */
function shortestPeriod(value: string): number {
  const chars = [...value];
  for (let p = 1; p <= chars.length / 2; p += 1) {
    let repeats = true;
    for (let i = p; i < chars.length && repeats; i += 1) repeats = chars[i] === chars[i - p];
    if (repeats) return p;
  }
  return chars.length;
}

/**
 * An origin only this machine can reach: loopback, or a name under the
 * reserved `.test` TLD (RFC 2606), which resolves nowhere. The only places a
 * published secret is acceptable, because nobody else can be sent a cookie
 * for them.
 */
function isLocalOnlyOrigin(appBaseUrl: string): boolean {
  let host: string;
  try {
    host = new URL(appBaseUrl).hostname;
  } catch {
    return false;
  }
  return (
    host === '127.0.0.1' ||
    host === 'localhost' ||
    host === '[::1]' ||
    host === 'test' ||
    host.endsWith('.test')
  );
}

/**
 * `process.env`, narrowed to the five names, through STATIC property access.
 *
 * Static on purpose: Next inlines `process.env.FOO` at build time for some
 * targets, and a dynamic `env[name]` lookup is the shape that silently reads
 * `undefined` there. A function rather than a module constant because the proxy
 * documentation is explicit that a proxy must not rely on module state, and
 * because a test that stubs the environment has to be able to see the change.
 */
export function processAuth0Env(): Auth0Env {
  return {
    AUTH0_DOMAIN: process.env.AUTH0_DOMAIN,
    AUTH0_CLIENT_ID: process.env.AUTH0_CLIENT_ID,
    AUTH0_CLIENT_SECRET: process.env.AUTH0_CLIENT_SECRET,
    AUTH0_SECRET: process.env.AUTH0_SECRET,
    APP_BASE_URL: process.env.APP_BASE_URL,
    VERCEL_ENV: process.env.VERCEL_ENV,
  };
}

/**
 * Every variable checked, or the one sentence saying which is wrong.
 *
 * PURE, and takes its environment as an argument, for the reason the gate's
 * config reader was: the decision IS the safety property, and a safety property
 * a test cannot call a hundred times is a comment.
 *
 * THE DOMAIN IS CHECKED FOR SHAPE, not merely for presence. The SDK builds
 * `https://${domain}/...` by string concatenation, so a value of
 * `https://tenant.auth0.com` produces `https://https://tenant.auth0.com/...` and
 * a value with a path or an `@` in it produces a URL pointing somewhere else
 * entirely. The Auth0 skill lists "AUTH0_DOMAIN includes https://" as a common
 * mistake; this turns it from a mistake into a refusal.
 */
export function readAuth0Config(env: Auth0Env = processAuth0Env()): Auth0ConfigResult {
  const domain = env.AUTH0_DOMAIN;
  if (domain === undefined || domain === '')
    return { ok: false, problem: 'AUTH0_DOMAIN is not set' };
  if (!isBareHostname(domain)) {
    return {
      ok: false,
      problem: 'AUTH0_DOMAIN must be a bare hostname, with no scheme and no path',
    };
  }

  const clientId = env.AUTH0_CLIENT_ID;
  if (clientId === undefined || clientId === '')
    return { ok: false, problem: 'AUTH0_CLIENT_ID is not set' };

  const clientSecret = env.AUTH0_CLIENT_SECRET;
  if (clientSecret === undefined || clientSecret === '')
    return { ok: false, problem: 'AUTH0_CLIENT_SECRET is not set' };

  const secret = env.AUTH0_SECRET;
  if (secret === undefined || secret === '')
    return { ok: false, problem: 'AUTH0_SECRET is not set' };
  if (secret.length < MIN_SECRET_LENGTH) {
    return { ok: false, problem: 'AUTH0_SECRET is shorter than the 32-character minimum' };
  }
  if (estimatedEntropyBits(secret) < MIN_SECRET_ENTROPY_BITS) {
    return { ok: false, problem: 'AUTH0_SECRET is too repetitive to be random' };
  }

  const appBaseUrl = env.APP_BASE_URL;
  if (appBaseUrl === undefined || appBaseUrl === '')
    return { ok: false, problem: 'APP_BASE_URL is not set' };
  if (!isHttpOrigin(appBaseUrl)) {
    return { ok: false, problem: 'APP_BASE_URL is not an absolute http(s) origin' };
  }

  // THE PUBLISHED SECRETS, refused for any origin somebody else can reach.
  // The unit fixture and the e2e server each commit one, so a deployment that
  // borrowed either -- "to get a preview working" -- would accept a session
  // cookie anybody can mint, for any `sub`. Checked after APP_BASE_URL because
  // the exemption is about where the deployment answers.
  if (PUBLISHED_AUTH0_SECRETS.includes(secret) && !isLocalOnlyOrigin(appBaseUrl)) {
    return { ok: false, problem: 'AUTH0_SECRET is a value published in this repository' };
  }

  return { ok: true, config: { domain, clientId, clientSecret, secret, appBaseUrl } };
}

/**
 * A hostname and nothing else: no scheme, no path, no query, no credentials, no
 * port.
 *
 * Written as a positive character-class test rather than as a list of things to
 * reject, because a denylist here has to anticipate every separator a URL parser
 * treats specially -- and `https://evil.test\@tenant.auth0.com` is the kind of
 * value that gets through those. Letters, digits, dots and hyphens; at least one
 * dot; no leading or trailing dot or hyphen.
 */
function isBareHostname(value: string): boolean {
  return /^(?!-)[A-Za-z0-9-]+(?<!-)(\.(?!-)[A-Za-z0-9-]+(?<!-))+$/.test(value);
}

/** An absolute http(s) URL whose path is `/` -- an ORIGIN, not a page. */
function isHttpOrigin(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username !== '' || url.password !== '') return false;
  if (url.search !== '' || url.hash !== '') return false;
  return url.pathname === '/';
}

/**
 * The claims kept in the session cookie, and nothing else.
 *
 * A POSITIVE PROJECTION RATHER THAN THE SDK'S FILTER. Without a
 * `beforeSessionSaved` hook the SDK calls `filterDefaultIdTokenClaims`, which
 * removes the standard OIDC claims and keeps everything else -- so any claim a
 * tenant Action ever adds lands in a cookie this app hands to the browser on
 * every request. Choosing the four fields instead means the cookie's contents
 * are decided here, in a list a reviewer can read, and adding to it is a diff.
 *
 * `amr` IS THE POINT OF THE HOOK. It is a standard claim, so the default filter
 * drops it -- and it is the value `isPasskeyAuthentication` needs on every
 * request, not only at callback time. The Auth0 skill's MFA reference names this
 * exact trap: "Some SDKs persist only a default claim subset, so `amr` is
 * silently absent and the check never passes."
 *
 * IT IS NOT HAND-DECODING THE TOKEN. The hook is handed the session the SDK
 * built from an ID TOKEN IT HAS ALREADY VERIFIED -- signature, issuer, audience,
 * expiry -- so this reads a validated claim rather than parsing a JWT, which is
 * the mistake the same reference warns against two rows down.
 */
export function projectSessionUser(user: User): User {
  return {
    sub: user.sub,
    ...(user.email === undefined ? {} : { email: user.email }),
    // Whether Auth0 verified that address (migration 0020 stores it for the
    // admin panel). Kept only as a real boolean; anything else is dropped and
    // reads as unverified.
    ...(typeof user['email_verified'] === 'boolean'
      ? { email_verified: user['email_verified'] }
      : {}),
    ...(user.name === undefined ? {} : { name: user.name }),
    amr: user['amr'],
    // The Action's claim, and it MUST be listed here. This projection is an
    // allowlist -- anything not named is dropped before the session is saved --
    // so adding the claim to the token without adding it here would leave the
    // gate judging `undefined` and refusing everyone, with the Action installed
    // and apparently working. Verified by a test that pins the exact key set.
    [AUTHN_METHODS_CLAIM]: user[AUTHN_METHODS_CLAIM],
  };
}

/** The `beforeSessionSaved` hook, split out so a test can call it directly. */
export function keepPasskeyEvidence(session: SessionData): SessionData {
  return { ...session, user: projectSessionUser(session.user) };
}

/**
 * The SDK routes this app exposes, and NOT the ones it does not.
 *
 * THREE EXACT PATHS. The SDK's route table has twenty-one entries -- MFA
 * enrolment, passwordless start/verify, embedded passkey register/challenge/
 * get-token, an access-token endpoint, back-channel logout, connect-account --
 * and it matches each of them by exact pathname (`handler` in
 * dist/server/auth-client.js). Universal Login does the whole ceremony on
 * Auth0's own page, so this app needs the redirect out, the redirect back, and
 * the way out again. Every other entry is a surface with no caller.
 *
 * A path NOT listed here is not "blocked" by anything clever: `server/auth/gate.ts`
 * never hands it to the SDK, so it falls through to the gate's normal decision
 * and is refused like `/nonsense`. That is the fail-closed direction -- the list
 * says what IS reachable, the way `PUBLIC_PATHS` does, rather than what is not.
 *
 * `/auth/profile` IS DELIBERATELY ABSENT, and it is the one that costs something:
 * it is what the SDK's `useUser()` client hook fetches. This app does not use
 * that hook -- the signed-in identity comes from the server, through
 * `app/(cockpit)/layout.tsx`, which has to read it anyway to check the role. So
 * the endpoint would exist only to hand the browser a second copy of what the
 * document already carries.
 *
 * THESE STRINGS MUST MATCH `routes` BELOW. They are asserted equal in
 * `auth0.test.ts` against the constructed client's own table, so an SDK default
 * that moves, or a `NEXT_PUBLIC_*_ROUTE` override, fails a test instead of
 * quietly leaving a path allowlisted that the SDK no longer answers -- or, worse,
 * leaving the login route gated and the deployment unable to sign anybody in.
 */
export const AUTH_ROUTES = {
  login: '/auth/login',
  callback: '/auth/callback',
  logout: '/auth/logout',
} as const;

/** The Auth0 login route: where `SIGN_IN_PATH`'s doors lead, and where a one-bounce re-authentication goes. */
export const LOGIN_PATH = AUTH_ROUTES.login;

/**
 * Where a browser that authenticated but may not come in is sent.
 *
 * WITHOUT THIS PAGE THE GATE LOOPS, and the loop is not hypothetical: refuse a
 * signed-in-but-not-by-passkey browser back to `/auth/login`, and the SDK
 * redirects to Auth0, which still has its own session, which returns a fresh
 * code, which mints the same refused session, forever. A terminal page is the
 * only exit that does not depend on the user knowing to stop.
 *
 * It is in the public allowlist for the same reason: the browser reaching it has
 * a session this app refuses, so a page that required one could not be shown.
 * It carries no data -- one sentence and a sign-out link.
 */
export const DENIED_PATH = '/denied';

/**
 * The app's own front door: where a signed-out browser is sent first.
 *
 * A PUBLIC PAGE THE APP OWNS, rather than a redirect straight into Auth0. It
 * explains that sign-in is by passkey and offers two doors -- "sign in" (to
 * `/auth/login`) and "create your account" (to `/auth/login?screen_hint=signup`)
 * -- so a first-time visitor is not dropped on a Universal Login screen with no
 * context. Public for the reason `DENIED_PATH` is: its visitor has no session.
 * Only the gate's `refuse` and ./access.ts's `pageOutcome` send anonymous
 * browsers here; `reauthenticate` still goes straight to `LOGIN_PATH`, because a
 * person who has just created a passkey needs the round trip, not an
 * explanation of it.
 */
export const SIGN_IN_PATH = '/sign-in';

/**
 * Where a browser that IS signed in, by a passkey, and still may not see the
 * cockpit is sent: a pending self-registration, or a revoked account.
 *
 * NOT PUBLIC, AND THAT IS THE DIFFERENCE FROM `DENIED_PATH`. `/denied` has to
 * answer without a session because the session its visitor holds is one
 * `server/auth/gate.ts` refuses outright -- the gate would never let them
 * through to a page. A pending user's session is one the gate ACCEPTS; only
 * `./access.ts` refuses it, on the role. So this path is gated like every other
 * page, which means an anonymous request to it gets the ordinary redirect to
 * Auth0 rather than a page telling the internet this deployment has an approval
 * queue.
 *
 * IT RENDERS THE VISITOR'S OWN `sub`, which is how the bootstrap admin finds
 * the value `COCKPIT_BOOTSTRAP_SUB` and `npm run role` need. An opaque
 * identifier shown to the person it identifies leaks nothing; the alternative
 * is reading it out of a server log.
 */
export const NO_ACCESS_PATH = '/no-access';

/**
 * The client, built once per process, from a configuration that has been
 * checked.
 *
 * EVERY VALUE IS PASSED EXPLICITLY, none left to the SDK's own `process.env`
 * reads. Otherwise `readAuth0Config` would be checking one set of values while
 * the client used another -- which is exactly the "two sources of truth"
 * failure `mayAutoSeed` in server/state.ts was created to end.
 *
 * PINNED TO globalThis rather than to a module-scope `let`, for the reason
 * server/state.ts pins the store: Next re-evaluates modules on hot update and
 * compiles server code into two module graphs, so a module-scope singleton is
 * not one. Two clients would mean two discovery caches and two sets of
 * transaction state.
 */
interface ClientHolder {
  __ufrmAuth0?: { readonly config: Auth0Config; readonly client: Auth0Client };
}

const holder = globalThis as unknown as ClientHolder;

export function auth0ClientFor(config: Auth0Config): Auth0Client {
  const held = holder.__ufrmAuth0;
  if (held !== undefined && sameConfig(held.config, config)) return held.client;

  const client = new Auth0Client({
    domain: config.domain,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    secret: config.secret,
    appBaseUrl: config.appBaseUrl,
    routes: AUTH_ROUTES,
    beforeSessionSaved: (session) => Promise.resolve(keepPasskeyEvidence(session)),
    // A failed callback is a refusal page, not the SDK's 500. See
    // `finishCallback`.
    onCallback: (error, context) => Promise.resolve(finishCallback(error, context, config)),
    // `prompt: login` IS THE FIX FOR A REAL BUG, OBSERVED 2026-10-05: an
    // expired session landed the reader on /denied rather than on a login
    // screen. The chain is not obvious. This app's session dies; the gate
    // sends the browser to /auth/login; AUTH0'S OWN SSO SESSION HAS NOT
    // EXPIRED, so Auth0 answers without asking the user anything and returns
    // a fresh code; a silent re-authentication performed no WebAuthn
    // ceremony, so the new ID token carries no passkey evidence; and
    // `isPasskeyAuthentication` correctly refuses it. Every step is working
    // as designed and the result is a dead end that says "you are signed in,
    // but not with a passkey" to somebody who signed in with one an hour ago.
    //
    // `prompt=login` makes that re-authentication INTERACTIVE, so the reader
    // gets the passkey prompt they expected and comes back with real evidence.
    // It does not widen the check -- app/denied/page.tsx stays exactly as it
    // is, as the backstop for a session that really did use another method.
    //
    // IT HAS TO BE CONFIGURED HERE AND CANNOT BE A LINK. The Auth0 skill
    // suggests `<a href="/auth/login?prompt=login">`; in this app
    // `hasOnlyAllowedAuthParams` (server/auth/gate.ts) permits `returnTo` and
    // nothing else, so that href is refused by our own gate before it reaches
    // the SDK. Server-side config is the only route, which is the correct one
    // anyway: it applies to every login rather than the ones that remembered.
    //
    // `scope` IS STATED, NOT INHERITED: see `AUTHORIZATION_PARAMETERS`.
    authorizationParameters: AUTHORIZATION_PARAMETERS,
    // The SDK's own `/auth/access-token` endpoint, off. This app calls no API
    // with an access token, so an endpoint that hands one to the browser is a
    // way to leak a credential and nothing else. It defaults to ON.
    enableAccessTokenEndpoint: false,
    session: {
      // See the header: rolling, extended by the gate through `extendSession`
      // rather than by the SDK's middleware, so `/me/` never becomes reachable.
      rolling: true,
      inactivityDuration: SESSION_IDLE_SECONDS,
      absoluteDuration: SESSION_SECONDS,
      cookie: {
        name: SESSION_COOKIE,
        // FORCED, not sniffed. The SDK sets `secure` from the protocol of
        // `appBaseUrl`, which is http on 127.0.0.1 for the e2e run -- and a
        // `__Host-` cookie without `Secure` is refused by the browser outright.
        // Chromium treats loopback as a trustworthy origin, so a `Secure` cookie
        // IS stored there; forcing it means the suite exercises the same cookie
        // production sets, on the axis that matters most.
        secure: true,
        sameSite: 'lax',
        path: '/',
      },
    },
    // ONE LOGIN TRANSACTION AT A TIME. With parallel transactions every hit on
    // the public /auth/login sets another hour-long `__txn_<state>` cookie on
    // Path=/, so a page that opens the login URL many times can grow this
    // origin's Cookie header until every request is refused for that hour. The
    // cost: two tabs signing in at the same moment, of which the second
    // callback fails state and lands on /sign-in (`finishCallback`).
    enableParallelTransactions: false,
    transactionCookie: {
      // The short-lived state/PKCE cookie. `Lax` is correct and deliberate: the
      // callback is a top-level GET navigation from Auth0, which a Lax cookie IS
      // sent on. `None` would be needed only for a framed or `form_post`
      // callback, and this app is neither -- the Auth0 skill's v0 reference
      // spells that distinction out.
      sameSite: 'lax',
      secure: true,
    },
  });

  holder.__ufrmAuth0 = { config, client };
  return client;
}

/**
 * What every login asks Auth0 for.
 *
 * `scope` HAS NO `offline_access`. The SDK's default asks for it, so until
 * 2026-12-27 every session cookie carried a refresh token -- which nothing in
 * this app uses (it calls no API, and `/auth/access-token` is off), and which
 * outlives sign-out: whoever copied the cookie could mint fresh tokens for
 * this client until Auth0 expired the refresh token. Without it the cookie
 * holds an ID token and a short-lived access token, nothing renewable.
 *
 * `prompt: login` is the fix for the silent re-authentication dead end; the
 * comment at `authorizationParameters` in `auth0ClientFor` has the story.
 */
export const AUTHORIZATION_PARAMETERS = {
  scope: 'openid profile email',
  prompt: 'login',
} as const;

/** What the SDK hands `onCallback` about where the login meant to go. */
export interface CallbackContext {
  readonly returnTo?: string | undefined;
}

/**
 * The response to `/auth/callback`: the page the login was for, or -- when the
 * callback cannot be completed -- the sign-in page.
 *
 * WITHOUT THIS HOOK A FAILED CALLBACK IS A 500. The SDK answers a callback with
 * no `state`, a stale or replayed one, or an error from Auth0 with a plain-text
 * 500 naming the cause ("The state parameter is missing."). Nothing is wrong
 * with the server in any of those cases: a bookmark, a back button or an
 * expired transaction cookie gets there. So the reason goes to the server log
 * against a reference, and the browser goes back to `SIGN_IN_PATH`, where
 * signing in again starts a fresh transaction. That page is static, so a
 * callback that keeps failing cannot loop on its own.
 *
 * ON SUCCESS IT DOES WHAT THE SDK'S DEFAULT DOES: redirect to `returnTo`
 * resolved against `APP_BASE_URL`, or `/`. The SDK validated `returnTo` when
 * the login started; it is checked again here because a redirect built in this
 * file should not depend on that. The SDK writes the session cookie onto
 * whatever response this returns.
 */
export function finishCallback(
  error: Error | null,
  context: CallbackContext,
  config: Pick<Auth0Config, 'appBaseUrl'>,
): NextResponse {
  const origin = new URL(config.appBaseUrl).origin;
  if (error !== null) {
    console.error(
      `[auth] callback refused (ref ${failureReference()}): ${error.name}: ${error.message}`,
    );
    return NextResponse.redirect(new URL(SIGN_IN_PATH, origin), 303);
  }
  let target: URL;
  try {
    target = new URL(context.returnTo ?? '/', origin);
  } catch {
    target = new URL('/', origin);
  }
  if (target.origin !== origin) target = new URL('/', origin);
  return NextResponse.redirect(target);
}

/**
 * Push an admitted rolling session's idle deadline forward, on `response`.
 *
 * THE GATE CALLS THIS for every request it lets through with a session --
 * the SDK's middleware is not run on those paths (see the header), and a
 * rolling session nothing extends dies `SESSION_IDLE_SECONDS` after sign-in
 * however busy its owner is. `updateSession` re-encrypts the same session with
 * a new expiry, capped at `SESSION_SECONDS` after sign-in by the SDK's store.
 *
 * A FAILURE IS LOGGED AND SWALLOWED: the request was already admitted, and a
 * session that was not extended simply expires on its old deadline, which is
 * the safe direction.
 */
export async function extendSession(
  client: Auth0Client,
  request: NextRequest,
  response: NextResponse,
  session: SessionData,
): Promise<void> {
  try {
    await client.updateSession(request, response, session);
  } catch (e) {
    console.error(`[auth] session not extended (ref ${failureReference()})`, e);
  }
}

function sameConfig(a: Auth0Config, b: Auth0Config): boolean {
  return (
    a.domain === b.domain &&
    a.clientId === b.clientId &&
    a.clientSecret === b.clientSecret &&
    a.secret === b.secret &&
    a.appBaseUrl === b.appBaseUrl
  );
}
