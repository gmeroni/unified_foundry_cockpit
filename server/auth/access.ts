// THE SECOND CHECK, and the only place a ROLE is decided.
//
// TWO SURFACES CARRY THE CLIENT DATASET, and both check here. `GET /api/state`
// returns 23 client projects with euro contract values and 15 named people in
// one response -- and so does the RSC payload of each of the six pages,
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
// shares ./auth0.ts -- one client, one refusal sentence, one set of terminal
// paths -- and ./passkey.ts -- one `amr` rule -- and nothing else: no allowlist,
// no path matching, no decision about which paths are public. These surfaces are
// never public, so there is no path for a typo in the allowlist to travel down.
//
// SHARING THE PASSKEY RULE IS DELIBERATE, and it is the half that would rot
// first. Two implementations of "was this a passkey" is the shape a hole grows
// in: the gate's would be tightened and this one forgotten, and the endpoint
// that returns the whole dataset would be the loose one.
//
// -------------------------------------------------------------------------
// FOUR WAYS TO BE REFUSED, AND A STRANGER HAS TO BEAT TWO OF THEM
// -------------------------------------------------------------------------
//
// Registration is OPEN and production is a PUBLIC URL, so the threat is not a
// stolen cookie, it is an ordinary sign-up. That person gets past Auth0 by
// design, gets past ./gate.ts by registering a passkey, and then has to get
// past BOTH of these:
//
//   * `role` is `pending` and they hold no page grant. Every page and endpoint
//     reads the grant table (./page-access.ts), and the one ROLE check left
//     here is `admin`: `Requirement` below admits nothing else, so a guard
//     that ranks the legacy `viewer`/`editor` values -- which grant nothing
//     since page grants replaced them -- cannot be written.
//   * `revoked_at IS NULL`, checked here rather than in the ranking, so it
//     cannot be satisfied by any role at all.
//
// Two independent mechanisms because one of them will eventually be edited by
// somebody who has not read this paragraph.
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
// an admin endpoint needs; `pageOutcome` wraps it in the redirect-or-render a
// browser needs. Both are ADMIN-ONLY: a page or endpoint that a non-admin may
// use is guarded by ./page-access.ts (`requireApiPage`, `pageAccessOutcome`),
// which reads the grant table rather than the role column. Both wrappers are PURE functions of an `Access`, so the whole
// refusal matrix is enumerable in a unit test without a request, a database or
// a tenant -- and neither can drift from the other, because neither re-derives
// the decision.

import { cache } from 'react';
import { headers } from 'next/headers';
import { NextRequest } from 'next/server';
import { bootstrapSubFromEnv, ensureAppUser, isRevoked, type AppUser } from '../../db/roles.ts';
import { failureReference } from '../../db/reference.ts';
import type { Queryable } from '../../db/pg.ts';
import {
  auth0ClientFor,
  DENIED_PATH,
  NO_ACCESS_PATH,
  processAuth0Env,
  readAuth0Config,
  SIGN_IN_PATH,
  UNAUTHENTICATED_ERROR,
  type Auth0Env,
} from './auth0.ts';
import { identityKey } from './identity.ts';
import { describePasskeyRefusal, isPasskeyAuthentication, passkeyEvidence } from './passkey.ts';

/**
 * The one role a caller may require here. See the header: everything below
 * `admin` is decided by page grants, in ./page-access.ts.
 *
 * `viewer` and `editor` used to be accepted, and they are still values in the
 * `app_user.role` column -- but since page grants replaced them they mean
 * nothing, and a guard ranking them would admit a legacy row that holds no
 * grant while refusing a `pending` user who holds one.
 */
export type Requirement = 'admin';

/**
 * Why a request may not proceed, or the user it may proceed as.
 *
 * A DISCRIMINATED UNION RATHER THAN `AppUser | null`, because the refusals need
 * different answers and a boolean cannot carry which. The client is told the
 * same sentence for all of them; the SHAPE differs (401 versus 403, `/sign-in`
 * versus `/denied` versus `/no-access`) and that difference is what stops the
 * redirect loops ./auth0.ts's `DENIED_PATH` and `NO_ACCESS_PATH` describe.
 */
export type Access =
  /** No session at all, or one that does not decrypt. 401; a browser goes to `/sign-in`. */
  | { readonly status: 'anonymous' }
  /** A session, but not from a passkey. 403; a browser goes to `/denied`. */
  | { readonly status: 'wrong-method' }
  /** A passkey session whose row an admin revoked. 403; a browser goes to `/no-access`. */
  | { readonly status: 'revoked'; readonly user: AppUser }
  /** A passkey session and its row. What it may do is the grants' (or `admin`'s) business. */
  | { readonly status: 'signed-in'; readonly user: AppUser }
  /** The deployment is misconfigured, or the store could not answer. 503; refused either way. */
  | { readonly status: 'unavailable' };

/** How to open the store. A provider, so opening it can fail inside this module's catch. */
export type StoreProvider = () => Promise<{ db: Queryable }>;

/**
 * THE DECISION: who is this, and are they allowed to be here at all?
 *
 * TAKES A STORE PROVIDER, not a store, for the reason db/api.ts's
 * `handleStateRequest` does: opening the database is one of the things that can
 * fail, and a provider puts that failure inside this function's own catch
 * rather than in the caller's.
 *
 * `where` NAMES THE CALLER IN THE LOG and nowhere else. A misconfigured
 * deployment refuses every request from every surface, and an operator reading
 * the log wants to know which one they are looking at; a client is told the same
 * fixed sentence either way.
 *
 * IT CREATES THE ROW, AS `pending`. `ensureAppUser` is an upsert, so a first
 * sign-in inserts a row that grants nothing and stamps `last_seen_at`. That is
 * the whole of the open-registration design: Auth0 decides who may
 * authenticate, an admin decides who may read, and the gap between the two is a
 * page that says "awaiting approval".
 *
 * THE ROW IS KEYED BY TENANT OUTSIDE PRODUCTION. Preview and Production use
 * different Auth0 tenants against one database, and a `sub` is unique only
 * within its tenant; ./identity.ts turns the session's `sub` into the row key,
 * which is the bare `sub` in production and `<AUTH0_DOMAIN>|<sub>` elsewhere.
 * Everything downstream -- grants, audit stamps, the panel -- sees the key as
 * `user.sub`.
 */
export async function currentAccess(
  request: NextRequest,
  openStore: StoreProvider,
  where: string,
  env?: Auth0Env,
): Promise<Access> {
  const source = env ?? processAuth0Env();
  const auth = readAuth0Config(source);
  if (!auth.ok) {
    console.error(`[auth] ${where} refusing (ref ${failureReference()}): ${auth.problem}`);
    return { status: 'unavailable' };
  }

  let session: Awaited<ReturnType<ReturnType<typeof auth0ClientFor>['getSession']>>;
  try {
    session = await auth0ClientFor(auth.config).getSession(request);
  } catch (e) {
    console.error(`[auth] ${where} session unreadable (ref ${failureReference()})`, e);
    return { status: 'anonymous' };
  }

  if (session === null || session === undefined) return { status: 'anonymous' };

  // The Action's claim if it is there, `amr` otherwise -- read ONCE, so the
  // decision and the log line below cannot describe different values.
  const evidence = passkeyEvidence(session.user);
  if (!isPasskeyAuthentication(evidence)) {
    console.error(
      `[auth] ${where} refusing ${session.user.sub} (ref ${failureReference()}): ` +
        describePasskeyRefusal(evidence),
    );
    return { status: 'wrong-method' };
  }

  try {
    const { db } = await openStore();
    const email = typeof session.user.email === 'string' ? session.user.email : null;
    const key = identityKey(session.user.sub, auth.config.domain, source);
    const user = await ensureAppUser(db, key, email, {
      bootstrapSub: bootstrapSubFromEnv(),
      emailVerified: session.user['email_verified'] === true,
    });
    // REVOKED IS ITS OWN OUTCOME, not a role comparison. A role check can be
    // widened by a future edit -- a grant check loosened in somebody's
    // refactor -- and revocation must
    // not be reachable that way.
    if (isRevoked(user)) return { status: 'revoked', user };
    return { status: 'signed-in', user };
  } catch (e) {
    // A DATABASE FAILURE IS NOT AN AUTHORISATION DECISION. Answering
    // `anonymous` here would send a signed-in user to the login page in a loop
    // whenever the store hiccups; answering `signed-in` with a made-up role
    // would be worse. `unavailable` is its own outcome and every caller refuses
    // it -- the same direction db/store.ts's `EmptyStoreError` takes.
    console.error(`[auth] ${where} could not read the role (ref ${failureReference()})`, e);
    return { status: 'unavailable' };
  }
}

/**
 * The same decision from a bare `Cookie` header, which is all a Server
 * Component has.
 *
 * A SYNTHESISED `NextRequest` RATHER THAN A SECOND CODE PATH. `await headers()`
 * gives a `Headers`; the SDK's `getSession` takes a `NextRequest` or a
 * Pages-router request and nothing else -- a plain `Request` does not satisfy
 * it, which is the type error the draft this replaces shipped with, under a
 * comment asserting that a plain `Request` was accepted. Constructing the thing
 * the signature asks for is three lines, and the alternative -- a second cookie
 * parser beside the SDK's -- is the exact defect Phase 3 spent a review on,
 * where the gate and the endpoint disagreed about percent-decoding and about
 * which of a duplicated cookie name wins.
 *
 * The URL is a placeholder and is never read: `getSession` looks at cookies
 * only. It is a `.invalid` host so that a future SDK version which DID fetch
 * something would fail loudly rather than reach a real name.
 */
export function accessFromCookieHeader(
  cookieHeader: string | null,
  openStore: StoreProvider,
  where: string,
  env?: Auth0Env,
): Promise<Access> {
  const request = new NextRequest('https://cookie-only.invalid/', {
    headers: cookieHeader === null ? {} : { cookie: cookieHeader },
  });
  return currentAccess(request, openStore, where, env);
}

/** Does this access satisfy the required role? False for every refusal, and for `revoked`. */
export function permits(access: Access, required: Requirement): boolean {
  return access.status === 'signed-in' && access.user.role === required;
}

/** The user this access belongs to, or `null`. For logging and for the panel's "you". */
export function accessUser(access: Access): AppUser | null {
  return access.status === 'signed-in' || access.status === 'revoked' ? access.user : null;
}

/**
 * `null` when the request may proceed at `required`; a `Response` when it may
 * not.
 *
 * ADMIN ENDPOINTS ONLY (`Requirement` is `admin`). An endpoint a non-admin
 * may call uses ./page-access.ts's `requireApiPage`, which reads grants.
 *
 * NULL-MEANS-PROCEED rather than a boolean, so a call site reads
 * `requireAccess(...) ?? handle(...)` -- one expression in which forgetting the
 * guard is a type error rather than a missing `if`.
 *
 * THE REFUSALS HAVE THREE STATUSES AND ONE BODY:
 *
 *   * 401 for no session -- "authenticate and try again", which is true.
 *   * 403 for a session that is not good enough, whether that is the wrong
 *     authentication method, a revoked account, or too weak a role. A 401 here
 *     would tell a viewer to sign in again, which cannot help and which for a
 *     browser is a loop.
 *   * 503 when the deployment cannot answer, with `Retry-After`. Not 500: this
 *     is the same "come back" db/api.ts answers for a contended lock, and the
 *     same `RETRY_AFTER_SECONDS` would be a reasonable value if this file
 *     imported it -- it does not, because that constant is about lock queues.
 *
 * ONE SENTENCE FOR ALL OF THEM. A viewer refused a write must not be able to
 * tell from the body whether they were refused for the method, the role, the
 * revocation or the configuration -- the same rule the gate follows, and the
 * reason UNAUTHENTICATED_ERROR lives in ./auth0.ts where both can reach it.
 */
export function requireAccess(access: Access, required: Requirement): Response | null {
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
    // A signed-in user who does not meet the role, a revoked one, and a session
    // that used the wrong method are the same answer to the caller:
    // authenticated, still no.
    case 'wrong-method':
    case 'revoked':
    case 'signed-in':
      return 403;
  }
}

/**
 * What a PAGE does about an access, as data rather than as an effect.
 *
 * PURE, AND RETURNED RATHER THAN PERFORMED, because `redirect()` throws a
 * control-flow exception that a test cannot read a destination off. Every
 * branch of the page-side refusal matrix is enumerable in
 * ./access.test.ts without rendering anything, and the Server Components below
 * are each one line that acts on the answer.
 */
export type PageOutcome =
  | { readonly kind: 'allow'; readonly user: AppUser }
  /** Send the browser somewhere terminal: `/sign-in`, `/denied`, or `/no-access`. */
  | { readonly kind: 'redirect'; readonly to: string }
  /** Render a refusal in place. An approved non-admin who asked for the admin panel. */
  | { readonly kind: 'forbidden' }
  /** Render the store-unavailable shape. Not a refusal; the deployment is broken. */
  | { readonly kind: 'unavailable' };

/**
 * The page-side decision.
 *
 * WHY `pending` REDIRECTS AND A VIEWER-AT-`/admin` DOES NOT. They are different
 * sentences. A pending user needs "somebody has to approve you, here is your
 * identifier" -- a destination, once, for their whole session. A user who
 * followed a link to the admin panel needs "not you", in place; redirecting
 * them to an approval page would be a lie, because they have already been
 * approved.
 *
 * `anonymous` IS HANDLED HERE TOO even though ./gate.ts refuses it first. That
 * is the entire point of a second check: it must be correct on its own, on the
 * day the allowlist is wrong. It goes to the same place the gate sends an
 * anonymous browser, the public sign-in page, so the two checks agree on the
 * destination as well as on the refusal. The path carries no `returnTo` here
 * (the gate adds one; this function does not know the request), and the page
 * treats an absent one as `/`.
 */
export function pageOutcome(access: Access, required: Requirement): PageOutcome {
  switch (access.status) {
    case 'unavailable':
      return { kind: 'unavailable' };
    case 'anonymous':
      return { kind: 'redirect', to: SIGN_IN_PATH };
    case 'wrong-method':
      return { kind: 'redirect', to: DENIED_PATH };
    case 'revoked':
      return { kind: 'redirect', to: NO_ACCESS_PATH };
    case 'signed-in':
      if (access.user.role === required) return { kind: 'allow', user: access.user };
      // Not yet approved for anything -> the approval page. Approved, but not
      // for this -> refused where they stand.
      return access.user.role === 'pending'
        ? { kind: 'redirect', to: NO_ACCESS_PATH }
        : { kind: 'forbidden' };
  }
}

/**
 * The access for THIS request, read once however many times it is asked for.
 *
 * `cache()` FROM REACT, NOT A MODULE VARIABLE, and the difference is the whole
 * reason this function exists. Seven places check the role on one page load --
 * app/(cockpit)/layout.tsx and each of the six pages -- and each check is a
 * `SELECT` plus an `UPDATE`. `cache()` dedupes them within a single render pass
 * and shares nothing between requests, which a module-scope memo on a server
 * that serves two users at once would.
 *
 * IT IS NOT A ROLE CACHE. The scope is one render of one request; the next
 * request re-reads, which is what makes revocation bite on the next REQUEST.
 * server/state.ts's `readBootSnapshot` is the same pattern for the same reason.
 *
 * NOT USED BY ROUTE HANDLERS. `cache()` is scoped to the React render, and a
 * Route Handler is not one; app/api/state/route.ts calls `currentAccess`
 * directly with the `Request` it was handed.
 */
export function makeCachedPageAccess(
  openStore: StoreProvider,
  where: string,
): () => Promise<Access> {
  return cache(async (): Promise<Access> => {
    const cookieHeader = (await headers()).get('cookie');
    return accessFromCookieHeader(cookieHeader, openStore, where);
  });
}
