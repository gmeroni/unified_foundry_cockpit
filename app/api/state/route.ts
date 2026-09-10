// `/api/state`, mounted. The logic is db/api.ts; the AUTHORISATION is here.
//
// FOUR LINES OVER db/api.ts, for the reason proxy.ts is a few lines over
// server/auth/gate.ts: a file convention is not a testable unit. Next discovers
// THIS file by its path, so nothing can import it and call it. What it does --
// re-derive the access decision, require a role that depends on the METHOD, and
// only then hand over to the store -- is held still by
// server/auth/access.test.ts and by e2e/authz.spec.ts.
//
// -------------------------------------------------------------------------
// READ IS `viewer`, WRITE IS `editor`, AND THAT SPLIT IS THE POINT
// -------------------------------------------------------------------------
//
// "A viewer gets 403 on PUT, not a hidden button." A UI that hides the save
// affordance is a courtesy; this is the boundary. The two are not alternatives
// and the button is still hidden -- but if the two ever disagree, this is the
// one that decides.
//
// THE METHOD PICKS THE REQUIREMENT BEFORE THE BODY IS READ. `serve` below
// requires the role for the method it was called with, and refuses ahead of
// `handleStateRequest`, so a viewer's PUT never reaches `db/wire.ts`'s parser
// and never reaches the store. e2e/gate.spec.ts already asserts the
// unauthenticated version of that property -- 401 and specifically NOT 400 --
// because a 400 would prove the body had been parsed.
//
// `POST` IS A WRITE. It is exported because db/api.ts answers it, and it lands
// in the same 405-with-an-`Allow`-header path a `DELETE` does -- but it is
// listed with the writes rather than the reads, because the day it stops being
// a 405 it must not be a hole.
//
// `HEAD` IS A READ, and it returns `X-State-Revision`, which is a fact about
// the client dataset -- how many times it has been saved. Not much of one, but
// it is not nothing, and there is no reason for it to be cheaper to reach than
// the body.

import type { NextRequest } from 'next/server';
import { handleStateRequest } from '../../../db/api.ts';
import { requireAccess } from '../../../server/auth/access.ts';
import { apiAccess } from '../../../server/auth/guard.ts';
import type { Requirement } from '../../../db/roles.ts';
import { mayAutoSeed, stateStore } from '../../../server/state.ts';

export const dynamic = 'force-dynamic';

/**
 * What each method costs, as data.
 *
 * A TABLE RATHER THAN AN `if (method === 'PUT')`, so adding a method to the
 * exports below without deciding what it requires is a TypeScript error rather
 * than a method that inherits `viewer`. `Record<..., Requirement>` over a union
 * of the exported methods is what makes the compiler check the exhaustiveness.
 */
const REQUIRED: Record<'GET' | 'HEAD' | 'PUT' | 'POST' | 'DELETE' | 'PATCH', Requirement> = {
  GET: 'viewer',
  HEAD: 'viewer',
  PUT: 'editor',
  POST: 'editor',
  DELETE: 'editor',
  PATCH: 'editor',
};

async function serve(request: NextRequest): Promise<Response> {
  const method = request.method.toUpperCase();
  // An unlisted method cannot reach the store. `db/api.ts` would answer it 405,
  // and it still will -- but it will do so having been required to be an
  // editor, which is the fail-closed direction for a method nobody has thought
  // about yet.
  const required = REQUIRED[method as keyof typeof REQUIRED] ?? 'editor';

  const access = await apiAccess(request, `${method} /api/state`);
  const refusal = requireAccess(access, required);
  // NULL-MEANS-PROCEED, so the guard cannot be forgotten without the types
  // noticing: `refusal` is `Response | null` and the expression below has to
  // handle both.
  return refusal === null
    ? handleStateRequest(stateStore, request, { mayAutoSeed })
    : refusal;
}

export const GET = serve;
export const HEAD = serve;
export const PUT = serve;
export const POST = serve;
export const DELETE = serve;
export const PATCH = serve;
