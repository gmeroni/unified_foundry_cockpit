// `/api/timelines/boards/:boardId/versions` -- the board's time machine list.
//
//   GET  `{ versions: TlBoardVersionMeta[] }`, newest first, last 30 days,
//        no payloads                                                  timelines read
//
// Versions are taken by the op applier as each editing session begins
// (db/timelinesVersions.ts). A View grant may browse them; restoring needs Edit
// (./[versionId]/restore). A missing or deleted board is 404.

import type { NextRequest } from 'next/server';
import { readBoard } from '../../../../../../db/timelines.ts';
import { listVersions } from '../../../../../../db/timelinesVersions.ts';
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
  const access = await apiAccess(request, 'GET /api/timelines/boards/:boardId/versions');
  const gate = await timelinesGate(access, 'read');
  if (!gate.ok) return gate.response;
  const { boardId } = await context.params;
  if (!isPathId(boardId)) return NOT_FOUND_BOARD();

  try {
    const { db } = await openStore();
    if ((await readBoard(db, boardId)) === null) return NOT_FOUND_BOARD();
    return json(200, { versions: await listVersions(db, boardId, new Date().toISOString()) });
  } catch (error) {
    return internalError('GET board versions', error);
  }
}
