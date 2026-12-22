// `/api/timelines/boards/:boardId/versions/:versionId` -- what restoring one
// version would do to the live board.
//
//   GET  TlVersionSummary: rows added back, removed and changed (with names),
//        dependency and link differences, board fields that differ    timelines read
//
// A version older than 30 days, or another board's, is 404 like a missing one.

import type { NextRequest } from 'next/server';
import { readBoardPayload } from '../../../../../../../db/timelines.ts';
import {
  NOT_FOUND_VERSION,
  capturePayload,
  readVersion,
  versionSummary,
} from '../../../../../../../db/timelinesVersions.ts';
import { apiAccess, openStore } from '../../../../../../../server/auth/guard.ts';
import {
  NOT_FOUND_BOARD,
  internalError,
  isPathId,
  json,
  timelinesGate,
} from '../../../../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ boardId: string; versionId: string }> },
): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/boards/:boardId/versions/:versionId');
  const gate = await timelinesGate(access, 'read');
  if (!gate.ok) return gate.response;
  const { boardId, versionId } = await context.params;
  if (!isPathId(boardId)) return NOT_FOUND_BOARD();
  if (!isPathId(versionId)) return json(404, { error: NOT_FOUND_VERSION });

  try {
    const { db } = await openStore();
    const live = await readBoardPayload(db, boardId);
    if (live === null) return NOT_FOUND_BOARD();
    const version = await readVersion(db, boardId, versionId, new Date().toISOString());
    if (version === null) return json(404, { error: NOT_FOUND_VERSION });
    return json(200, versionSummary(version.meta, capturePayload(live), version.payload));
  } catch (error) {
    return internalError('GET board version', error);
  }
}
