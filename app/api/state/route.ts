// `/api/state`, mounted. The logic is db/api.ts; the AUTHORISATION is here.
//
// FOUR LINES OVER db/api.ts, for the reason proxy.ts is a few lines over
// server/auth/gate.ts: a file convention is not a testable unit. Next discovers
// THIS file by its path, so nothing can import it and call it. What it does --
// re-derive the access decision, read the caller's page grants, require what
// the METHOD needs, and only then hand over to the store -- is held still by
// server/auth/page-access.test.ts and by e2e/page-access.spec.ts.
//
// -------------------------------------------------------------------------
// READ NEEDS VIEW ON A SNAPSHOT PAGE; WRITE NEEDS EDIT, AND STAYS INSIDE IT
// -------------------------------------------------------------------------
//
// THE SNAPSHOT IS ONE DOCUMENT. View on any Financials page is what lets the
// browser hold it, and the admin page says beside the grid that this means every
// Financials figure. Delivery Monitor does not read it: it has its own feed,
// GET /api/monitor, with no money in it (src/domain/monitor.ts).
//
// A WRITE IS CHECKED TWICE. Here, before the body is read: the caller must hold
// edit on at least one page that owns something in the snapshot, or the PUT
// never reaches db/wire.ts's parser (e2e/gate.spec.ts asserts the
// unauthenticated version of that: 401 and specifically NOT 400). Then in
// db/api.ts, against the stored snapshot: every difference must belong to a
// page the caller may edit. A person with edit on Team cannot change an
// estimate by sending a snapshot that has one. A UI that hides an edit control
// is a courtesy; this is the boundary.
//
// AND EVERY WRITE THAT LANDS IS LOGGED WITH WHO SENT IT. The caller's `sub` goes
// to db/api.ts as `actor`, which logs one structured line per successful write
// (revision, basis, sub, the change in categories). A write that would empty
// the whole dataset is refused there, whoever sends it.
//
// `POST` IS A WRITE. It is exported because db/api.ts answers it as a PUT, and
// it is listed with the writes, because the day it changes it must not be a
// hole. `DELETE` and `PATCH` land in db/api.ts's 405; they cost a write here.
//
// `HEAD` IS A READ, and it returns `X-State-Revision`, which is a fact about
// the client dataset -- how many times it has been saved. Not much of one, but
// there is no reason for it to be cheaper to reach than the body.

import type { NextRequest } from 'next/server';
import { handleStateRequest } from '../../../db/api.ts';
import { readsSnapshot } from '../../../db/pageAccess.ts';
import { apiAccess } from '../../../server/auth/guard.ts';
import { refusal } from '../../../server/auth/page-access.ts';
import { apiGrants } from '../../../server/auth/page-guard.ts';
import { mayAutoSeed, stateStore } from '../../../server/state.ts';
import { editsAnySnapshotPage } from '../../../src/state/pageOwnership.ts';

export const dynamic = 'force-dynamic';

/**
 * What each method needs, as data.
 *
 * A TABLE RATHER THAN AN `if (method === 'PUT')`, so adding a method to the
 * exports below without deciding what it needs is a TypeScript error rather
 * than a method that inherits the read rule.
 */
const NEEDS: Record<'GET' | 'HEAD' | 'PUT' | 'POST' | 'DELETE' | 'PATCH', 'read' | 'write'> = {
  GET: 'read',
  HEAD: 'read',
  PUT: 'write',
  POST: 'write',
  DELETE: 'write',
  PATCH: 'write',
};

async function serve(request: NextRequest): Promise<Response> {
  const method = request.method.toUpperCase();
  const needs = NEEDS[method as keyof typeof NEEDS] ?? 'write';

  const access = await apiAccess(request, `${method} /api/state`);
  // Anonymous, wrong method, revoked, unavailable: refused before any grant is
  // read, with the one sentence.
  if (access.status !== 'signed-in') return refusal(access);
  const gate = await apiGrants(access, `${method} /api/state`);
  if (!gate.ok) return gate.response;
  const { grants } = gate;

  const allowed = needs === 'read' ? readsSnapshot(grants) : editsAnySnapshotPage(grants);
  if (!allowed) return refusal(access);
  // `actor` is who the audit line on a successful write names (db/api.ts
  // `logWrite`): the session's `sub`, re-derived above, never the body's say.
  return handleStateRequest(stateStore, request, {
    mayAutoSeed,
    writeScope: grants,
    actor: access.user.sub,
  });
}

export const GET = serve;
export const HEAD = serve;
export const PUT = serve;
export const POST = serve;
export const DELETE = serve;
export const PATCH = serve;
