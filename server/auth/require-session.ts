// The SECOND check, for everything that hands over the whole dataset.
//
// TWO SURFACES CARRY THOSE BYTES, and for one draft only one of them was
// checked twice. `GET /api/state` returns 23 client projects with euro contract
// values and 15 named people in one response -- and so does the RSC payload of
// each of the five pages, because app/(cockpit)/layout.tsx renders
// `readBootSnapshot()` into it (~124 KB, per server/state.ts's own note). The
// endpoint got a second check and the pages did not, which made the argument
// below true of half the bytes it was written about.
//
// ./gate.ts already refuses both without a session -- and that is one file's
// worth of routing configuration away from being wrong. Next's own proxy
// documentation says it in as many words: "A matcher change or a refactor that
// moves a Server Function to a different route can silently remove Proxy
// coverage. Always verify authentication and authorization inside each Server
// Function rather than relying on Proxy alone."
//
// So the check runs inside the route handler and inside the cockpit layout, on
// the request each was actually given, and neither depends on the proxy having
// run. Both checks pass or the request does not: there is no ordering between
// them and no state shared.
//
// ONE PREDICATE, TWO SHAPES. `hasValidSession` is the decision; `requireSession`
// wraps it in the 401 an API client needs, and the layout wraps it in the
// `redirect()` a browser needs. Splitting the shapes and sharing the decision is
// what stops the two surfaces drifting -- which is the same argument, one layer
// up, that ./session.ts makes about there being one cookie reader.
//
// IT DOES NOT IMPORT ./gate.ts, AND THE IMPORT LIST BELOW IS THE PROOF. It
// shares ./session.ts -- one COOKIE READER, one verifier and one refusal
// sentence -- and nothing else: no allowlist, no path matching, no
// `next/server`. This endpoint is never public, so there is no path for a typo
// in the allowlist to travel down.
//
// SHARING ALL THREE IS DELIBERATE, and the cookie reader is the one that had to
// be dragged back. For a draft, the gate read the cookie through
// `NextRequest.cookies` and this module hand-parsed the header: two parsers that
// disagreed about percent-decoding and about which of a duplicated name wins.
// Both still failed closed -- both checks must pass and neither can forge a
// signature -- but "two implementations of what the cookie IS" is the shape a
// hole grows in, and this repo has already spent a review on a check that held
// in three of the four places it was needed. UNAUTHENTICATED_ERROR came down for
// the same reason: two different 401 bodies would tell a client which of the two
// checks it tripped, and a shared constant living in gate.ts would have made the
// sentence above false.
//
// AND IT IS NOT IN db/api.ts. That file is framework-agnostic by design -- it
// takes a `Request`, returns a `Response`, runs under bare `node db/api.ts`, and
// knows nothing about cookies, environment variables or this deployment. Auth is
// not a property of the store's wire contract; it is a property of the surface
// the contract is mounted on. app/api/state/route.ts composes the two.

import { failureReference } from '../../db/reference.ts';
import {
  readAuthConfig,
  readCookie,
  SESSION_COOKIE,
  UNAUTHENTICATED_ERROR,
  verifySession,
  type AuthEnv,
} from './session.ts';

/**
 * THE DECISION: does this `Cookie` header carry a session this deployment
 * signed, still in date?
 *
 * A COOKIE HEADER RATHER THAN A REQUEST, because the two callers have different
 * things to hand: a route handler has the `Request`, and a Server Component has
 * only `await headers()`. Taking the narrowest input either can produce is what
 * lets them share the decision instead of each re-deriving it.
 *
 * `where` NAMES THE CALLER IN THE LOG and nowhere else. A misconfigured
 * deployment refuses every request from both surfaces, and an operator reading
 * the log wants to know which one they are looking at; a client is told the same
 * fixed sentence either way.
 *
 * FALSE FOR EVERY ANOMALY. No config, no cookie, an expired cookie, a forged
 * one: one boolean, and the callers below cannot tell them apart either.
 */
export function hasValidSession(
  cookieHeader: string | null,
  where: string,
  env?: AuthEnv,
): boolean {
  const auth = readAuthConfig(env);
  if (!auth.ok) {
    console.error(`[auth] ${where} refusing (ref ${failureReference()}): ${auth.problem}`);
    return false;
  }
  // `readCookie` is the SAME reader ./gate.ts uses, which is the point: see the
  // note on it in ./session.ts.
  return verifySession(auth.config, readCookie(cookieHeader, SESSION_COOKIE));
}

/**
 * `null` when the request carries a valid session; a 401 `Response` when it does
 * not. The shape `/api/state` needs.
 *
 * NULL-MEANS-PROCEED rather than a boolean, so the call site reads
 * `requireSession(request) ?? handleStateRequest(...)` -- one expression in
 * which forgetting the guard is a type error rather than a missing `if`.
 *
 * The 401 carries the same fixed sentence the gate's does and nothing else: not
 * whether a cookie arrived, not whether it was expired rather than forged, not
 * whether this deployment has a password configured. A misconfiguration goes to
 * the server log against a reference -- the same two halves db/reference.ts
 * exists for -- and the client is told only that it is not signed in.
 */
export function requireSession(request: Request, env?: AuthEnv): Response | null {
  return hasValidSession(request.headers.get('cookie'), ROUTE_LABEL, env)
    ? null
    : unauthenticated();
}

/** What the log line calls this surface. A constant so the grep is stable. */
const ROUTE_LABEL = '/api/state';

function unauthenticated(): Response {
  return new Response(JSON.stringify({ error: UNAUTHENTICATED_ERROR }), {
    status: 401,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}
