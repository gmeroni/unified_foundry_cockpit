// `/api/timelines/boards/:boardId/baselines/:baselineId` -- one saved baseline.
//
//   GET  `{ baseline, rows: TlBaselineRow[] }`                         timelines read
//
// The baseline must belong to the board in the path and the board must be
// live; anything else is 404. Rows are the stored values of every row that
// was live when it was saved: a container's ghost bar is derived from its
// leaves' baseline rows, as its live bar is.

import type { NextRequest } from 'next/server';
import { readBaselineRows } from '../../../../../../../db/timelines.ts';
import { apiAccess, openStore } from '../../../../../../../server/auth/guard.ts';
import {
  internalError,
  isPathId,
  json,
  timelinesGate,
} from '../../../../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

const NOT_FOUND = (): Response =>
  json(404, {
    error: 'This baseline does not exist or was deleted. Nothing was changed; pick another one.',
  });

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ boardId: string; baselineId: string }> },
): Promise<Response> {
  const access = await apiAccess(
    request,
    'GET /api/timelines/boards/:boardId/baselines/:baselineId',
  );
  const gate = await timelinesGate(access, 'read');
  if (!gate.ok) return gate.response;
  const { boardId, baselineId } = await context.params;
  if (!isPathId(boardId) || !isPathId(baselineId)) return NOT_FOUND();
  try {
    const found = await readBaselineRows((await openStore()).db, boardId, baselineId);
    return found === null ? NOT_FOUND() : json(200, found);
  } catch (error) {
    return internalError('GET baseline', error);
  }
}
