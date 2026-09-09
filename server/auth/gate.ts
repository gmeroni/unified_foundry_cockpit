// THE GATE. Every request to this deployment comes through here first.
//
// `proxy.ts` at the repo root is four lines over this function; the decision, the
// allowlist, the headers and the nonce all live here because this is the file a
// test can call. A gate that only exists inside a framework file convention is a
// gate nobody has watched refuse anything.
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
// the brief for this phase says, correctly, that middleware is "one matcher
// misconfiguration away from open". A regexp typo in
// `'/((?!api|_next/static).*)'` silently exempts a prefix, and nothing about the
// running app looks different. So there is no matcher: the proxy runs on
// everything, and the allowlist is `isPublicPath` below -- a pure function, in a
// file the test suite imports, with a test per entry. The cost is one proxy
// invocation per static asset, which is a few microseconds of Node against a
// class of failure that is invisible.
//
// FAIL CLOSED. Three separate things have to go right for a request to pass:
// `AUTH_SECRET` and `AUTH_PASSWORD_HASH` are both configured and well-formed,
// the cookie's HMAC verifies, and its expiry is in the future. Every other
// outcome refuses. In particular a deployment with no `AUTH_SECRET` is a
// deployment where nothing is reachable AND nobody can sign in -- not one where
// the gate is off. `shouldAutoSeed`'s header in db/store.ts already argues this
// direction once, against a rule whose failure mode was "seed the real
// database"; this is the same argument about the same deployment.
//
// AND IT IS NOT THE ONLY CHECK. `/api/state` re-verifies the cookie itself, in
// ./require-session.ts, because that one endpoint returns the entire client
// dataset and one file's worth of routing configuration should not be all that
// stands in front of it. That module deliberately does not import THIS one: it
// shares the verifier (./session.ts) and nothing else, so a mistake in the
// allowlist above cannot reach it.

import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { failureReference } from '../../db/reference.ts';
import {
  readAuthConfig,
  sessionToken,
  UNAUTHENTICATED_ERROR,
  verifySession,
  type AuthEnv,
} from './session.ts';

/**
 * Paths that answer WITHOUT a session, exactly and completely.
 *
 * Exact matches, not prefixes, for the two that matter: `/login` is a page and
 * `/api/login` is its endpoint, and a prefix would make `/login/../api/state`
 * and `/api/login-as-someone-else` public too. `new URL()` normalises `..`
 * segments, so the traversal case is already gone by the time this is called --
 * but `%2E%2E` is not decoded, and an exact match refuses that as well.
 */
export const PUBLIC_PATHS: readonly string[] = ['/login', '/api/login', '/robots.txt'];

/**
 * Prefixes that answer without a session: the client bundle, and nothing else.
 *
 * WHAT THIS LEAKS, stated rather than assumed, because "static chunks are
 * public" is a claim about THIS app's chunks and not a general truth. It is
 * CODE: component and function names, the CSS, and `src/state/seed.generated.json`
 * -- the eight-project DEMO dataset, which `src/state/store.ts` imports into the
 * client store and which is therefore in a chunk.
 *
 * AND THE DEMO DATASET WAS NOT QUITE NOTHING, which the first draft of this
 * paragraph called "publishable" and got wrong. One project DESCRIPTION in
 * `db/seed.sql` named the client and sketched the engagement -- present since
 * slice 2, harmless on a laptop, and readable without authenticating the moment
 * it shipped in a chunk behind an allowlisted prefix.
 *
 * The description was scrubbed in `21126d0` and the project renamed from the
 * client's initials to `Governance Roles` in the phase-5 CI work, so what ships
 * in the chunk is now invented throughout: euro figures, project names, role
 * labels. Nothing in it identifies the engagement.
 *
 * THIS SENTENCE USED TO BE WRONG, AND HOW is the part worth keeping. It claimed
 * `git grep -i` for the client returned nothing in tracked source -- while the
 * line beneath it was the only counterexample, naming the initials to explain
 * why they had been left in the seed. The verification behind the claim had been
 * scoped to `db/`, `src/` and `e2e/`; this file is in `server/`. A grep is
 * evidence for the paths you gave it and a claim about the tree is not the same
 * thing. When the rename landed, both halves went stale at once: the residue was
 * gone and the justification for it pointed at e2e selectors that no longer
 * mention it.
 *
 * The reason this mattered enough to fix rather than accept: the bound was
 * Vercel Authentication, which gates static assets too, so the caller was
 * already a Vercel team member -- and a team member is exactly the audience THIS
 * gate exists to separate from the CONTRACT VALUES. Leaning on the outer gate to
 * excuse a leak past the inner one is how both end up trusted for what neither
 * does. The contract values were never here; the client's name should not have
 * been either.
 *
 * The client DATASET is never in a chunk: it reaches the browser as React Server
 * Component props inside the document (app/boot-gate.tsx, `force-dynamic`), and
 * the document is gated -- twice, since app/(cockpit)/layout.tsx re-checks the
 * session itself.
 *
 * They have to be public because `/login` is a real page in this app and Next
 * loads the framework runtime for it. The form itself is plain server-rendered
 * HTML and posts without JavaScript, so the login path does not DEPEND on these
 * -- but a login page whose chunks all 303 fills the console with failures, and
 * a console full of noise is where a real error goes to hide.
 *
 * `/_next/image` IS DELIBERATELY NOT HERE, and it was, for one draft. Next's
 * image optimiser takes a `url` parameter and fetches it server-side, so
 * allowlisting it hands an unauthenticated caller a fetch primitive and a
 * content-type oracle -- answered, on the branch above, with no CSP and no
 * `nosniff` either, because a static asset needs neither. This app ships no
 * `next/image` at all (the favicon is a data URI in app/layout.tsx), so the
 * entry protected nothing and existed only against the day someone added one.
 * A speculative entry in a security allowlist is the wrong kind of foresight:
 * add it back WITH the first `next/image`, when there is something to check it
 * against.
 */
export const PUBLIC_PREFIXES: readonly string[] = ['/_next/static/'];

/**
 * THE ALLOWLIST DOES NOT DEPEND ON THE ENVIRONMENT. Four entries, the same four
 * in development and in production, and that is worth stating because a draft of
 * this file had a fifth.
 *
 * The fifth was a development-only `/_next/` prefix, on the assumption that
 * `next dev`'s hot-reload transport lives under paths that are not
 * `/_next/static/` and that gating them would fill every dev console -- and the
 * e2e run's, whose `consoleErrors` fixture would then fail all sixteen specs for
 * a reason that is not the app. It was keyed on NODE_ENV, which `next build`
 * sets, so it could not have existed in a deployment.
 *
 * IT WAS ALSO UNNECESSARY, which was measured rather than assumed: with the
 * prefix removed, `npm run test:e2e` passes all sixteen specs with a clean
 * console, and a dev server logs `[HMR] connected` and stays connected. The
 * hot-reload channel is a WebSocket UPGRADE, which Next's dev server answers
 * before routing, so the proxy never sees it. So the exemption bought nothing
 * and cost the allowlist its independence from `NODE_ENV` -- which is the one
 * variable whose being wrong would have made the hole real. Deleted.
 */

/** Where an unauthenticated browser is sent. */
export const LOGIN_PATH = '/login';

/** A single trailing slash is the same path. Next normalises `/login/` to `/login`, and this makes that true here too rather than by inheritance. */
function normalise(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

/**
 * The client bundle and the dev transport: public, and answered with no headers
 * added at all.
 *
 * Split out from `isPublicPath` because the two answers differ. A stylesheet or
 * a chunk needs no CSP (a policy on a .js file governs nothing) and no
 * `X-Robots-Tag`; `/login` is a document and needs both. One predicate for
 * "public" with two shapes of response was how the same `startsWith` list ended
 * up written twice.
 */
export function isPublicAsset(pathname: string): boolean {
  const path = normalise(pathname);
  return PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix));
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
 */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(normalise(pathname)) || isPublicAsset(pathname);
}

/** Is this request for an endpoint whose client wants a status code rather than a login page? */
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
 * clickjacking, and `form-action 'self'` means the login form cannot be
 * retargeted at someone else's collector.
 *
 * `'strict-dynamic'` is what makes this work with Next at all: the framework
 * bootstrap loads its chunks by creating script elements, and `'strict-dynamic'`
 * says scripts created by an already-trusted script are trusted. It also makes
 * browsers that understand it IGNORE the `'self'` beside it, which is the
 * intended reading -- `'self'` is there for the ones that do not.
 *
 * THE THREE DIFFERENCES IN DEVELOPMENT, each with a cause:
 *   * `'unsafe-eval'` -- React uses `eval` in development to rebuild server
 *     stacks in the browser. Next's own CSP guide says so.
 *   * `style-src 'unsafe-inline'` -- `next dev` injects stylesheets as inline
 *     `<style>` through the hot-reload client, which arrives without the nonce.
 *     In production there is exactly one external stylesheet (app/globals.css),
 *     so `'self'` plus the nonce covers it.
 *   * no `upgrade-insecure-requests` -- the dev server and the e2e suite are
 *     plain http on 127.0.0.1, and upgrading its subresources to https would
 *     break every one of them.
 *
 * `style-src-attr 'unsafe-inline'` IS IN BOTH, and it is not laziness: React
 * sets `style` ATTRIBUTES (20 sites -- the funding split bars, the boot panel),
 * and a nonce cannot be attached to an attribute. `style-src-attr` is the
 * narrow directive for exactly that, so inline `<style>` ELEMENTS stay
 * nonce-only. Without it the app renders unstyled in the places that matter
 * most, and the CSP would be reverted rather than understood.
 */
export function contentSecurityPolicy(nonce: string, isDev: boolean): string {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' ${isDev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${isDev ? ' ws:' : ''}`,
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

/**
 * The constant security headers, on every response this gate produces.
 *
 * HERE AND NOT IN `next.config.ts`'s `headers()`, deliberately. Config headers
 * are applied by the routing layer to filesystem routes; the responses this file
 * produces ITSELF -- the 303 to the login page and the 401 on `/api/state` -- are
 * the ones an unauthenticated crawler actually receives, and they are the ones
 * that most need `X-Robots-Tag`. One place that always runs beats two places
 * that mostly do, and this one has a test.
 *
 *   * `X-Robots-Tag` -- the header half of the noindex. app/robots.txt is the
 *     other half: a robots.txt is a request not to crawl, and this header is the
 *     instruction not to INDEX what was crawled anyway. Both, because they fail
 *     differently.
 *   * `X-Content-Type-Options: nosniff` -- no MIME sniffing, so a JSON body
 *     cannot be talked into executing.
 *   * `Referrer-Policy: no-referrer` -- the URL of a page in this app names a
 *     client engagement. It does not travel to anything the user clicks through
 *     to.
 *   * `X-Frame-Options: DENY` -- superseded by `frame-ancestors 'none'` and kept
 *     for browsers that only implement the older one.
 *
 * `Strict-Transport-Security` is CONDITIONAL on the request already being
 * https, and that is not caution for its own sake: sending HSTS from
 * http://127.0.0.1 is ignored by browsers today, but pinning `localhost` to
 * https is a foot-gun with a two-year memory if that ever changes. Vercel
 * terminates TLS and forwards `x-forwarded-proto`, so the deployed answer is
 * https and the local one is not.
 */
export function securityHeaders(isHttps: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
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
 * `?next=` for the login form, or `undefined` when there is nothing worth
 * remembering.
 *
 * PATHNAME ONLY, never the query string: a query is not needed to return
 * someone to a view, and this value is round-tripped through a form field, so
 * the less of the original request it carries the less there is to think about.
 *
 * `/` is dropped because it is the default, and non-GET is dropped because
 * "sign in and we will re-POST that for you" is not something this gate is
 * going to promise.
 *
 * AND ONLY A DOCUMENT NAVIGATION IS REMEMBERED, which was found by watching a
 * dev server log rather than by reasoning: the first line it printed was
 * `GET /login?next=%2Ffavicon.ico`. A browser asks for `/favicon.ico`
 * unprompted, that request is gated like any other, and the gate dutifully
 * remembered it -- so signing in landed the user on a 404 instead of the page
 * they asked for. `Sec-Fetch-Dest: document` is exactly the distinction: a
 * favicon is `image`, a prefetch is `empty`, a stylesheet is `style`, and only a
 * real navigation is `document`.
 *
 * ABSENT MEANS ALLOWED, because a client that sends no `Sec-Fetch-*` is not a
 * browser and is not going to be confused by a `?next=` it did not ask for.
 * That also keeps `curl` and the tests working without a carve-out.
 */
function returnTo(request: NextRequest, pathname: string): string | undefined {
  if (request.method !== 'GET') return undefined;
  const dest = request.headers.get('sec-fetch-dest');
  if (dest !== null && dest !== 'document') return undefined;
  const path = normalise(pathname);
  return path === '/' ? undefined : path;
}

/**
 * THE DECISION, and the only function `proxy.ts` calls.
 *
 * `env` and `isDev` are parameters with production defaults, so `gate.test.ts`
 * can run every branch -- including "this deployment has no `AUTH_SECRET`",
 * which is the branch whose regression would be invisible.
 *
 * `isDev` REACHES ONLY THE CSP, and no longer the allowlist: three directives
 * differ in development (see `contentSecurityPolicy`), and which paths are
 * public does not. That is a stronger arrangement than the first draft, where a
 * wrong `NODE_ENV` would have widened the allowlist -- see the note above
 * LOGIN_PATH for what was there and why it went.
 */
export function gate(
  request: NextRequest,
  { env, isDev }: { env?: AuthEnv; isDev?: boolean } = {},
): NextResponse {
  const dev = isDev ?? process.env.NODE_ENV !== 'production';
  const { pathname } = new URL(request.url);

  // The client bundle answers with ONE header added, and not the rest.
  //
  // No CSP: a policy on a `.js` file governs nothing, and it would be a policy
  // whose nonce nothing on that response can use. No `X-Robots-Tag`: a chunk is
  // not a page. But `nosniff` DOES mean something on a chunk -- it is what stops
  // a mistyped response being sniffed as HTML and run in this origin -- and it
  // costs nothing, so the first draft's "a static asset needs neither" was one
  // header too generous. Everything below this line is either a document, an API
  // response, or a refusal.
  if (isPublicAsset(pathname)) {
    const response = NextResponse.next();
    response.headers.set('X-Content-Type-Options', 'nosniff');
    return response;
  }

  const nonce = newNonce();
  const csp = contentSecurityPolicy(nonce, dev);
  const headers = securityHeaders(isHttpsRequest(request));

  if (isPublicPath(pathname)) return pass(request, nonce, csp, headers);

  const auth = readAuthConfig(env);
  if (!auth.ok) {
    // THE ONLY THING THIS FILE LOGS, and it is the one failure a client must
    // never be told about. A misconfigured deployment refuses every request and
    // refuses every login, which from the outside is indistinguishable from a
    // wrong password -- exactly as required -- so the operator's half of that
    // trade has to be here. Same shape as server/state.ts's boot failure: the
    // reason to the server log against a reference, and nothing to the client.
    console.error(`[auth] refusing every request (ref ${failureReference()}): ${auth.problem}`);
    return refuse(request, pathname, nonce, csp, headers);
  }

  // `sessionToken` and NOT `request.cookies`, which is the API a NextRequest
  // hands you. Both checks on this cookie have to read it the same way, and
  // `NextRequest.cookies` decodes the value and keeps the last of a duplicated
  // name where ./require-session.ts's plain-`Request` parser did neither. One
  // parser, in ./session.ts, whose header carries the argument.
  if (verifySession(auth.config, sessionToken(request))) {
    return pass(request, nonce, csp, headers);
  }
  return refuse(request, pathname, nonce, csp, headers);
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
 * Refuse: a 401 for an API client, a redirect to the login page for a browser.
 *
 * NOT THE SAME ANSWER FOR BOTH, and the difference is not cosmetic. A 303 to an
 * HTML page is a lie to `fetch`: `saveToServer` in src/state/persistence.ts
 * would follow it, get HTML, and report whatever `res.ok` said about the login
 * page rather than "you are signed out". A 401 lands in that function's `!res.ok`
 * branch, which keeps the edit and tells the user.
 *
 * 303 rather than 307 for the browser: "the thing you asked for is not here, GET
 * this instead" is exactly what 303 means, and it will not re-issue a POST at
 * the login page. Built with `NextResponse.redirect` rather than a hand-made
 * `Response` because Next's client router recognises its own redirect on a React
 * Server Component request and turns it into a full navigation; a bare
 * `Response` is where that stops working.
 */
function refuse(
  request: NextRequest,
  pathname: string,
  nonce: string,
  csp: string,
  headers: Record<string, string>,
): NextResponse {
  const response = isApiPath(pathname)
    ? NextResponse.json(
        { error: UNAUTHENTICATED_ERROR },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      )
    : NextResponse.redirect(loginUrl(request, pathname), 303);

  response.headers.set('Content-Security-Policy', csp);
  // The nonce is set on the refusal too. The 303 has no body, but Next renders
  // the login page for the request that FOLLOWS it, and that request comes back
  // through `pass` with a nonce of its own -- this one is here so a refusal that
  // ever grows a body cannot grow one the CSP then blocks.
  response.headers.set('x-nonce', nonce);
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

function loginUrl(request: NextRequest, pathname: string): URL {
  const url = new URL(LOGIN_PATH, request.url);
  const next = returnTo(request, pathname);
  if (next !== undefined) url.searchParams.set('next', next);
  return url;
}
