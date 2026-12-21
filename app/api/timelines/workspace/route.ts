// `/api/timelines/workspace` -- the people, areas, budget groups and settings
// every board shares.
//
//   GET  TlWorkspacePayload, with `wrev` to poll /workspace/changes from   timelines read
//
// People are names only (plan D14): no email, no Auth0 sub.

import type { NextRequest } from 'next/server';
import { readWorkspace } from '../../../../db/timelines.ts';
import { apiAccess, openStore } from '../../../../server/auth/guard.ts';
import { internalError, json, timelinesGate } from '../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/workspace');
  const gate = await timelinesGate(access, 'workspace-read');
  if (!gate.ok) return gate.response;
  try {
    return json(200, await readWorkspace((await openStore()).db));
  } catch (error) {
    return internalError('GET workspace', error);
  }
}
