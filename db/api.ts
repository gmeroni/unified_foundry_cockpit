// The /api/state HTTP surface, as a Web Fetch handler.
//
//   GET  /api/state   200 + AppState JSON, `X-State-Revision: <n>`
//                     204 when the store is empty (nothing saved yet)
//   HEAD /api/state   200 (204 when empty) + `X-State-Revision`, no body
//   PUT  /api/state   200 { ok, revision } + `X-State-Revision`
//                     409 { error, revision, expected } when `If-Match` is stale
//                     503 { error } + `Retry-After` when the write lock is held
//                     400 on invalid JSON or a constraint violation
//
// The body contract is unchanged from the JSON-file era -- a bare AppState -- so
// the client, engine and views did not have to learn anything new. The revision
// travels in headers instead, which is what lets a stale write be refused
// without changing the snapshot's shape. data/README.md documents it.
//
// 409 AND 503 ARE NOT INTERCHANGEABLE, and the difference is a lost edit rather
// than a nicer status code. They are both "your write did not land", but they
// tell the client OPPOSITE things about its own data -- see the PUT handler.
//
// WHY FETCH AND NOT CONNECT. Until Phase 2 this was a `(req, res, next)`
// middleware, because a Vite plugin was the only place it could mount. Vercel
// runs no Vite plugin, and an App Router route handler is handed a `Request` and
// answers with a `Response`. Both are Node globals from 18 on, not a Next.js
// invention -- so db/ stays framework-agnostic, still runs under bare
// `node db/api.ts`, and app/api/state/route.ts is four one-line exports over
// this file rather than a shim anyone has to trust separately.

import { isLockUnavailableError } from './locks.ts';
import { isStaleRevisionError, type StateStore } from './store.ts';
import type { AppState } from '../src/domain/types.ts';

export const ROUTE = '/api/state';
export const REVISION_HEADER = 'x-state-revision';
const MAX_BODY = 25 * 1024 * 1024; // 25 MB guard against runaway bodies

/**
 * EXACTLY the store methods this handler calls -- which is what it takes, rather
 * than the whole `StateStore`.
 *
 * Every `StateStore` satisfies it, so `app/api/state/route.ts` is unchanged. What
 * it buys is in the tests: db/api.test.ts has to stand in a store that refuses a
 * write, and until now that meant `as unknown as StateStore`, which turns type
 * checking OFF -- a stub whose `read()` returned a number compiled, and the day
 * `handle()` reached for a fifth method the stub would have called `undefined`.
 * The connect-era version of this file named that gap and deferred the fix
 * "because db/api.ts is being re-mounted as a Next.js route handler right now".
 * It has been; this is the fix.
 *
 * Deliberately structural rather than a class: `db/` has no interest in whose
 * store it is, only in what it can be asked. Phase 3 puts a validating,
 * authenticated wrapper in front of the same four calls.
 */
export type StateStoreSurface = Pick<StateStore, 'has' | 'read' | 'revision' | 'write'>;

/**
 * `Retry-After` on the 503, in seconds.
 *
 * SIZED FOR THE CASE THAT ACTUALLY CLEARS. A lock still held after
 * db/locks.ts's whole WRITE_LOCK_TIMEOUT_MS is held by one of two things, and
 * only one of them is worth waiting for:
 *   * something SLOW but progressing -- a cold start seeding a fresh PGlite
 *     database holds WRITE_LOCK for the length of db/seed.sql, which is seconds,
 *     and `StateStore.bootstrap` shares that key with writers on purpose. Two
 *     seconds is about the length of that window, so a retry lands after it;
 *   * something STALLED, where no hint helps. Retrying at 2s, 20s or 200s all
 *     find the lock still held, because nothing in this store bounds a HOLDER --
 *     that needs `idle_in_transaction_session_timeout` on the connection, which
 *     db/locks.ts records as the follow-up. Pretending a cleverer number fixes
 *     this case would be the wrong lesson to leave here.
 *
 * NOTHING READS IT YET. `saveToServer` in src/state/persistence.ts treats every
 * non-2xx alike: it reports `save-failed`, keeps the local snapshot, and sends
 * it again on the NEXT store change. So a user who stops editing after a 503 is
 * left with only the localStorage copy current until they touch something. That
 * is a gap in the client, not in this header -- one bounded retry in
 * `queueSave`, honouring this value, closes it.
 */
export const RETRY_AFTER_SECONDS = 2;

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
async function handle(store: StateStoreSurface, request: Request): Promise<Response> {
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
      if (isLockUnavailableError(e)) {
        // A write that never got the lock. NOT 409, and this is the whole reason
        // it has its own error type: `saveToServer` in src/state/persistence.ts
        // answers 409 by calling `adoptServerState('conflict')`, which REPLACES
        // the local snapshot with the server's -- correct when someone else
        // genuinely committed newer work, catastrophic here, where nobody
        // committed anything and the only copy of this edit is the one we would
        // be discarding. 503 lands in that function's `!res.ok` branch instead:
        // the edit stays in the store and the user is told. (What that branch
        // does NOT do is retry on its own -- see RETRY_AFTER_SECONDS above.)
        //
        // `e.message` and nothing else. The driver's own error -- the real
        // SQLSTATE and, for a stall inside the write, the real relation name --
        // is on `e.cause`, which stays server-side: it is what an operator wants
        // and exactly what a client has no business seeing.
        //
        // No `X-State-Revision`. Reading it would be another query on a path
        // that exists to fail FAST, and the client's non-2xx branch does not
        // look at the header -- it has nothing to adopt, because the revision it
        // holds is still current.
        //
        // AND, LIKE THE 409 ABOVE, A NAME CHECK RATHER THAN `instanceof`. This
        // is the collision the two branches could not each see: the 503 arrived
        // on a branch with one module graph, and the duplicated-graph fix landed
        // on a branch with no 503. db/locks.ts is reached through both graphs
        // exactly as db/store.ts is, so a contended write raised through the
        // Server Component's copy would have failed `instanceof` here and fallen
        // into the 400 below -- "your snapshot violates the schema", about data
        // that is fine, with no Retry-After and no way for the client to tell a
        // stall from bad input. Same defect, same fix, one layer down.
        //
        // Built here rather than through `jsonResponse`, whose optional third
        // argument is the revision: widening it to take arbitrary headers for
        // one caller would make "this response deliberately carries no
        // revision" an omitted argument instead of something you can read.
        return new Response(
          JSON.stringify({ error: e.message, retryAfterSeconds: RETRY_AFTER_SECONDS }),
          {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'Cache-Control': 'no-store',
              'Retry-After': String(RETRY_AFTER_SECONDS),
            },
          },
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
export async function handleStateRequest(
  store: StateStoreSurface,
  request: Request,
): Promise<Response> {
  try {
    return await handle(store, request);
  } catch (e) {
    console.error(`[state] ${request.method} ${ROUTE} failed`, e);
    return jsonResponse(500, { error: e instanceof Error ? e.message : String(e) });
  }
}
