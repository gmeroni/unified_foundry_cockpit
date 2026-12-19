// `/api/timelines/boards/:boardId/changes?since=<rev>` -- the poll.
//
//   GET  TlChangesResponse: every change after `since`, in rev order, or
//        `reset: true` when the retained feed cannot prove it is complete   timelines read
//
// A SOFT-DELETED BOARD STILL ANSWERS, so a tab left open on it receives the
// board.delete change and shows its banner; only a board that no longer exists
// at all is 404. `since` must be a non-negative integer (400 otherwise).

import type { NextRequest } from 'next/server';
import { readChanges } from '../../../../../../db/timelines.ts';
import { apiAccess, openStore } from '../../../../../../server/auth/guard.ts';
import {
  NOT_FOUND_BOARD,
  internalError,
  isPathId,
  json,
  sinceParam,
  timelinesGate,
} from '../../../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ boardId: string }> },
): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/boards/:boardId/changes');
  const gate = await timelinesGate(access, 'read');
  if (!gate.ok) return gate.response;
  const { boardId } = await context.params;
  if (!isPathId(boardId)) return NOT_FOUND_BOARD();
  const since = sinceParam(new URL(request.url));
  if (since === null) {
    return json(400, { error: '`since` must be the last rev you saw, a whole number from 0.' });
  }
  try {
    const feed = await readChanges((await openStore()).db, 'board', boardId, since);
    return feed === null ? NOT_FOUND_BOARD() : json(200, feed);
  } catch (error) {
    return internalError('GET board changes', error);
  }
}
