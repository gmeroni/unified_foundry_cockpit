// /api/state, mounted.
//
// Four exports over db/api.ts, which holds the contract. Everything that was true
// of the Vite plugin's mount is still true: same path, same statuses, same
// headers, same bodies (data/README.md is the spec).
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
// covers, which is also why the fix is not a catch here: this module stays four
// one-line exports over the contract rather than a shim with a redaction policy
// in it that nothing tests.

import { handleStateRequest } from '../../../db/api.ts';
import { stateStore } from '../../../server/state.ts';

export const dynamic = 'force-dynamic';

function serve(request: Request): Promise<Response> {
  return handleStateRequest(stateStore, request);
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
