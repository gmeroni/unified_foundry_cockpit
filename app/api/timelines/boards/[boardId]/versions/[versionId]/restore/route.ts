// `/api/timelines/boards/:boardId/versions/:versionId/restore` -- put the board
// back to a version.
//
//   POST `{ opId }` -> TlRestoreResult                               timelines write
//        (quotation links additionally need cockpit viewer, as for ops)
//
// THE RESTORE IS ONE ORDINARY BATCH (db/timelinesRestore.ts): one rev, every
// change in the feed and in Activity, the applier's rules intact. What the
// applier refused comes back in `refused` with its sentence; that is a 200, an
// answer about the plan, not an HTTP failure.
//
// IDEMPOTENT BY opId: a retry gets the stored answer. An archived board is 409
// with the applier's own sentence; a missing or deleted board, or a version
// older than 30 days or of another board, is 404.
//
// RETENTION RIDES ON THE WRITE PATH, as after an ops batch
// (server/timelines/retention.ts).

import type { NextRequest } from 'next/server';
import { readsSnapshot } from '../../../../../../../../db/pageAccess.ts';
import { SAY } from '../../../../../../../../db/timelinesOps.ts';
import { restoreBoardVersion } from '../../../../../../../../db/timelinesRestore.ts';
import { NOT_FOUND_VERSION } from '../../../../../../../../db/timelinesVersions.ts';
import { ID_RE } from '../../../../../../../../db/timelinesWire.ts';
import { accessUser } from '../../../../../../../../server/auth/access.ts';
import { adminStore, apiAccess } from '../../../../../../../../server/auth/guard.ts';
import {
  NOT_FOUND_BOARD,
  dbError,
  invalidBody,
  isPathId,
  json,
  readJson,
  timelinesGate,
} from '../../../../../../../../server/timelines/http.ts';
import { maybePurge } from '../../../../../../../../server/timelines/retention.ts';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ boardId: string; versionId: string }> },
): Promise<Response> {
  const access = await apiAccess(
    request,
    'POST /api/timelines/boards/:boardId/versions/:versionId/restore',
  );
  const gate = await timelinesGate(access, 'write');
  if (!gate.ok) return gate.response;
  const { boardId, versionId } = await context.params;
  if (!isPathId(boardId)) return NOT_FOUND_BOARD();
  if (!isPathId(versionId)) return json(404, { error: NOT_FOUND_VERSION });

  const body = await readJson(request);
  if (!body.ok) return body.response;
  const raw = body.value as { opId?: unknown } | null;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return invalidBody(['body: must be an object `{ opId }`']);
  }
  if (typeof raw.opId !== 'string' || !ID_RE.test(raw.opId)) {
    return invalidBody(['opId: must be 8-40 characters of A-Z a-z 0-9 _ -']);
  }
  const extra = Object.keys(raw).filter((k) => k !== 'opId');
  if (extra.length > 0) return invalidBody(extra.map((k) => `${k}: unknown field`));

  try {
    const db = await adminStore();
    const now = new Date();
    const out = await restoreBoardVersion(db, {
      boardId,
      versionId,
      opId: raw.opId,
      actor: accessUser(access)?.sub ?? null,
      canLinkQuotations: readsSnapshot(gate.grants),
      now: now.toISOString(),
    });
    if (out.status === 'not-found') {
      return json(404, { error: NOT_FOUND_VERSION });
    }
    if (out.status === 'archived') return json(409, { error: SAY.boardArchived });
    if (out.status === 'op-id-reused') {
      return json(409, {
        error:
          'This request id was already used for another change. Nothing was saved; try the restore again.',
      });
    }
    await maybePurge(db, now);
    return json(200, out.result);
  } catch (error) {
    return dbError('POST board version restore', error);
  }
}
