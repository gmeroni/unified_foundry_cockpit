// THE SECOND CHECK, and the only place a ROLE is decided.
//
// TWO SURFACES CARRY THE CLIENT DATASET, and both check here. `GET /api/state`
// returns 23 client projects with euro contract values and 15 named people in
// one response -- and so does the RSC payload of each of the five pages,
// because app/(cockpit)/layout.tsx renders `readBootSnapshot()` into it (~124
// KB). Phase 3's review caught the endpoint being re-checked while the pages
// were not, which made the argument below true of half the bytes it was written
// about. Both, or neither.
//
// ./gate.ts already refuses an unauthenticated request to either -- and that is
// one file's worth of routing configuration away from being wrong. Next's own
// proxy documentation says it in as many words: "A matcher change or a refactor
// that moves a Server Function to a different route can silently remove Proxy
// coverage. Always verify authentication and authorization inside each Server
// Function rather than relying on Proxy alone."
//
// IT DOES NOT IMPORT ./gate.ts, AND THE IMPORT LIST BELOW IS THE PROOF. It
// shares ./auth0.ts -- one client, one refusal sentence -- and ./passkey.ts --
// one `amr` rule -- and nothing else: no allowlist, no path matching, no
// `next/server`. These surfaces are never public, so there is no path for a
// typo in the allowlist to travel down.
//
// SHARING THE PASSKEY RULE IS DELIBERATE, and it is the half that would rot
// first. Two implementations of "was this a passkey" is the shape a hole grows
// in: the gate's would be tightened and this one forgotten, and the endpoint
// that returns the whole dataset would be the loose one.
//
// -------------------------------------------------------------------------
// WHY THE ROLE IS NOT CHECKED IN THE GATE
// -------------------------------------------------------------------------
//
// It would be one more `if` up there and it would be wrong. A role is a
// DATABASE READ, and the proxy runs on every request -- including, because
// there is no matcher, every static asset. Putting a query in that path would
// make the gate depend on the store being reachable, which is exactly the
// coupling app/(cockpit)/layout.tsx exists to avoid: an empty or unreachable
// database must not take the sign-in flow down with it.
//
// So the split is: the gate answers "is this a passkey-authenticated human",
// with no I/O beyond decrypting a cookie, and these functions answer "and may
// they do this", where the data already is.
//
// -------------------------------------------------------------------------
// ONE DECISION, THREE SHAPES
// -------------------------------------------------------------------------
//
// `currentAccess` is the decision. `requireAccess` wraps it in the JSON refusal
// an API client needs, and a Server Component wraps it in the `redirect()` a
// browser needs. Splitting the shapes and sharing the decision is what stops
// the two surfaces drifting.

import { atLeast, ensureAppUser, type AppUser, type Role } from '../../db/roles.ts';
import { failureReference } from '../../db/reference.ts';
import type { Queryable } from '../../db/pg.ts';
import {
  auth0ClientFor,
  readAuth0Config,
  UNAUTHENTICATED_ERROR,
  type Auth0Env,
} from './auth0.ts';
import { describePasskeyRefusal, isPasskeyAuthentication } from './passkey.ts';

/**
 * Why a request may not proceed, or the user it may proceed as.
 *
 * A DISCRIMINATED UNION RATHER THAN `AppUser | null`, because the three
 * refusals need three different answers and a boolean cannot carry which. The
 * client is told the same sentence for all of them; the SHAPE differs (401
 * versus 403, login versus `/denied`) and that difference is what stops the
 * `/denied` loop the gate's header describes.
 */
export type Access =
  /** No session at all, or one that does not decrypt. 401; a browser goes to the login route. */
  | { readonly status: 'anonymous' }
  /** A session, but not from a passkey. 403; a browser goes to `/denied`. */
  | { readonly status: 'wrong-method' }
  /** A session, from a passkey, and a role. */
  | { readonly status: 'signed-in'; readonly user: AppUser }
  /** The deployment is misconfigured, or the store could not answer. 503-ish; refused either way. */
  | { readonly status: 'unavailable' };

/** The request shape both callers can produce: a `Request`, or just its cookies. */
export interface AccessRequest {
  readonly headers: { get(name: string): string | null };
}

/**
 * THE DECISION: who is this, and are they allowed to be here at all?
 *
 * TAKES A STORE PROVIDER, not a store, for the reason db/api.ts's
 * `handleStateRequest` does: opening the database is one of the things that can
 * fail, and a provider puts that failure inside this function's own catch
 * rather than in the caller's.
 *
 * `where` NAMES THE CALLER IN THE LOG and nowhere else. A misconfigured
 * deployment refuses every request from both surfaces, and an operator reading
 * the log wants to know which one they are looking at; a client is told the same
 * fixed sentence either way.
 *
 * IT CREATES THE ROW. `ensureAppUser` is an upsert, so the first request a new
 * identity makes inserts a `viewer`. That is the whole of the "no invite flow to
 * build" decision: Auth0 decides who can authenticate, and this decides what
 * they can do once they have. READ db/roles.ts's `DEFAULT_ROLE` comment before
 * relying on that -- it is only safe while the tenant admits nobody by accident.
 */
export async function currentAccess(
  request: AccessRequest,
  openStore: () => Promise<{ db: Queryable }>,
  where: string,
  env?: Auth0Env,
): Promise<Access> {
  const auth = readAuth0Config(env);
  if (!auth.ok) {
    console.error(`[auth] ${where} refusing (ref ${failureReference()}): ${auth.problem}`);
    return { status: 'unavailable' };
  }

  let session: Awaited<ReturnType<ReturnType<typeof auth0ClientFor>['getSession']>>;
  try {
    // A PLAIN `Request`, WHICH IS WHAT BOTH CALLERS HAVE. The SDK accepts a
    // `NextRequest`, a Pages-router request, or nothing at all (in which case
    // it reads `next/headers`). A Server Component has only `await headers()`,
    // so it passes a synthesised `Request` carrying the cookie header -- see
    // `accessFromCookieHeader` below, which is the one place that shim lives.
    session = await auth0ClientFor(auth.config).getSession(request as Request);
  } catch (e) {
    console.error(`[auth] ${where} session unreadable (ref ${failureReference()})`, e);
    return { status: 'anonymous' };
  }

  if (session === null || session === undefined) return { status: 'anonymous' };

  if (!isPasskeyAuthentication(session.user['amr'])) {
    console.error(
      `[auth] ${where} refusing ${session.user.sub} (ref ${failureReference()}): ` +
        describePasskeyRefusal(session.user['amr']),
    );
    return { status: 'wrong-method' };
  }

  try {
    const { db } = await openStore();
    const email = typeof session.user.email === 'string' ? session.user.email : null;
    return { status: 'signed-in', user: await ensureAppUser(db, session.user.sub, email) };
  } catch (e) {
    // A DATABASE FAILURE IS NOT AN AUTHORISATION DECISION. Answering
    // `anonymous` here would send a signed-in user to the login page in a loop
    // whenever the store hiccups; answering `signed-in` with a made-up role
    // would be worse. `unavailable` is its own outcome and both callers refuse
    // it -- the same direction db/store.ts's `EmptyStoreError` takes.
    console.error(`[auth] ${where} could not read the role (ref ${failureReference()})`, e);
    return { status: 'unavailable' };
  }
}

/**
 * The same decision from a bare `Cookie` header, which is all a Server
 * Component has.
 *
 * A SYNTHESISED `Request` RATHER THAN A SECOND CODE PATH. `await headers()`
 * gives a `Headers`, and the SDK wants something with `.cookies` or `.headers`;
 * wrapping it is three lines, and the alternative -- a second cookie parser
 * beside the SDK's -- is the exact defect Phase 3 spent a review on, where the
 * gate and the endpoint disagreed about percent-decoding and about which of a
 * duplicated cookie name wins.
 *
 * The URL is a placeholder and is never used: `getSession` reads cookies only.
 */
export function accessFromCookieHeader(
  cookieHeader: string | null,
  openStore: () => Promise<{ db: Queryable }>,
  where: string,
  env?: Auth0Env,
): Promise<Access> {
  const request = new Request('https://cookie-only.invalid/', {
    headers: cookieHeader === null ? {} : { cookie: cookieHeader },
  });
  return currentAccess(request, openStore, where, env);
}

/** Does this access satisfy the required role? False for every refusal. */
export function permits(access: Access, required: Role): boolean {
  return access.status === 'signed-in' && atLeast(access.user.role, required);
}

/**
 * `null` when the request may proceed at `required`; a `Response` when it may
 * not.
 *
 * NULL-MEANS-PROCEED rather than a boolean, so a call site reads
 * `requireAccess(...) ?? handle(...)` -- one expression in which forgetting the
 * guard is a type error rather than a missing `if`.
 *
 * THE THREE REFUSALS HAVE THREE STATUSES AND ONE BODY:
 *
 *   * 401 for no session -- "authenticate and try again", which is true.
 *   * 403 for a session that is not good enough, whether that is the wrong
 *     authentication method or the wrong role. A 401 here would tell a viewer
 *     to sign in again, which cannot help and which for a browser is a loop.
 *   * 503 when the deployment cannot answer, with `Retry-After`. Not 500: this
 *     is the same "come back" db/api.ts answers for a contended lock, and the
 *     same `RETRY_AFTER_SECONDS` would be a reasonable value if this file
 *     imported it -- it does not, because that constant is about lock queues.
 *
 * ONE SENTENCE FOR ALL THREE. A viewer refused a write must not be able to tell
 * from the body whether they were refused for the method, the role or the
 * configuration -- the same rule the gate follows, and the reason
 * UNAUTHENTICATED_ERROR lives in ./auth0.ts where both can reach it.
 */
export function requireAccess(access: Access, required: Role): Response | null {
  if (permits(access, required)) return null;
  const status = accessStatusCode(access);
  return new Response(JSON.stringify({ error: UNAUTHENTICATED_ERROR }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...(status === 503 ? { 'Retry-After': '2' } : {}),
    },
  });
}

/** The status a refusal gets. Exported so a test can enumerate it without building a Response. */
export function accessStatusCode(access: Access): 401 | 403 | 503 {
  switch (access.status) {
    case 'anonymous':
      return 401;
    case 'unavailable':
      return 503;
    // A signed-in user who does not meet the role, and a session that used the
    // wrong method, are the same answer to the caller: authenticated, still no.
    case 'wrong-method':
    case 'signed-in':
      return 403;
  }
}
