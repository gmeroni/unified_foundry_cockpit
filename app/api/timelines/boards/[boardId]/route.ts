// `/api/timelines/boards/:boardId` -- one board, whole.
//
//   GET  TlBoardPayload: the board, its live rows, links between them,
//        baseline names, quotation links and the rev to poll from    timelines read
//
// A missing or soft-deleted board is 404, and so is an id that is not shaped
// like one (no query is run for it). `params` is a Promise in Next 16: awaited,
// never read directly.

import type { NextRequest } from 'next/server';
import { readBoardPayload } from '../../../../../db/timelines.ts';
import { apiAccess, openStore } from '../../../../../server/auth/guard.ts';
import {
  NOT_FOUND_BOARD,
  internalError,
  isPathId,
  json,
  timelinesGate,
} from '../../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ boardId: string }> },
): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/boards/:boardId');
  const gate = await timelinesGate(access, 'read');
  if (!gate.ok) return gate.response;
  const { boardId } = await context.params;
  if (!isPathId(boardId)) return NOT_FOUND_BOARD();
  try {
    const payload = await readBoardPayload((await openStore()).db, boardId);
    return payload === null ? NOT_FOUND_BOARD() : json(200, payload);
  } catch (error) {
    return internalError('GET board', error);
  }
}
