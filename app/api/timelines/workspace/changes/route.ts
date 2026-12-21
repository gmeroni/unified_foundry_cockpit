// `/api/timelines/workspace/changes?since=<wrev>` -- the workspace poll.
//
//   GET  TlChangesResponse for people, areas, budget groups and settings   timelines read
//
// Same contract as the board feed: changes in rev order, or `reset: true` when
// `since` is older than the retained feed (refetch /workspace).

import type { NextRequest } from 'next/server';
import { readChanges } from '../../../../../db/timelines.ts';
import { apiAccess, openStore } from '../../../../../server/auth/guard.ts';
import {
  internalError,
  json,
  sinceParam,
  timelinesGate,
} from '../../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/workspace/changes');
  const gate = await timelinesGate(access, 'workspace-read');
  if (!gate.ok) return gate.response;
  const since = sinceParam(new URL(request.url));
  if (since === null) {
    return json(400, { error: '`since` must be the last rev you saw, a whole number from 0.' });
  }
  try {
    const feed = await readChanges((await openStore()).db, 'workspace', 'default', since);
    return json(200, feed ?? { rev: 0, changes: [], reset: true });
  } catch (error) {
    return internalError('GET workspace changes', error);
  }
}
