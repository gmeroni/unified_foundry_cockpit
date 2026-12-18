// `/api/timelines/boards/:boardId/activity?day=&row=&cursor=` -- the board's
// change log for people to read.
//
//   GET  `{ entries: TlActivityEntry[], nextCursor }`, newest first, 100 a page,
//        optionally one day (workspace time zone) or one row             timelines read
//
// ACTOR NAMES ARE RESOLVED AT READ TIME and never carry an address
// (db/timelines.ts readActivity). A malformed filter is a 400 naming the
// parameter; a missing or deleted board is 404.

import type { NextRequest } from 'next/server';
import { parseCursor, readActivity, readBoard } from '../../../../../../db/timelines.ts';
import { isPlanDate } from '../../../../../../db/timelinesWire.ts';
import { apiAccess, openStore } from '../../../../../../server/auth/guard.ts';
import {
  NOT_FOUND_BOARD,
  internalError,
  isPathId,
  json,
  timelinesGate,
} from '../../../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ boardId: string }> },
): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/boards/:boardId/activity');
  const gate = await timelinesGate(access, 'read');
  if (!gate.ok) return gate.response;
  const { boardId } = await context.params;
  if (!isPathId(boardId)) return NOT_FOUND_BOARD();

  const params = new URL(request.url).searchParams;
  const day = params.get('day') ?? undefined;
  const rowId = params.get('row') ?? undefined;
  const cursor = params.get('cursor') ?? undefined;
  if (day !== undefined && !isPlanDate(day)) {
    return json(400, { error: '`day` must be a date YYYY-MM-DD.' });
  }
  if (rowId !== undefined && !isPathId(rowId)) {
    return json(400, { error: '`row` must be a row id.' });
  }
  if (cursor !== undefined && parseCursor(cursor) === null) {
    return json(400, { error: '`cursor` must be the nextCursor of the previous page.' });
  }

  try {
    const { db } = await openStore();
    if ((await readBoard(db, boardId)) === null) return NOT_FOUND_BOARD();
    return json(200, await readActivity(db, boardId, { day, rowId, cursor }));
  } catch (error) {
    return internalError('GET board activity', error);
  }
}
