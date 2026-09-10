// `/api/admin/users`, mounted. The logic is server/auth/admin-api.ts.
//
// ONE COLLECTION ROUTE, NO DYNAMIC SEGMENT, AND THE TARGET IN THE BODY. An
// Auth0 `sub` identifies a person, and a URL is the least private part of a
// request -- it reaches every proxy's access log, Vercel's request log and the
// browser's history. db/adminWire.ts carries the argument in full.
//
// ADMIN IS REQUIRED ON EVERY METHOD, INCLUDING THE READ. The list is not
// client data, but it IS the set of people with access to client data, plus
// their email addresses -- which is exactly the reconnaissance a viewer should
// not have. `requireAccess(access, 'admin')` is the first thing every branch
// does, and the fixed refusal sentence means a viewer cannot tell this route
// apart from one that does not exist.
//
// AND IT IS THE THIRD CHECK, not the only one. `server/auth/gate.ts` refuses an
// unauthenticated or non-passkey request to `/api/admin/users` like any other
// path, and `app/admin/layout.tsx` refuses a non-admin browser before the panel
// renders. This one is what holds if either of those is refactored away, which
// is the entire argument for a check inside the handler.

import type { NextRequest } from 'next/server';
import { requireAccess, accessUser } from '../../../../server/auth/access.ts';
import { adminStore, apiAccess } from '../../../../server/auth/guard.ts';
import {
  handleAdminDelete,
  handleAdminList,
  handleAdminPatch,
} from '../../../../server/auth/admin-api.ts';

export const dynamic = 'force-dynamic';

/**
 * The guard both branches share: admin, or a `Response`.
 *
 * RETURNS THE ACTOR ON SUCCESS, because `updated_by` needs it and a boolean
 * would make the call site fetch the session a second time. A union rather
 * than a nullable pair, so there is no shape in which the handler has neither
 * a refusal nor an actor.
 */
async function admin(
  request: NextRequest,
  where: string,
): Promise<{ ok: true; sub: string } | { ok: false; response: Response }> {
  const access = await apiAccess(request, where);
  const refusal = requireAccess(access, 'admin');
  if (refusal !== null) return { ok: false, response: refusal };
  const user = accessUser(access);
  if (user === null) {
    // Unreachable: `requireAccess` returning null means `signed-in`, which
    // carries a user. Refused rather than asserted, because the alternative is
    // a non-null assertion in the one file where a wrong one grants admin.
    return { ok: false, response: new Response(null, { status: 403 }) };
  }
  return { ok: true, sub: user.sub };
}

export async function GET(request: NextRequest): Promise<Response> {
  const actor = await admin(request, 'GET /api/admin/users');
  if (!actor.ok) return actor.response;
  return handleAdminList(adminStore);
}

export async function PATCH(request: NextRequest): Promise<Response> {
  const actor = await admin(request, 'PATCH /api/admin/users');
  if (!actor.ok) return actor.response;
  // `text()` and not `json()`, so a malformed body is db/adminWire.ts's 400
  // rather than an exception this handler would have to turn into one. Same
  // shape db/api.ts uses for the snapshot.
  //
  // `adminStore` IS PASSED, NOT AWAITED, and that is not a style choice. An
  // `await adminStore()` in this argument list is evaluated BEFORE the body is
  // parsed, so every malformed request opened a database connection on its way
  // to a 400 -- while `handleAdminPatch`'s own docblock claimed the opposite.
  // The provider lets the handler decide, which is what db/api.ts does with
  // `stateStore` two files over.
  return handleAdminPatch(adminStore, actor.sub, await request.text());
}

export async function DELETE(request: NextRequest): Promise<Response> {
  const actor = await admin(request, 'DELETE /api/admin/users');
  if (!actor.ok) return actor.response;
  return handleAdminDelete(adminStore, await request.text());
}
