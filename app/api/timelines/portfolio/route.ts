// `/api/timelines/portfolio` -- every live board in one timeline.
//
//   GET  `{ boards, rows, deps }`: light rows (no tags, no DevOps fields, no
//        effort) of every live board, and the links between them       timelines read
//
// Read-only and deliberately thin: the portfolio view derives each board's
// summary bar with the engine, client-side, from these rows.

import type { NextRequest } from 'next/server';
import { readPortfolio } from '../../../../db/timelines.ts';
import { apiAccess, openStore } from '../../../../server/auth/guard.ts';
import { internalError, json, timelinesGate } from '../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/portfolio');
  const gate = await timelinesGate(access, 'read');
  if (!gate.ok) return gate.response;
  try {
    return json(200, await readPortfolio((await openStore()).db));
  } catch (error) {
    return internalError('GET portfolio', error);
  }
}
