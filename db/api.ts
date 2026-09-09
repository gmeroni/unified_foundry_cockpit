// The /api/state HTTP surface, as a Web Fetch handler.
//
//   GET  /api/state   200 + AppState JSON, `X-State-Revision: <n>`
//                     204 when the store is empty (nothing saved yet)
//   HEAD /api/state   200 (204 when empty) + `X-State-Revision`, no body
//   PUT  /api/state   200 { ok, revision } + `X-State-Revision`
//                     409 { error, revision, expected } when `If-Match` is stale
//                     400 on invalid JSON or a constraint violation
//
// The body contract is unchanged from the JSON-file era -- a bare AppState -- so
// the client, engine and views did not have to learn anything new. The revision
// travels in headers instead, which is what lets a stale write be refused
// without changing the snapshot's shape. data/README.md documents it.
//
// WHY FETCH AND NOT CONNECT. Until Phase 2 this was a `(req, res, next)`
// middleware, because a Vite plugin was the only place it could mount. Vercel
// runs no Vite plugin, and an App Router route handler is handed a `Request` and
// answers with a `Response`. Both are Node globals from 18 on, not a Next.js
// invention -- so db/ stays framework-agnostic, still runs under bare
// `node db/api.ts`, and app/api/state/route.ts is four one-line exports over
// this file rather than a shim anyone has to trust separately.

import { isStaleRevisionError, type StateStore } from './store.ts';
import type { AppState } from '../src/domain/types.ts';

export const ROUTE = '/api/state';
export const REVISION_HEADER = 'x-state-revision';
const MAX_BODY = 25 * 1024 * 1024; // 25 MB guard against runaway bodies

function jsonResponse(status: number, body: unknown, revision?: number): Response {
  const headers = new Headers({
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  if (revision !== undefined) headers.set('X-State-Revision', String(revision));
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
}

/** `If-Match: 12` -> 12. Absent or unparseable -> undefined (an unconditional write). */
function ifMatch(request: Request): number | undefined {
  const value = request.headers.get('if-match');
  if (value === null || value === '*') return undefined;
  const n = Number(value.replace(/"/g, ''));
  return Number.isInteger(n) && n >= 0 ? n : undefined;
}

/**
 * The request body as UTF-8, with the same size guard the stream reader had.
 *
 * `Content-Length` is the only cheap way to refuse an oversized body before
 * buffering it; a chunked request has none, and then the platform's own limit is
 * what stops it. Throwing rather than answering 413 keeps the outcome identical
 * to the connect version, which let the error reach the one catch below.
 */
async function readBody(request: Request): Promise<string> {
  const declared = Number(request.headers.get('content-length') ?? Number.NaN);
  if (Number.isFinite(declared) && declared > MAX_BODY) throw new Error('request body too large');
  return request.text();
}

/**
 * The handler proper. Async because the store is: every method is a query
 * against a database that may be on the other side of a network. Nothing about
 * the contract changed when the store stopped being a local file, and nothing
 * changed when the transport stopped being connect.
 */
async function handle(store: StateStore, request: Request): Promise<Response> {
  // HEAD is how a tab asks "has anyone written since revision N?" on every
  // focus. Answer from `meta` alone -- assembling the whole snapshot to throw
  // the body away would make the cheap poll the expensive one.
  if (request.method === 'HEAD') {
    const [present, revision] = await Promise.all([store.has(), store.revision()]);
    return new Response(null, {
      status: present ? 200 : 204,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-State-Revision': String(revision),
      },
    });
  }

  if (request.method === 'GET') {
    if (!(await store.has())) {
      return new Response(null, {
        status: 204,
        headers: { 'X-State-Revision': String(await store.revision()) },
      });
    }
    const { data, revision } = await store.read();
    return jsonResponse(200, JSON.stringify(data), revision);
  }

  if (request.method === 'PUT' || request.method === 'POST') {
    const body = await readBody(request);
    let parsed: AppState;
    try {
      parsed = JSON.parse(body) as AppState;
    } catch {
      return jsonResponse(400, { error: 'invalid JSON' }, await store.revision());
    }
    try {
      const revision = await store.write(parsed, ifMatch(request));
      return jsonResponse(200, { ok: true, revision }, revision);
    } catch (e) {
      // isStaleRevisionError, not `instanceof`: Next gives Server Components and
      // Route Handlers separate module graphs, so db/store.ts exists twice and
      // an error raised through one copy is not an instance of the other's
      // class. See the note on the guard in db/store.ts.
      if (isStaleRevisionError(e)) {
        // Another tab (or browser) committed first. The client refetches
        // and re-applies rather than clobbering that write.
        return jsonResponse(
          409,
          { error: e.message, revision: e.actual, expected: e.expected },
          e.actual,
        );
      }
      // A constraint violation lands here: an unknown funding source, a
      // negative FTE, an estimate pointing at a row that is not there.
      // The transaction has already rolled back -- the store is untouched.
      return jsonResponse(
        400,
        { error: e instanceof Error ? e.message : String(e) },
        await store.revision(),
      );
    }
  }

  // Reached for DELETE and PATCH, which app/api/state/route.ts exports for this
  // one purpose: Next's own 405 carries no `Allow` header, and the header is
  // part of the contract.
  return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD, PUT, POST' } });
}

/**
 * One catch for the whole handler, so a failure anywhere becomes a 500 with a
 * message rather than an unhandled rejection the framework renders its own way.
 *
 * It now LOGS as well as answering. A 500 here is by definition something the
 * handler did not anticipate, and until this line the only record of one was the
 * response body — which is fine on localhost and useless once the server is
 * somewhere you cannot attach a debugger to.
 *
 * The body still carries the message. It is deliberately NOT redacted the way
 * the boot error is: that one renders into a page body, this one answers a fetch
 * the app makes about a write it just attempted, and the 400 beside it returns
 * constraint text by design because the client's own payload caused it. Whether
 * an internet-facing 500 should say this much is Phase 3's question — it owns
 * the API edge and gets the security review.
 */
export async function handleStateRequest(store: StateStore, request: Request): Promise<Response> {
  try {
    return await handle(store, request);
  } catch (e) {
    console.error(`[state] ${request.method} ${ROUTE} failed`, e);
    return jsonResponse(500, { error: e instanceof Error ? e.message : String(e) });
  }
}
