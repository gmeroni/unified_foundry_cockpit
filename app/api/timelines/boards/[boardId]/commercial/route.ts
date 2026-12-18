// `/api/timelines/boards/:boardId/commercial` -- what a board's linked
// quotations are worth and how fast they are burning (plan section 5).
//
//   GET  the TlCommercial payload                 timelines read + cockpit viewer
//
// COMMERCIAL DATA, so BOTH axes are required (plan D12): a Timelines grant of at
// least read AND a cockpit role of viewer or better. A Timelines-only person,
// `pending` included, is refused with the one refusal body, and the guard runs
// before the store is asked anything about the board, so a refused caller cannot
// tell a missing board from a missing right. An unknown board is 404.
//
// `params` is a Promise in Next 16: awaited, never read directly.

import type { NextRequest } from 'next/server';
import { failureReference } from '../../../../../../db/reference.ts';
import {
  moduleLevelOf,
  requireModuleAndCockpit,
} from '../../../../../../server/auth/module-access.ts';
import { apiAccess, openStore } from '../../../../../../server/auth/guard.ts';
import { loadCommercial } from '../../../../../../server/timelines/commercial.ts';

export const dynamic = 'force-dynamic';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ boardId: string }> },
): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/boards/:boardId/commercial');
  const level = await moduleLevelOf(access, 'timelines', openStore);
  const refusal = requireModuleAndCockpit(access, level, 'read');
  if (refusal !== null) return refusal;
  const { boardId } = await context.params;
  try {
    const commercial = await loadCommercial((await openStore()).db, boardId);
    if (commercial === null) return json(404, { error: 'Board not found.' });
    return json(200, commercial);
  } catch (error) {
    const reference = failureReference();
    console.error(`[timelines] GET commercial failed (ref ${reference}):`, error);
    return json(500, { error: 'The server could not complete this request.', reference });
  }
}
