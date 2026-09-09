// `POST /api/login`: the only way a cookie is ever minted.
//
// ONE PASSWORD AND NO USERNAME, so there is nothing to enumerate and nothing to
// say. Every failure -- no form field, an empty password, the wrong password, an
// `AUTH_PASSWORD_HASH` that is not set, an `AUTH_SECRET` that is too short, a
// scrypt call that ran out of memory -- produces the SAME response, byte for
// byte, and meets the same one-second FLOOR before sending it. That is a
// requirement of this phase and `login.test.ts` compares the responses field by
// field rather than trusting this paragraph.
//
// A FLOOR AND NOT AN EQUALITY, which is the precise version of that claim.
// `holdUntilFloor` guarantees "not faster than LOGIN_MIN_RESPONSE_MS"; it
// cannot guarantee "exactly", and it stops hiding anything at all if the work
// ever exceeds the floor. See LOGIN_MIN_RESPONSE_MS for the measurement that
// underwrites it and what would invalidate it. `login.test.ts` only asserts
// `>= floor`, which is what is true.
//
// WHY IT MATTERS THAT "NOT CONFIGURED" LOOKS LIKE "WRONG PASSWORD": a
// deployment that answers differently when no hash is set tells an outsider
// which deployments are worth attacking, and it tells them at the moment they
// are most worth attacking. The operator's half of that trade is a loud line in
// the server log against a reference, exactly as db/reference.ts describes for
// driver errors.
//
// RATE LIMITING: A DELIBERATE CONSTANT DELAY, AND SAYING WHAT IT IS NOT.
//
// This runs on serverless with N instances, so an in-process counter counts one
// Nth of the attempts. That is not a rate limiter, and calling it one would be
// worse than having none, because it would be believed. It is not here.
//
// The alternative on the table was a Neon-backed counter, and it is REJECTED for
// a reason specific to this repo rather than on general principle:
//
//   1. It would make signing in depend on the store opening -- and an empty
//      configured database deliberately REFUSES to open (`EmptyStoreError`,
//      db/store.ts). The Phase 4 runbook order is migrate -> push:live ->
//      deploy precisely because a deployment can exist before its data does, and
//      in that window a store-backed login gate would lock everyone out of the
//      page whose entire job is to say "run npm run push:live".
//   2. It would put an UNAUTHENTICATED WRITE PATH into the database holding the
//      client data. This gate exists to keep unauthenticated traffic away from
//      that database; a limiter that needs to write to it on every unauthenticated
//      attempt inverts the property it is protecting.
//   3. It would have to choose between failing open (no limit whenever Neon is
//      cold, suspended or unreachable) and failing closed (a Neon blip is a
//      lockout). Both are worse than what is here.
//
// So what is here is `LOGIN_MIN_RESPONSE_MS` below plus scrypt's own cost, and
// the actual defence against a distributed guess is the ENTROPY OF THE PASSWORD
// -- which is why `MIN_PASSWORD_LENGTH` in ./password.ts is enforced at the one
// moment the plaintext exists. The cross-instance limiter that closes the
// remaining gap is a Vercel Firewall rate-limit rule on this path: a project
// setting, not code, and therefore a Phase 4 step. README.md records it as one.
//
// CSRF. A cross-site POST here can only log a victim IN, which is a real if mild
// attack (it fixes a session the attacker chose the password for). It is refused
// by an origin check: `Sec-Fetch-Site` must be `same-origin` when the client
// sends it, and `Origin` must match the request's own host when it does not. A
// client that sends neither is not a browser and cannot be driven cross-site, so
// it is allowed -- that is what keeps `curl` and the tests usable without a
// carve-out in the security-relevant code.

import { failureReference } from '../../db/reference.ts';
import { verifyPassword } from './password.ts';
import {
  mintSession,
  readAuthConfig,
  sessionCookie,
  type AuthConfig,
  type AuthEnv,
} from './session.ts';

/**
 * The floor on how long this endpoint takes to answer, success or failure.
 *
 * IT IS A TIMING-ORACLE ELIMINATOR FIRST AND A SPEED BUMP SECOND, and the order
 * matters because only the first claim is airtight. Without it the branches take
 * visibly different times: "no `password` field" returns in microseconds, "no
 * `AUTH_PASSWORD_HASH`" returns without running scrypt at all, and "wrong
 * password" costs a full ~150 ms derivation. An attacker who can measure that
 * learns which deployments have a password configured and can strip the cheap
 * rejections out of a guessing loop. One second swallows all of it: every branch
 * sleeps to the same floor, so the response time carries no information.
 *
 * WHAT IT DOES NOT DO: cap throughput. A Vercel function instance serves
 * requests concurrently, so ten attempts still take one second in total, not
 * ten. The per-attempt PRICE is scrypt -- ~32 MB and ~150 ms of one core -- which
 * is a real ceiling on a memory-bounded instance, and it is the only one in this
 * code. See the header for what closes the rest and where.
 *
 * ONE SECOND rather than something cleverer: it is unnoticeable on a login that
 * happens once every eight hours, and it is above scrypt's cost at the
 * parameters this repo mints -- ~150 ms, MEASURED ON A 2024 LAPTOP CORE
 * (./password.ts), which is not the machine this runs on.
 *
 * SO THE GUARANTEE HAS A CONDITION, and it is worth writing down rather than
 * discovering: the floor hides the branches only while the slowest branch stays
 * UNDER it. If scrypt ever exceeds 1000 ms -- a cold, CPU-throttled function, or
 * a raised `N` -- then "no password field" (~1000 ms) and "wrong password"
 * (~1000 ms + the overshoot) become distinguishable again, and the number here
 * has to go up. Phase 4 should measure it once on the deployment and record what
 * it found; until then this is a floor chosen against a laptop.
 */
export const LOGIN_MIN_RESPONSE_MS = 1000;

/** A login form is ~100 bytes. 8 KB is room for a very long passphrase and nothing else. */
const MAX_LOGIN_BODY = 8 * 1024;

/** The form field the login page posts. */
const PASSWORD_FIELD = 'password';
/** The form field carrying where to go afterwards. */
const NEXT_FIELD = 'next';

/** Where a successful login lands when the form carried no usable destination. */
export const DEFAULT_DESTINATION = '/';

/** Where a failed login lands. `retry=1` is the whole of what the page is told. */
export const RETRY_PATH = '/login?retry=1';

/** One backslash, by code point. Unmistakable in review; an escaped literal is not. */
const BACKSLASH = String.fromCharCode(92);

/**
 * A same-origin PATH, or the default.
 *
 * THIS IS THE OPEN-REDIRECT CHECK, and every clause is a bypass someone has
 * shipped:
 *   * must start with a single `/` -- `https://evil.example` and `//evil.example`
 *     (protocol-relative, which a browser reads as an absolute URL) are both out.
 *   * must not contain a backslash -- `/\evil.example` is normalised to
 *     `//evil.example` by some browsers.
 *   * must contain no whitespace -- a tab or a newline in a `Location` header is
 *     a header-splitting attempt, and browsers disagree about how they strip it.
 *   * must round-trip through `new URL` against a dummy origin with that origin
 *     intact, which is the check that catches whatever the three above missed --
 *     any other control character included, because `URL` percent-encodes those
 *     into the path where they can do nothing.
 *
 * Anything else silently becomes `/`. Silently, because a login form is not the
 * place to explain URL parsing, and because a hostile `next` came from the
 * attacker, not the user.
 */
export function safeDestination(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_DESTINATION;
  if (!value.startsWith('/') || value.startsWith('//')) return DEFAULT_DESTINATION;
  if (value.includes(BACKSLASH) || /\s/.test(value)) return DEFAULT_DESTINATION;
  let parsed: URL;
  try {
    parsed = new URL(value, 'https://ufrm.invalid');
  } catch {
    return DEFAULT_DESTINATION;
  }
  if (parsed.origin !== 'https://ufrm.invalid') return DEFAULT_DESTINATION;
  return `${parsed.pathname}${parsed.search}`;
}

/**
 * Is this POST from this origin?
 *
 * See the header for why a request with neither header is allowed. `Origin` is
 * compared against `Host` rather than against a configured URL, because the
 * deployment's own hostname changes with every preview and a configured one would
 * be the thing that is wrong.
 */
export function isSameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite !== null) return fetchSite === 'same-origin';

  const origin = request.headers.get('origin');
  if (origin === null) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

/** Sleep until `startedAt + LOGIN_MIN_RESPONSE_MS`. A no-op if the work already took longer. */
function holdUntilFloor(startedAt: number): Promise<void> {
  const remaining = LOGIN_MIN_RESPONSE_MS - (Date.now() - startedAt);
  if (remaining <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, remaining));
}

/**
 * The refusal: one status, one destination, no `Set-Cookie`, nothing else.
 *
 * 303 rather than 302, because the client just POSTed and must GET the login
 * page rather than re-post to it.
 *
 * `Cache-Control: no-store` so that neither the refusal nor -- more to the point
 * -- the success beside it is ever replayed from a cache.
 */
function refused(): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: RETRY_PATH, 'Cache-Control': 'no-store' },
  });
}

function accepted(config: AuthConfig, destination: string): Response {
  return new Response(null, {
    status: 303,
    headers: {
      Location: destination,
      'Cache-Control': 'no-store',
      'Set-Cookie': sessionCookie(mintSession(config)),
    },
  });
}

/**
 * `POST /api/login`.
 *
 * EVERY PATH GOES THROUGH `holdUntilFloor` BEFORE IT ANSWERS, including the
 * successful one, which is the part that is easy to leave out: a success that
 * returns faster than a failure is the same oracle read from the other side.
 * There is exactly one `return` after the floor, per outcome, and no early
 * `return` above it -- structured that way so that adding a branch and
 * forgetting the delay is visible in the diff rather than in a timing graph.
 *
 * THE ONE ANSWER THAT IS NOT THE REFUSAL is the cross-origin 403. It is not a
 * password outcome at all -- no password was compared and no guess was made, so
 * folding it into the refusal would tell a cross-site attacker that their POST
 * was at least evaluated. It also does not wait, because there is nothing to
 * hide behind the wait.
 */
export async function handleLogin(request: Request, env?: AuthEnv): Promise<Response> {
  if (!isSameOrigin(request)) {
    return new Response(null, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }

  const startedAt = Date.now();
  const outcome = await attempt(request, env);
  await holdUntilFloor(startedAt);
  return outcome === null ? refused() : accepted(outcome.config, outcome.destination);
}

/**
 * The attempt itself: `null` for every failure, the config and destination for
 * the one success.
 *
 * SPLIT OUT SO THE FLOOR CANNOT BE FORGOTTEN. This function is allowed as many
 * early returns as it needs -- there are five -- because none of them answers
 * the request; `handleLogin` above owns the single exit. That is the only reason
 * the split exists.
 */
async function attempt(
  request: Request,
  env?: AuthEnv,
): Promise<{ config: AuthConfig; destination: string } | null> {
  const auth = readAuthConfig(env);
  if (!auth.ok) {
    // The operator's half. The client's half is `refused()`, which is what a
    // wrong password gets too -- see the header.
    console.error(`[auth] login cannot succeed (ref ${failureReference()}): ${auth.problem}`);
    return null;
  }

  // A login form is about a hundred bytes. `Content-Length` is the only cheap
  // way to refuse an oversized body before buffering it -- the same guard, for
  // the same reason and with the same limitation, as `readBody` in db/api.ts: a
  // chunked request declares nothing, and then the platform's own body limit is
  // what stops it.
  const declared = Number(request.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(declared) && declared > MAX_LOGIN_BODY) return null;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    // Not a form body. No reference logged: this is a client sending the wrong
    // content type, which is its problem and not an operator's.
    return null;
  }

  const submitted = form.get(PASSWORD_FIELD);
  if (typeof submitted !== 'string' || submitted.length === 0) return null;

  const verdict = await verifyPassword(submitted, auth.config.hash);
  if (verdict === 'error') {
    // THE OTHER OPERATOR SIGNAL, and the one this file's header promised before
    // it existed. scrypt not running -- a `maxmem` refusal after someone raised
    // `N`, a memory-constrained function -- makes a CORRECT password fail
    // forever, and the client is told exactly what a wrong password is told. So
    // the only place that difference can appear is here.
    console.error(`[auth] scrypt could not run (ref ${failureReference()})`);
    return null;
  }
  if (verdict === 'no') return null;

  return { config: auth.config, destination: safeDestination(form.get(NEXT_FIELD)) };
}
