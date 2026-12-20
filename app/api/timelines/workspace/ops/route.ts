// `/api/timelines/workspace/ops` -- changes to people, areas, budget groups and
// settings.
//
//   POST  `{ opId, baseRev, ops }` -> TlOpResult                       timelines write
//         (settings.update additionally needs the admin role)
//
// Same envelope and rules as the board ops route; the applier is
// db/timelinesOps.ts applyWorkspaceOps. Deleting a person rewrites owners on
// every board, and each touched board gets its own rev and feed entries, so
// open tabs see it on their next poll. The admin check for settings is decided
// here from the session and passed in, never read from the body.

import type { NextRequest } from 'next/server';
import { applyWorkspaceOps } from '../../../../../db/timelinesOps.ts';
import { parseWorkspaceOpBatch } from '../../../../../db/timelinesWire.ts';
import { accessUser } from '../../../../../server/auth/access.ts';
import { adminStore, apiAccess } from '../../../../../server/auth/guard.ts';
import { isAdminAccess } from '../../../../../server/auth/module-access.ts';
import {
  dbError,
  invalidBody,
  json,
  readJson,
  timelinesGate,
} from '../../../../../server/timelines/http.ts';
import { maybePurge } from '../../../../../server/timelines/retention.ts';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'POST /api/timelines/workspace/ops');
  const gate = await timelinesGate(access, 'write');
  if (!gate.ok) return gate.response;

  const body = await readJson(request);
  if (!body.ok) return body.response;
  const parsed = parseWorkspaceOpBatch(body.value);
  if (!parsed.ok) return invalidBody(parsed.errors);

  try {
    const db = await adminStore();
    const now = new Date();
    const out = await applyWorkspaceOps(db, {
      batch: parsed.value,
      actor: accessUser(access)?.sub ?? null,
      isAdmin: isAdminAccess(access),
      now: now.toISOString(),
    });
    if (out.status === 'not-found') {
      return json(503, {
        error:
          'The Project Planning workspace is not set up yet. Nothing was saved; try again shortly.',
      });
    }
    if (out.status === 'op-id-reused') {
      return json(409, {
        error:
          'This batch id was already used for another change. Nothing was saved; send the changes again with a new id.',
      });
    }
    await maybePurge(db, now);
    return json(200, out.result);
  } catch (error) {
    return dbError('POST workspace ops', error);
  }
}
