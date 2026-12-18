// `/api/timelines/quotations?q=` -- the quotation picker's list.
//
//   GET  quotations matching `q` (name, description, WO code), live first   timelines write + cockpit viewer
//
// COMMERCIAL DATA, so BOTH axes are required (plan D12): the Timelines grant
// (picking a quotation is a write-side act: it is how a board gets linked) AND a
// cockpit role of viewer or better. A Timelines-only person, a `pending` one
// among them, is refused with the same 403 as no grant at all. The guard is the
// first thing this does; nothing is read before it.

import type { NextRequest } from 'next/server';
import { failureReference } from '../../../../db/reference.ts';
import { requireModuleAndCockpit, moduleLevelOf } from '../../../../server/auth/module-access.ts';
import { apiAccess, openStore } from '../../../../server/auth/guard.ts';
import { listQuotations } from '../../../../server/timelines/commercial.ts';

export const dynamic = 'force-dynamic';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export async function GET(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/quotations');
  const level = await moduleLevelOf(access, 'timelines', openStore);
  const refusal = requireModuleAndCockpit(access, level, 'write');
  if (refusal !== null) return refusal;
  try {
    const q = request.nextUrl.searchParams.get('q') ?? '';
    return json(200, await listQuotations((await openStore()).db, q));
  } catch (error) {
    const reference = failureReference();
    console.error(`[timelines] GET quotations failed (ref ${reference}):`, error);
    return json(500, { error: 'The server could not complete this request.', reference });
  }
}
