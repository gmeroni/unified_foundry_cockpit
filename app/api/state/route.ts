// /api/state, mounted.
//
// Four exports over db/api.ts, which holds the contract, behind one auth check.
// Everything that was true of the Vite plugin's mount is still true: same path,
// same statuses, same headers, same bodies (data/README.md is the spec).
//
// THE AUTH CHECK IS THE SECOND ONE, and it is here rather than in db/api.ts on
// purpose. `proxy.ts` already refuses this path without a session; this endpoint
// re-verifies the cookie itself, because it returns 23 client projects with euro
// contract values and 15 named people in one response, and a matcher or a
// route-group refactor should not be all that stands in front of that. Next's
// own proxy documentation says so in as many words. server/auth/require-session.ts
// carries the argument, including why it shares only the VERIFIER with the gate
// and imports nothing else from it.
//
// AND IT IS NOT IN db/api.ts, which stays framework-agnostic: a `Request` in, a
// `Response` out, runs under bare `node db/api.ts`, and knows nothing about
// cookies or environment variables. Auth is a property of the surface the
// contract is mounted on, not of the contract.
//
// `?? ` AND NOT AN `if`. `requireSession` answers `null` for "proceed", so the
// composition below is a single expression in which forgetting the guard is a
// type error rather than a missing branch.
//
// HEAD is exported explicitly rather than left to Next's GET fallback. A tab asks
// "has anyone written since revision N?" on every focus, and the fallback would
// assemble the whole snapshot -- fourteen SELECTs and a JSON encode -- only to
// throw the body away. db/api.ts answers it from `meta` alone.
//
// `force-dynamic` because the store is the source of truth for a shared editor:
// there is no version of this route whose answer may be reused.
//
// Relative imports, not `@/`: that alias means `src/`, and neither db/ nor
// server/ is part of the browser tree.
//
// `stateStore` IS PASSED, NOT AWAITED, and that one character is a bug fix. This
// used to read `handleStateRequest(await stateStore(), request)`, which put the
// open OUTSIDE the handler's only catch: an unreachable host, a bad connection
// option, a contended MIGRATION_LOCK or the empty-configured-database refusal
// propagated to Next, which rethrows and answers its own opaque 500 -- no log
// line, no `Retry-After`, no remedy, none of the contract db/api.ts documents.
// Handing over the provider makes the open one of the failures that file's catch
// covers, which is also why the fix is not a catch here: this module stays a
// composition of two contracts rather than a shim with a redaction policy in it
// that nothing tests.
//
// `mayAutoSeed` COMES FROM server/state.ts, not from a second read of
// `DATABASE_URL`. It is the same constant `readBootSnapshot` passes to
// `bootSnapshot`, so the page and this endpoint cannot disagree about whether an
// empty store may be filled by a client -- which is exactly the disagreement
// that let a warm process answer GET 204 where a cold one answered 503.

import { handleStateRequest } from '../../../db/api.ts';
import { requireSession } from '../../../server/auth/require-session.ts';
import { mayAutoSeed, stateStore } from '../../../server/state.ts';

export const dynamic = 'force-dynamic';

function serve(request: Request): Promise<Response> {
  const refusal = requireSession(request);
  return refusal === null
    ? handleStateRequest(stateStore, request, { mayAutoSeed })
    : Promise.resolve(refusal);
}

export const GET = serve;
export const HEAD = serve;
export const PUT = serve;
export const POST = serve;

// Not implemented, and exported anyway. Next answers 405 for a verb this module
// does not export, but without an `Allow` header; db/api.ts sends one. OPTIONS is
// deliberately left to Next, whose 204 + Allow is the right answer to a preflight
// and better than a 405.
export const DELETE = serve;
export const PATCH = serve;
