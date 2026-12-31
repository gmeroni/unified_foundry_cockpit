// THE GATE. Every request to this deployment comes through here first.
//
// `proxy.ts` at the repo root is a few lines over this function; the decision,
// the allowlist, the headers and the nonce all live here because this is the
// file a test can call. A gate that only exists inside a framework file
// convention is a gate nobody has watched refuse anything.
//
// WHY `proxy.ts` AND NOT `middleware.ts`. Next 16 deprecated the `middleware`
// file convention and renamed it to `proxy` -- see
// node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/
// middleware.md, which is now four lines pointing at proxy.md. `middleware.ts`
// still runs at 16.3.4, and a security control whose file convention is
// deprecated is the wrong thing to leave behind: the failure mode of a
// convention Next eventually stops reading is a deployment with NO GATE and no
// error. The two are otherwise identical.
//
// NO `matcher`, AND THAT IS THE DESIGN. Next's `config.matcher` subtracts paths
// from the proxy, so every matcher is a list of things that are NOT gated -- and
// a regexp typo in `'/((?!api|_next/static).*)'` silently exempts a prefix with
// nothing about the running app looking different. So there is no matcher: the
// proxy runs on everything, and the allowlist is `isPublicPath` below -- a pure
// function, in a file the test suite imports, with a case per entry AND a case
// per near-miss. The cost is one proxy invocation per static asset.
//
// FAIL CLOSED. Four things have to go right for a request to pass: the Auth0
// configuration is complete and well-formed, the session cookie decrypts, the
// session exists, and the login it records was a PASSKEY. Every other outcome
// refuses. In particular a deployment with no `AUTH0_SECRET` is a deployment
// where nothing is reachable AND nobody can sign in -- not one where the gate is
// off. That direction is not the SDK's default: `new Auth0Client({})` with no
// configuration logs a warning and carries on, so ./auth0.ts's `readAuth0Config`
// is what makes the refusal happen.
//
// -------------------------------------------------------------------------
// WHAT CHANGED IN PHASE 6, AND WHAT DELIBERATELY DID NOT
// -------------------------------------------------------------------------
//
// The shared password is gone. There is no `/login` page, no `/api/login`, no
// `AUTH_PASSWORD_HASH`, no HMAC cookie this repo signs. Auth0 owns identity;
// this file decides whether the identity it produced may see client data, and
// db/roles.ts decides what that identity may then do.
//
// The STRUCTURE is unchanged on purpose, because two reviews hardened it: no
// matcher, a pure `isPublicPath`, one exported decision, fail-closed on
// misconfiguration, a 401 for an API client and a redirect for a browser.
//
// THE ALLOWLIST GREW BY EXACTLY SIX ENTRIES, and each one is a decision:
//
//   * `/auth/login`, `/auth/callback`, `/auth/logout` -- the login round trip
//     cannot complete without them. They are EXACT MATCHES taken from
//     `AUTH_ROUTES` in ./auth0.ts, not the prefix `/auth/` that would have been
//     one line shorter. The prefix would have been wrong twice over: the SDK's
//     route table has twenty-one entries under `/auth/`, including an
//     access-token endpoint and an embedded-passkey surface this app never
//     asked for, and a prefix exempts every future one automatically.
//   * `/denied` -- the terminal page for a session this app refuses. Without it
//     the gate LOOPS: refuse a signed-in-but-not-by-passkey browser back to
//     `/auth/login` and the SDK redirects to Auth0, which still has its own
//     session, which returns a fresh code, which mints the same refused
//     session, forever. Public because the browser reaching it holds a session
//     this app will not accept, so a page needing one could not be shown.
//   * `/sign-in` -- the app's own front door, where `refuse` sends a signed-out
//     browser instead of straight to Auth0. Public because its visitor has no
//     session, and read BEFORE the Auth0 configuration like `/denied`: a
//     misconfigured deployment refuses every sign-in, and the page that says
//     "sign in" must still render rather than redirect to itself.
//   * `/robots.txt` -- unchanged from the password gate.
//
// AND `/auth/login` IS NOT SIMPLY HANDED OVER. Read `handleLogin` in
// node_modules/@auth0/nextjs-auth0/dist/server/auth-client.js: it takes every
// query parameter except `returnTo` and FORWARDS THEM to Auth0's `/authorize`.
// So `/auth/login?screen_hint=login` asks for a screen and
// `/auth/login?connection=Username-Password-Authentication` asks for a password
// connection -- from anyone on the internet, since the route has to be public.
// `hasOnlyAllowedAuthParams` below refuses both. The allowed set is `returnTo`
// and the single pair `screen_hint=signup`, which /sign-in's "Create your
// account" door sends; its comment argues why that one value is safe.
//
// WRITES TO /api/ ARE ALSO REFUSED WHEN `Sec-Fetch-Site` SAYS `cross-site` OR
// `same-site` (403, before any session is read); see `isCrossSiteWrite`.
//
// `/auth/logout` IS REFUSED UNLESS IT IS SAME-ORIGIN (`isSameOriginNavigation`),
// and its `returnTo` must be a same-origin relative path (`safeReturnTo`): a link
// on another site must not sign anybody out or wipe their local mirror, and the
// open-redirect defence must not rest only on the tenant's Allowed Logout URLs.
//
// `/api/csp-report` IS THE ONE UNAUTHENTICATED API ENTRY (`isCspReportRequest`):
// browsers send CSP and Trusted Types reports WITHOUT cookies, so behind the gate
// every report was a 401 and the monitoring was blind. Exactly POST with a
// reports content type; any other method or type under it stays gated. The route
// itself caps the body, logs escaped lines and writes nothing.
//
// `/_next/image` IS ANSWERED BY VERCEL BEFORE THIS GATE RUNS (measured: the
// optimiser returns its own 400 with `X-Matched-Path`, no proxy involved). So
// the gate cannot protect it, and `images.remotePatterns` must NEVER be added to
// next.config.ts without a review: it would make the optimiser an unauthenticated
// fetcher of those hosts. See also PUBLIC_PREFIXES.
//
// AND IT IS NOT THE ONLY CHECK. `/api/state` and the six cockpit pages each
// re-derive the decision themselves, in ./access.ts, because between them they
// hand over the whole dataset and one file's worth of routing configuration
// should not be all that stands in front of it. That module deliberately does
// not import THIS one.

import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { failureReference } from '../../db/reference.ts';
import {
  auth0ClientFor,
  AUTH_ROUTES,
  DENIED_PATH,
  extendSession,
  LOGIN_PATH,
  readAuth0Config,
  SIGN_IN_PATH,
  UNAUTHENTICATED_ERROR,
  type Auth0Env,
} from './auth0.ts';
import {
  AUTHN_METHODS_CLAIM,
  describePasskeyRefusal,
  hasNoPasskeyEvidence,
  isPasskeyAuthentication,
  passkeyEvidence,
} from './passkey.ts';
import { safeReturnTo } from './return-to.ts';

// Re-exported so the gate's callers have one import for "the rule for a returnTo".
export { safeReturnTo };

/**
 * The one-shot marker that makes "log in again" happen at most once.
 *
 * WHY A RETRY EXISTS AT ALL. The first session after a passkey SIGN-UP carries
 * no passkey evidence: the transaction registered a credential rather than
 * authenticating with one. Sending it to /denied, the old behaviour, told a
 * person who had just created a passkey that they had not used one (seen 3 out
 * of 3 times on production, 2026-12-16). One interactive log-in -- `prompt:
 * login` in ./auth0.ts makes every log-in interactive -- comes back with
 * evidence.
 *
 * WHY ONLY ONCE. A tenant whose post-login Action is not installed mints
 * evidence-free sessions every time, and "log in again" would then be a loop
 * the user escapes only by giving up. With the marker set, the second
 * evidence-free session goes to /denied, which is the loop-breaker it always
 * was (see `deny`).
 *
 * `__Host-`, like SESSION_COOKIE: Secure, path `/`, no Domain. HttpOnly because
 * nothing in the page reads it. SameSite Lax, not Strict, because the request
 * that must carry it is the top-level redirect back from Auth0's domain. The
 * value is a constant and grants nothing: a forged marker can only turn a retry
 * into a /denied.
 */
export const REAUTH_COOKIE = '__Host-ufrm_reauth';

/** Long enough for a log-in round trip; short enough that a later sign-up still gets its retry. */
const REAUTH_SECONDS = 10 * 60;

/**
 * Paths that answer WITHOUT a session, exactly and completely.
 *
 * Exact matches, not prefixes. A prefix would make `/denied-not-really` and
 * `/robots.txt.map` public too, and `new URL()` normalises `..` segments, and the
 * WHATWG parser reads `%2E%2E` as `..` too, so `/denied/%2E%2E/api/state` has
 * already become `/api/state` by the time this is called (gate.test.ts runs that
 * through `gate`). What stays encoded is `%2F`: `/_next/static/..%2F..%2Fapi%2Fstate`
 * keeps its prefix and passes the gate as an asset, and the framework answers 404
 * for it. An exact match still refuses the near-misses.
 */
export const PUBLIC_PATHS: readonly string[] = [DENIED_PATH, SIGN_IN_PATH, '/robots.txt'];

/**
 * The SDK routes, which answer without a session because the login round trip
 * is what CREATES one.
 *
 * DERIVED FROM `AUTH_ROUTES`, not written out again. ./auth0.test.ts asserts
 * that constant against the client's own route table, so the chain from "what
 * the SDK answers" to "what this gate opens" has no hand-copied link in it.
 */
export const AUTH_PATHS: readonly string[] = Object.values(AUTH_ROUTES);

/**
 * Prefixes that answer without a session: the client bundle, and nothing else.
 *
 * WHAT THIS LEAKS, stated rather than assumed, because "static chunks are
 * public" is a claim about THIS app's chunks and not a general truth. It is
 * CODE: component and function names, the CSS, and `src/state/seed.generated.json`
 * -- the eight-project DEMO dataset, which `src/state/store.ts` imports into the
 * client store and which is therefore in a chunk.
 *
 * ---------------------------------------------------------------------------
 * AND THE DEMO DATASET IS NOT INVENTED. THIS IS AN OPEN FINDING.
 * ---------------------------------------------------------------------------
 *
 * This paragraph used to say "its euro figures, project names and role labels
 * are invented throughout; nothing in it identifies the engagement", directly
 * under a sentence telling the reader to check rather than assume. Nobody had
 * checked. A security review of this phase did, and
 * `db/seedDisclosure.test.ts` now measures it on every run:
 *
 *     resource names   12 of 12 identical to the live dataset
 *     project names     7 of 8
 *     skill labels      9 of 9
 *     SOW codes         2 of 2
 *     rate card         4 of 7 values identical
 *
 * So the committed seed carries twelve of the fifteen real people, seven real
 * project names, the real role taxonomy and most of the real day-rate card --
 * and this prefix serves it to anyone at all, with no session, no `X-Robots-Tag`
 * and therefore no bar to indexing.
 *
 * IT IS NOT FIXED HERE, and pretending otherwise is what the old comment did.
 * Fixing it means regenerating `db/seed.sql` with genuinely synthetic values,
 * which re-pins every euro figure in `e2e/money.spec.ts`, the whole of
 * `src/engine/oracle.test.ts` and the 587-line oracle baseline -- a deliberate
 * change with its own verification, not a line in this file. docs/backlog.md
 * carries it as a BLOCKER ON THE PUBLIC DEPLOY, which is the accurate status:
 * the exposure needs a public URL to matter, and this deployment does not have
 * one yet.
 *
 * Until then, treat this prefix as serving the seed to the internet, because
 * that is what it does.
 *
 * The LIVE dataset is still never in a chunk: it reaches the browser as React
 * Server Component props inside the document (app/boot-gate.tsx,
 * `force-dynamic`), and the document is gated -- twice, since
 * app/(cockpit)/layout.tsx and each of the six pages re-check the role.
 * That distinction survives the finding above; what does not survive is the
 * claim that the seed is a harmless stand-in for it.
 *
 * `/_next/image` IS DELIBERATELY NOT HERE. Next's image optimiser takes a `url`
 * parameter and fetches it server-side, so allowlisting it hands an
 * unauthenticated caller a fetch primitive and a content-type oracle. This app
 * ships no `next/image` at all (the favicon is a data URI in app/layout.tsx), so
 * the entry would protect nothing and exist only against the day someone adds
 * one. Add it back WITH the first `next/image`, when there is something to check
 * it against.
 *
 * AND ON VERCEL THE GATE DOES NOT SEE `/_next/image` AT ALL: the platform's
 * optimiser answers before the proxy runs. Never add `images.remotePatterns`
 * without a review; today there are no remote hosts, so nothing leaks.
 */
export const PUBLIC_PREFIXES: readonly string[] = ['/_next/static/'];

/**
 * THE ALLOWLIST DOES NOT DEPEND ON THE ENVIRONMENT. The same entries in
 * development and in production, and that is worth stating because a draft of
 * the file this replaces had a `NODE_ENV`-keyed extra.
 *
 * It was a development-only `/_next/` prefix, on the assumption that gating
 * `next dev`'s hot-reload transport would fill every console. It turned out to
 * buy nothing -- measured, not assumed: the e2e suite passes with a clean
 * console without it, because the hot-reload channel is a WebSocket UPGRADE
 * that Next answers before routing. So the exemption cost the allowlist its
 * independence from `NODE_ENV`, which is the one variable whose being wrong
 * would have made the hole real.
 */

/** A single trailing slash is the same path. Next normalises `/x/` to `/x`, and this makes that true here too rather than by inheritance. */
function normalise(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

/**
 * The client bundle: public, and answered with no headers added except
 * `nosniff`.
 *
 * Split out from `isPublicPath` because the two answers differ. A stylesheet or
 * a chunk needs no CSP (a policy on a .js file governs nothing) and no
 * `X-Robots-Tag`; a document needs both.
 */
export function isPublicAsset(pathname: string): boolean {
  const path = normalise(pathname);
  return PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/** Is this one of the three SDK routes this app mounts? Exact match, never a prefix. */
export function isAuthRoute(pathname: string): boolean {
  return AUTH_PATHS.includes(normalise(pathname));
}

/**
 * May this path answer without a session?
 *
 * Exported and pure so the allowlist is testable as an allowlist -- and it takes
 * NOTHING but the path, which is the strongest form the signature can have: the
 * answer cannot vary with the environment, the request, the time or a
 * configuration file. `gate.test.ts` has a case per entry and a case per
 * near-miss, and that is the whole of the boundary between an outsider and 23
 * client projects.
 *
 * THE UNION OF THE THREE, so there is one statement of "what is reachable
 * signed out" even though `gate` below has to treat the three differently: an
 * asset passes through, an auth route goes to the SDK, a public document is
 * rendered. A test asserts the gate admits exactly what this returns true for.
 */
export function isPublicPath(pathname: string): boolean {
  return (
    PUBLIC_PATHS.includes(normalise(pathname)) || isAuthRoute(pathname) || isPublicAsset(pathname)
  );
}

/**
 * Query parameters `/auth/login` and `/auth/logout` may carry, and for each the
 * values it may carry: `null` is any value, a string is that value only.
 *
 * The SDK forwards every parameter but `returnTo` on `/auth/login` straight into
 * Auth0's `/authorize` call -- see `handleLogin` in the SDK's auth-client.js,
 * which destructures `returnTo` out and spreads the rest into
 * `authorizationParameters`. On a route that MUST be public that would turn the
 * login endpoint into an open proxy for authorization parameters:
 * `screen_hint=…` picks the screen, `connection=…` picks a different connection,
 * `prompt=none` asks for a silent grant, `login_hint=…` pre-fills an address.
 *
 * TWO NAMES ARE ALLOWED, and the second is new:
 *
 *   * `returnTo`, any value. The SDK validates it against `appBaseUrl`; the
 *     gate and /sign-in both restrict what they write into it (./return-to.ts).
 *   * `screen_hint`, ONLY `signup`. This app's own /sign-in page sends it from
 *     its "Create your account" door, which makes Universal Login open on its
 *     sign-up screen instead of its sign-in screen. That is the whole of what the
 *     value does: it chooses which screen renders. It cannot pick a connection,
 *     skip the interaction (`prompt` does that, and is refused), or pre-fill an
 *     identity (`login_hint`, refused). The person still has to complete a
 *     passkey ceremony, and the session that results is judged by the same
 *     passkey and role checks as any other.
 *
 * THE VALUE IS PINNED, NOT THE NAME. Allowing the name `screen_hint` would admit
 * `screen_hint=login` and `screen_hint=none` as well, plus whatever values Auth0
 * adds later; every value this app does not send is a value nobody has
 * reviewed. Comparison is exact: `SIGNUP` is refused, because the tenant's
 * reading of a differently-cased value is not something to depend on.
 *
 * EACH NAME AT MOST ONCE. `searchParams.get` returns the first of a repeated
 * name and the SDK's own reader may take another, so a doubled `screen_hint` or
 * `returnTo` is a request whose meaning depends on which component reads it.
 * Refused rather than disambiguated.
 */
const ALLOWED_AUTH_PARAMS: Readonly<Record<string, string | null>> = {
  returnTo: null,
  screen_hint: 'signup',
};

/**
 * Does this auth-route request carry only parameters this app would have sent?
 *
 * `/auth/callback` IS EXEMPT, and it has to be: its query is the authorization
 * server's response -- `code`, `state`, `error`, `error_description`, `iss` --
 * which this app does not choose and must not filter. The SDK validates `state`
 * against the transaction cookie it set, which is the check that matters there.
 */
export function hasOnlyAllowedAuthParams(url: URL): boolean {
  if (normalise(url.pathname) === AUTH_ROUTES.callback) return true;
  const seen = new Set<string>();
  for (const [name, value] of url.searchParams) {
    // `Object.hasOwn`, not `in`: `__proto__` and `constructor` are names too.
    if (!Object.hasOwn(ALLOWED_AUTH_PARAMS, name) || seen.has(name)) return false;
    seen.add(name);
    const pinned = ALLOWED_AUTH_PARAMS[name];
    if (pinned !== null && value !== pinned) return false;
  }
  return true;
}

const MUTATING_METHODS: readonly string[] = ['POST', 'PUT', 'PATCH', 'DELETE'];

/**
 * Fetch Metadata: is this a write to the API from another origin?
 *
 * `Sec-Fetch-Site: cross-site` AND `same-site` are refused; `same-origin` and
 * `none` pass, and so does an ABSENT header, which is a client that is not a
 * browser (curl, the tests) -- a cross-site forgery needs a browser, and a
 * browser that implements the header always sends it. The session cookie is the
 * authentication; this is the check that a third-party page cannot ride it.
 *
 * `same-site` IS REFUSED TOO. The app's own pages call the API from its own
 * origin, so `same-site` is never this app. On `*.vercel.app` (a public suffix)
 * no other deployment is same-site anyway, but on a custom domain every sibling
 * subdomain is, and the `Lax` session cookie rides a same-site request.
 */
export function isCrossSiteWrite(
  method: string,
  pathname: string,
  secFetchSite: string | null,
): boolean {
  return (
    isApiPath(pathname) &&
    MUTATING_METHODS.includes(method.toUpperCase()) &&
    (secFetchSite?.toLowerCase() === 'cross-site' || secFetchSite?.toLowerCase() === 'same-site')
  );
}

/**
 * Is this logout request same-origin? The sign-out link in the TopNav is a plain
 * same-origin anchor, so a real sign-out always passes; a link on another site
 * does not.
 *
 * Fetch Metadata first: `same-origin` and `none` (typed URL, bookmark) pass,
 * `cross-site` and `same-site` do not. A browser WITHOUT Fetch Metadata falls back
 * to `Origin`, then `Referer`, which must equal this origin. Neither header and no
 * Fetch Metadata means no browser evidence at all (curl, tests, a very old
 * browser under `Referrer-Policy: no-referrer`) and is allowed: a cross-site
 * forgery needs a browser, and every current browser sends Sec-Fetch-Site.
 */
export function isSameOriginNavigation(headers: Headers, origin: string): boolean {
  const site = headers.get('sec-fetch-site')?.toLowerCase();
  if (site !== undefined) return site === 'same-origin' || site === 'none';
  for (const name of ['origin', 'referer']) {
    const value = headers.get(name);
    if (value === null) continue;
    try {
      return new URL(value).origin === origin;
    } catch {
      return false;
    }
  }
  return true;
}

const CSP_REPORT_PATH = '/api/csp-report';
/** The content types browsers use for CSP and Reporting API payloads. */
const CSP_REPORT_TYPES: readonly string[] = ['application/csp-report', 'application/reports+json'];

/**
 * The single unauthenticated API entry: a POST of a report to `/api/csp-report`.
 * Browsers send reports without cookies, so the session gate cannot apply. Any
 * other method, content type or path under the prefix is not this and stays gated.
 */
export function isCspReportRequest(
  method: string,
  pathname: string,
  contentType: string | null,
): boolean {
  if (method.toUpperCase() !== 'POST' || normalise(pathname) !== CSP_REPORT_PATH) return false;
  const type = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  return CSP_REPORT_TYPES.includes(type);
}

/** Is this request for an endpoint whose client wants a status code rather than a page? */
function isApiPath(pathname: string): boolean {
  return normalise(pathname).startsWith('/api/');
}

/**
 * A fresh nonce, 128 bits, base64url.
 *
 * base64url rather than base64 because Next's own nonce parser accepts both
 * (`CSP_NONCE_SOURCE_REGEX` in next/dist/server/app-render/get-script-nonce-from-header.js)
 * and base64url has no `/` to think about. One per REQUEST, never cached and
 * never derived from anything: a predictable nonce is the same as no nonce.
 */
function newNonce(): string {
  return randomBytes(16).toString('base64url');
}

/**
 * The Content-Security-Policy, per request, with this request's nonce in it.
 *
 * WHY A CSP AT ALL, on an app with no user-generated HTML: it is the second
 * layer under the session cookie. `HttpOnly` means script cannot read the
 * cookie, and `script-src 'nonce-…' 'strict-dynamic'` means injected script does
 * not run in the first place -- so a dependency that starts shipping an
 * exfiltration payload has to get past both. `frame-ancestors 'none'` closes
 * clickjacking, and `form-action 'self'` means no form here can be retargeted
 * at someone else's collector.
 *
 * `'strict-dynamic'` is what makes this work with Next at all: the framework
 * bootstrap loads its chunks by creating script elements, and `'strict-dynamic'`
 * says scripts created by an already-trusted script are trusted. It also makes
 * browsers that understand it IGNORE the `'self'` beside it, which is the
 * intended reading -- `'self'` is there for the ones that do not.
 *
 * THE AUTH0 ORIGIN IS NOT IN ANY DIRECTIVE, and that is correct rather than an
 * omission. Universal Login is a full-page NAVIGATION to Auth0's own origin, and
 * a CSP governs what a document may LOAD, not where the browser may go --
 * `navigate-to` was dropped from the spec. Nothing in this app fetches Auth0,
 * embeds it, or frames it, so `connect-src 'self'` and `frame-src` (absent,
 * so `default-src 'self'`) are exactly right. If an embedded passkey flow is
 * ever added, `connect-src` is what will need the tenant origin -- and that is
 * a change to make deliberately, with the reason written down here.
 *
 * THE THREE DIFFERENCES IN DEVELOPMENT, each with a cause:
 *   * `'unsafe-eval'` -- React uses `eval` in development to rebuild server
 *     stacks in the browser. Next's own CSP guide says so.
 *   * `style-src 'unsafe-inline'` -- `next dev` injects stylesheets as inline
 *     `<style>` through the hot-reload client, which arrives without the nonce.
 *   * no `upgrade-insecure-requests` -- the dev server and the e2e suite are
 *     plain http on 127.0.0.1, and upgrading its subresources to https would
 *     break every one of them.
 *
 * `base-uri 'none'`: nothing here uses a `<base>` element, so the narrowest value
 * is the right one. `'report-sample'` on script-src and style-src puts the first
 * 40 characters of a blocked inline script or style in the report, which is what
 * makes a violation diagnosable; /api/csp-report truncates it again. `report-to`
 * names the endpoint `securityHeaders` declares in `Reporting-Endpoints`;
 * `report-uri` names the same route for browsers that do not implement
 * `report-to` (Firefox, Safari), which post `application/csp-report`. A browser
 * that implements `report-to` ignores `report-uri`, so nothing is reported twice.
 *
 * `style-src-attr 'unsafe-inline'` IS IN BOTH, and it is not laziness: React
 * sets `style` ATTRIBUTES (the funding split bars, the boot panel), and a nonce
 * cannot be attached to an attribute. `style-src-attr` is the narrow directive
 * for exactly that, so inline `<style>` ELEMENTS stay nonce-only.
 */
export function contentSecurityPolicy(nonce: string, isDev: boolean): string {
  return [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'report-sample'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' ${isDev ? "'unsafe-inline'" : `'nonce-${nonce}'`} 'report-sample'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${isDev ? ' ws:' : ''}`,
    `report-uri ${CSP_REPORT_PATH}`,
    'report-to csp-endpoint',
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

/**
 * The constant security headers, on every response this gate produces.
 *
 * HERE AND NOT IN `next.config.ts`'s `headers()`, deliberately. Config headers
 * are applied by the routing layer to filesystem routes; the responses this file
 * produces ITSELF -- the redirect to Auth0 and the 401 on `/api/state` -- are the
 * ones an unauthenticated crawler actually receives, and they are the ones that
 * most need `X-Robots-Tag`. One place that always runs beats two places that
 * mostly do, and this one has a test.
 *
 *   * `X-Robots-Tag` -- the header half of the noindex. app/robots.txt is the
 *     other half: a robots.txt is a request not to crawl, and this header is the
 *     instruction not to INDEX what was crawled anyway. Both, because they fail
 *     differently.
 *   * `X-Content-Type-Options: nosniff` -- no MIME sniffing, so a JSON body
 *     cannot be talked into executing.
 *   * `Referrer-Policy: no-referrer` -- the URL of a page in this app names a
 *     client engagement. It does not travel to anything the user clicks through
 *     to, and -- newly load-bearing in this phase -- it does not travel to the
 *     AUTH0 TENANT either, on the redirect this gate issues to `/sign-in`, whose own doors lead to `/auth/login`.
 *   * `X-Frame-Options: DENY` -- superseded by `frame-ancestors 'none'` and kept
 *     for browsers that only implement the older one.
 *
 *   * `Cross-Origin-Opener-Policy: same-origin` -- no cross-origin window keeps a
 *     handle on this one. Login is a top-level NAVIGATION to Auth0 and back,
 *     not a popup, and the PNG export is a same-origin blob download, so
 *     nothing here needs an opener.
 *   * `Cross-Origin-Resource-Policy: same-origin` -- no other site may embed
 *     this app's responses as subresources.
 *   * `Permissions-Policy` -- the powerful features this app never uses, off.
 *   * `Reporting-Endpoints` -- where `report-to csp-endpoint` goes.
 *   * `Content-Security-Policy-Report-Only: require-trusted-types-for 'script'`
 *     -- Trusted Types in OBSERVATION. A separate header, never merged into the
 *     enforcing one: it reports every DOM sink fed a plain string and blocks
 *     nothing. Promote to enforcing only once the reports are quiet.
 *
 * `Strict-Transport-Security` is CONDITIONAL on the request already being
 * https: sending HSTS from http://127.0.0.1 is ignored by browsers today, but
 * pinning `localhost` to https is a foot-gun with a two-year memory if that ever
 * changes. Vercel terminates TLS and forwards `x-forwarded-proto`.
 */
export function securityHeaders(isHttps: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Reporting-Endpoints': 'csp-endpoint="/api/csp-report"',
    'Content-Security-Policy-Report-Only':
      "require-trusted-types-for 'script'; report-to csp-endpoint",
  };
  if (isHttps) headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains';
  return headers;
}

/** Is the request https, counting Vercel's proxy header, which is what actually carries it? */
function isHttpsRequest(request: NextRequest): boolean {
  const forwarded = request.headers.get('x-forwarded-proto');
  if (forwarded !== null) return forwarded.split(',')[0]?.trim() === 'https';
  return new URL(request.url).protocol === 'https:';
}

/**
 * `?returnTo=` for the sign-in page, or `undefined` when there is nothing worth
 * remembering.
 *
 * PATHNAME ONLY, never the query string: a query is not needed to return
 * someone to a view, and the fewer bytes of the original request travel through
 * the login round trip the less there is to think about. The path also goes
 * through `safeReturnTo` (./return-to.ts), the same rule /sign-in applies to the
 * value it receives, and the SDK validates it against `appBaseUrl` with its own
 * `toSafeRedirect` before using it: three checks on a value this function
 * already restricts to a path.
 *
 * `/` is dropped because it is the default, and non-GET is dropped because
 * "sign in and we will re-POST that for you" is not something this gate is going
 * to promise.
 *
 * AND ONLY A DOCUMENT NAVIGATION IS REMEMBERED, which was found by watching a
 * dev server log rather than by reasoning: the first line it printed was
 * `GET /login?next=%2Ffavicon.ico`. A browser asks for `/favicon.ico`
 * unprompted, that request is gated like any other, and the gate dutifully
 * remembered it -- so signing in landed the user on a 404 instead of the page
 * they asked for. `Sec-Fetch-Dest: document` is exactly the distinction.
 *
 * ABSENT MEANS ALLOWED, because a client that sends no `Sec-Fetch-*` is not a
 * browser and is not going to be confused by a `returnTo` it did not ask for.
 * That also keeps `curl` and the tests working without a carve-out.
 *
 * AND AN AUTH ROUTE IS NEVER REMEMBERED. The one path that reaches here is
 * `/auth/login` carrying a parameter `hasOnlyAllowedAuthParams` refused -- say
 * `?connection=x` from a link somebody was sent. Without this clause the
 * refusal redirects to `/sign-in?returnTo=%2Fauth%2Flogin`, and the door on that
 * page would send the visitor round the login route for nothing. A login route
 * is not a destination; it is the way to one. `safeReturnTo` refuses `/auth/`
 * and `/sign-in` for the same reason, which is what makes the page safe on a
 * value it did not write.
 */
function returnTo(request: NextRequest, pathname: string): string | undefined {
  if (request.method !== 'GET') return undefined;
  const dest = request.headers.get('sec-fetch-dest');
  if (dest !== null && dest !== 'document') return undefined;
  const path = normalise(pathname);
  if (path === '/' || isAuthRoute(path) || PUBLIC_PATHS.includes(path)) return undefined;
  const safe = safeReturnTo(path);
  return safe === '/' ? undefined : safe;
}

/**
 * THE DECISION, and the only function `proxy.ts` calls.
 *
 * `env` and `isDev` are parameters with production defaults, so `gate.test.ts`
 * can run every branch -- including "this deployment has no `AUTH0_SECRET`",
 * which is the branch whose regression would be invisible.
 *
 * `isDev` REACHES ONLY THE CSP, and not the allowlist: three directives differ
 * in development, and which paths are public does not.
 *
 * ASYNC, WHICH IT WAS NOT. Verifying an Auth0 session means decrypting a JWE,
 * and `Auth0Client.getSession` is a promise. Next has always allowed an async
 * proxy; the cost is that every branch below must be awaited by the caller, and
 * `proxy.ts` is four lines that do.
 */
export async function gate(
  request: NextRequest,
  { env, isDev }: { env?: Auth0Env; isDev?: boolean } = {},
): Promise<NextResponse> {
  const dev = isDev ?? process.env.NODE_ENV !== 'production';
  const url = new URL(request.url);
  const { pathname } = url;

  // The client bundle answers with ONE header added, and not the rest.
  //
  // No CSP: a policy on a `.js` file governs nothing, and it would be a policy
  // whose nonce nothing on that response can use. No `X-Robots-Tag`: a chunk is
  // not a page. But `nosniff` DOES mean something on a chunk -- it is what stops
  // a mistyped response being sniffed as HTML and run in this origin.
  // Everything below this line is either a document, an API response, or a
  // refusal.
  if (isPublicAsset(pathname)) {
    const response = NextResponse.next();
    response.headers.set('X-Content-Type-Options', 'nosniff');
    return response;
  }

  const nonce = newNonce();
  const csp = contentSecurityPolicy(nonce, dev);
  const headers = securityHeaders(isHttpsRequest(request));

  if (isCrossSiteWrite(request.method, pathname, request.headers.get('sec-fetch-site'))) {
    return withHeaders(
      NextResponse.json(
        { error: 'forbidden' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      ),
      csp,
      headers,
    );
  }

  // BEFORE THE CONFIGURATION IS READ, so a misconfigured deployment still
  // serves its robots.txt and can still render the pages that explain a refused
  // session and offer a sign-in. None carries data and none needs Auth0 to render.
  if (PUBLIC_PATHS.includes(normalise(pathname))) return pass(request, nonce, csp, headers);

  // Reports carry no cookie; see `isCspReportRequest`. The cross-site-write
  // check above has already run.
  if (isCspReportRequest(request.method, pathname, request.headers.get('content-type'))) {
    return pass(request, nonce, csp, headers);
  }

  const auth = readAuth0Config(env);
  if (!auth.ok) {
    // THE FAILURE A CLIENT MUST NEVER BE TOLD ABOUT. A misconfigured deployment
    // refuses every request and refuses every login, which from the outside is
    // indistinguishable from not being signed in -- exactly as required -- so
    // the operator's half of that trade has to be here. Same shape as
    // server/state.ts's boot failure: the reason to the server log against a
    // reference, and nothing to the client.
    console.error(`[auth] refusing every request (ref ${failureReference()}): ${auth.problem}`);
    return refuse(request, pathname, csp, headers);
  }

  const client = auth0ClientFor(auth.config);

  if (isAuthRoute(pathname)) {
    // The parameter filter, and the reason it is not the SDK's problem: the SDK
    // is a library that cannot know which authorization parameters an
    // application meant to allow. This one sends `screen_hint=signup` and
    // nothing else.
    if (!hasOnlyAllowedAuthParams(url)) {
      return refuse(request, pathname, csp, headers);
    }
    if (normalise(pathname) === AUTH_ROUTES.login) {
      // A login's `returnTo` obeys the rule every other one does: a same-origin
      // path that is not the sign-in round trip itself. The SDK checks only the
      // origin, so `returnTo=/auth/login` would sign a person in and then start
      // another login. Our own doors never send anything else; a link that does
      // goes to /sign-in, which offers clean doors.
      const wanted = url.searchParams.get('returnTo');
      if (wanted !== null && safeReturnTo(wanted) !== wanted) {
        return withHeaders(
          NextResponse.redirect(new URL(SIGN_IN_PATH, request.url), 303),
          csp,
          headers,
        );
      }
    }
    if (normalise(pathname) === AUTH_ROUTES.logout) {
      // Same-origin only, and a same-origin relative `returnTo` only. The home
      // page is the answer: it is gated, so a signed-out visitor lands on /sign-in.
      const wanted = url.searchParams.get('returnTo');
      if (
        !isSameOriginNavigation(request.headers, url.origin) ||
        (wanted !== null && safeReturnTo(wanted) !== wanted)
      ) {
        return withHeaders(NextResponse.redirect(new URL('/', request.url), 303), csp, headers);
      }
    }
    let response: NextResponse;
    try {
      response = await client.middleware(request);
    } catch (e) {
      // A LAST RESORT, AND IT IS NOT THE PATH AN UNREACHABLE TENANT TAKES.
      //
      // This comment used to say "discovery failed, the tenant is unreachable,
      // the callback state did not verify" -- describing behaviour the app
      // does not have. Measured against a tenant that does not resolve, the
      // SDK does not throw: it RETURNS its own 500, and this catch never runs.
      //
      //     status=500 url=/auth/login?returnTo=%2Fcontract
      //     bodyLen=212  mentionsTenant=false  mentionsDiscovery=false
      //     <pre>An error occurred while trying to initiate the login request.</pre>
      //
      // One 303 to here, then a terminal 500 about eight seconds later when
      // DNS gives up. No redirect loop, and no leak today -- the body is one
      // generic sentence, and `withHeaders` below still decorates it with the
      // CSP and `X-Robots-Tag`, because it is a returned response like any
      // other.
      //
      // WHAT IS NOT GUARANTEED is that it stays generic. Nothing in this
      // repository asserts the contents of a page the SDK renders, so a
      // release that made it verbose -- naming the issuer, say -- would ship
      // silently. That is a known gap rather than a covered case, which is why
      // this catch stays: it costs nothing and it is the only thing here if a
      // future SDK version throws instead.
      const reference = failureReference();
      console.error(`[auth] ${pathname} failed (ref ${reference})`, e);
      return refuse(request, pathname, csp, headers);
    }
    // Sign-out also clears this origin's web storage, which is where the client
    // dataset mirror lives (src/state/persistence.ts clearLocalMirror). `"storage"`
    // only, never `"cookies"`: the SDK clears its own session cookie, and
    // wiping cookies mid-redirect would race the Auth0 logout round trip.
    if (normalise(pathname) === AUTH_ROUTES.logout) {
      response.headers.set('Clear-Site-Data', '"storage"');
    }
    return withHeaders(response, csp, headers);
  }

  let session: Awaited<ReturnType<typeof client.getSession>>;
  try {
    session = await client.getSession(request);
  } catch (e) {
    // A cookie that does not decrypt, a session whose issuer no longer matches
    // the configured tenant. Both are "not signed in" to the caller.
    const reference = failureReference();
    console.error(`[auth] session unreadable (ref ${reference})`, e);
    return refuse(request, pathname, csp, headers);
  }

  if (session === null || session === undefined) {
    return refuse(request, pathname, csp, headers);
  }

  // THE SAME EVIDENCE ./access.ts JUDGES: the post-login Action's claim, `amr`
  // only when the claim is absent. This read `amr` alone until 2026-12-16, three
  // months after access.ts moved to the claim, and the two checks disagreed on
  // exactly one session shape -- no `amr`, a passkey on the claim -- which the
  // gate, running first, refused.
  const evidence = passkeyEvidence(session.user);
  if (!isPasskeyAuthentication(evidence)) {
    // THE SECOND HALF OF PASSKEY-ONLY, and the one that lives in git. The first
    // half is the tenant having no password connection, which is a dashboard
    // setting anyone with the dashboard can change without a diff. This refuses
    // the resulting session, and the log line names BOTH raw claims so a tenant
    // that has drifted is diagnosed from one line rather than from a dashboard
    // tour.
    //
    // The `sub` is logged too. It is an opaque Auth0 identifier, not a name or
    // an address, and without it the line says only that SOMEBODY was refused.
    const why = `${describePasskeyRefusal(evidence)} (${rawEvidence(session.user)})`;
    if (
      hasNoPasskeyEvidence(evidence) &&
      !isApiPath(pathname) &&
      request.cookies.get(REAUTH_COOKIE) === undefined
    ) {
      console.error(
        `[auth] re-authenticating ${session.user.sub} (ref ${failureReference()}): ${why}`,
      );
      return reauthenticate(request, pathname, csp, headers);
    }
    console.error(`[auth] refusing ${session.user.sub} (ref ${failureReference()}): ${why}`);
    return deny(request, pathname, csp, headers);
  }

  // THE SESSION ROLLS HERE. ./auth0.ts sets a rolling session (12 h idle, 7 d
  // at most) but the SDK's middleware -- which would normally extend it -- is
  // only ever handed `AUTH_ROUTES`, so this admitted request is the one place
  // that can push the idle deadline forward. Without it every session dies 12
  // hours after sign-in however busy its owner is.
  const response = pass(request, nonce, csp, headers);
  await extendSession(client, request, response, session);
  return response;
}

/**
 * Let the request through, with the nonce visible to the render.
 *
 * TWO PLACES GET THE SAME CSP STRING, and both are load-bearing. On the RESPONSE
 * it is the policy the browser enforces. On the REQUEST it is how Next finds the
 * nonce: `getScriptNonceFromHeader` parses the incoming
 * `Content-Security-Policy` and attaches the nonce it finds to the framework's
 * own scripts. `x-nonce` beside it is what app/layout.tsx reads for
 * `<ThemeScript>`, the one inline script this repo wrote.
 */
function pass(
  request: NextRequest,
  nonce: string,
  csp: string,
  headers: Record<string, string>,
): NextResponse {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

/**
 * Add this gate's headers to a response somebody else built.
 *
 * The SDK's own responses -- the redirect to Auth0, the redirect back from the
 * callback, the logout -- are the only ones this app does not construct, and
 * they would otherwise be the only ones without a CSP or an `X-Robots-Tag`.
 * `headers.set` rather than `append`, so this wins if the SDK ever sets one
 * itself; nothing it sets is a security header today.
 *
 * NO REQUEST-HEADER OVERRIDE HERE, unlike `pass`. These responses are redirects
 * with no body, so there is no render to hand a nonce to, and
 * `NextResponse.next({ request })` cannot be applied to a response that already
 * exists. The CSP is still set for the reason the refusal's is: a response that
 * ever grows a body must not grow one the policy then fails to cover.
 */
function withHeaders(
  response: NextResponse,
  csp: string,
  headers: Record<string, string>,
): NextResponse {
  response.headers.set('Content-Security-Policy', csp);
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

/**
 * Refuse: a 401 for an API client, a redirect to the sign-in page for a browser.
 *
 * THE SIGN-IN PAGE, NOT `/auth/login`. The page is the app's own front door and
 * carries the `returnTo` on to both of its doors; it is public, so this cannot
 * loop. `reauthenticate` below deliberately still goes to the login route.
 *
 * NOT THE SAME ANSWER FOR BOTH, and the difference is not cosmetic. A 303 to an
 * HTML page is a lie to `fetch`: `saveToServer` in src/state/persistence.ts
 * would follow it, get HTML, and report whatever `res.ok` said about it. A 401
 * lands in that function's `!res.ok` branch, which keeps the edit and tells the
 * user.
 *
 * 303 rather than 307 for the browser: "the thing you asked for is not here, GET
 * this instead" is exactly what 303 means, and it will not re-issue a POST at
 * the login route. Built with `NextResponse.redirect` rather than a hand-made
 * `Response` because Next's client router recognises its own redirect on a
 * React Server Component request and turns it into a full navigation.
 */
function refuse(
  request: NextRequest,
  pathname: string,
  csp: string,
  headers: Record<string, string>,
): NextResponse {
  const response = isApiPath(pathname)
    ? NextResponse.json(
        { error: UNAUTHENTICATED_ERROR },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      )
    : NextResponse.redirect(entryUrl(SIGN_IN_PATH, request, pathname), 303);

  return withHeaders(response, csp, headers);
}

/**
 * Refuse a session that EXISTS and is not good enough. 403, not 401.
 *
 * THE STATUS IS THE WHOLE POINT OF A SEPARATE FUNCTION. 401 means "authenticate
 * and try again", and for a browser this gate answers it with a redirect to the
 * login route -- which for a session that authenticated fine and used the wrong
 * METHOD is an infinite loop: Auth0 still holds its own session, so it returns
 * another code, which mints another refused session. 403 means "authenticated,
 * still no", and `/denied` is where a browser is sent instead. It is a terminal
 * page with a sign-out link, and it is in the public allowlist because the
 * browser reaching it holds a session this app does not accept.
 *
 * THE BODY SAYS NOTHING ABOUT WHY. Not which method was used, not that a
 * password connection exists on the tenant, not the `sub`. All of that is in the
 * server log against a reference -- same trade as everywhere else in this repo.
 */
function deny(
  request: NextRequest,
  pathname: string,
  csp: string,
  headers: Record<string, string>,
): NextResponse {
  const response = isApiPath(pathname)
    ? NextResponse.json(
        { error: UNAUTHENTICATED_ERROR },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      )
    : // RELATIVE TO THE REQUEST, like `loginUrl` below. A hard-coded origin
      // here would send every deployment's refused users to whichever host was
      // written down, and the local one to production.
      NextResponse.redirect(new URL(DENIED_PATH, request.url), 303);

  return withHeaders(response, csp, headers);
}

/**
 * Send a browser whose session carries NO passkey evidence to log in once more.
 *
 * THE LOOP `deny` WARNS ABOUT DOES NOT APPLY HERE, for two reasons that both
 * have to hold. `prompt: login` (./auth0.ts) makes Auth0 ask the user rather
 * than answer from its own session, so the round trip performs a real WebAuthn
 * ceremony instead of re-minting the same session. And `REAUTH_COOKIE` means
 * a second evidence-free session goes to /denied regardless.
 *
 * BROWSERS ONLY; the caller never sends an API path here. `fetch` cannot follow
 * a log-in round trip, so an API request keeps `deny`'s 403 and the page that
 * made it does the redirect on its next navigation.
 */
function reauthenticate(
  request: NextRequest,
  pathname: string,
  csp: string,
  headers: Record<string, string>,
): NextResponse {
  const response = NextResponse.redirect(entryUrl(LOGIN_PATH, request, pathname), 303);
  response.cookies.set(REAUTH_COOKIE, '1', {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: REAUTH_SECONDS,
  });
  return withHeaders(response, csp, headers);
}

/**
 * Both raw claims, for the SERVER LOG only.
 *
 * BOTH, BECAUSE THE JUDGED ONE IS NOT ENOUGH. The refusal of 2026-12-16 could
 * not be diagnosed from its line, because the line described only the value the
 * gate judged and said nothing about the one ./access.ts would have judged.
 * `absent` rather than `undefined` so a missing claim cannot be misread as the
 * string; each value is capped so a strange token cannot flood the log.
 */
function rawEvidence(user: Readonly<Record<string, unknown>>): string {
  const show = (value: unknown): string =>
    value === undefined ? 'absent' : JSON.stringify(value).slice(0, 200);
  return `amr=${show(user['amr'])} ${AUTHN_METHODS_CLAIM}=${show(user[AUTHN_METHODS_CLAIM])}`;
}

/** `target` -- the sign-in page or the login route -- relative to the request, with the remembered `returnTo`. */
function entryUrl(target: string, request: NextRequest, pathname: string): URL {
  const url = new URL(target, request.url);
  const next = returnTo(request, pathname);
  if (next !== undefined) url.searchParams.set('returnTo', next);
  return url;
}
