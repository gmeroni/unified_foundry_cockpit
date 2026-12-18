// `/api/timelines/boards/:boardId/ops` -- the only way a board changes.
//
//   POST  `{ opId, baseRev, ops }` -> TlOpResult                       timelines write
//         (link.add / link.remove additionally need cockpit viewer)
//
// ONE BATCH, ONE TRANSACTION (db/timelinesOps.ts applyBoardOps has the whole
// algorithm). A malformed body is a 400 that applied nothing; a well-formed
// batch is always 200, with what applied, what clashed and what was refused
// op by op -- a refusal is an answer about the plan, not an HTTP failure.
//
// LINKING QUOTATIONS IS DECIDED HERE, not trusted from the client: the
// applier is told whether this person's cockpit role is at least viewer
// (plan D12), and refuses link ops with a sentence when it is not.
//
// RETENTION RIDES ON THE WRITE PATH (server/timelines/retention.ts): after a
// batch commits, the purge runs at most once an hour per instance, inline,
// because a background promise does not survive the response on Vercel.

import type { NextRequest } from 'next/server';
import { applyBoardOps } from '../../../../../../db/timelinesOps.ts';
import { parseBoardOpBatch } from '../../../../../../db/timelinesWire.ts';
import { accessUser } from '../../../../../../server/auth/access.ts';
import { adminStore, apiAccess } from '../../../../../../server/auth/guard.ts';
import { canReadCockpit } from '../../../../../../server/auth/module-access.ts';
import {
  NOT_FOUND_BOARD,
  dbError,
  invalidBody,
  isPathId,
  json,
  readJson,
  timelinesGate,
} from '../../../../../../server/timelines/http.ts';
import { maybePurge } from '../../../../../../server/timelines/retention.ts';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ boardId: string }> },
): Promise<Response> {
  const access = await apiAccess(request, 'POST /api/timelines/boards/:boardId/ops');
  const gate = await timelinesGate(access, 'write');
  if (!gate.ok) return gate.response;
  const { boardId } = await context.params;
  if (!isPathId(boardId)) return NOT_FOUND_BOARD();

  const body = await readJson(request);
  if (!body.ok) return body.response;
  const parsed = parseBoardOpBatch(body.value);
  if (!parsed.ok) return invalidBody(parsed.errors);

  try {
    const db = await adminStore();
    const now = new Date();
    const out = await applyBoardOps(db, {
      boardId,
      batch: parsed.value,
      actor: accessUser(access)?.sub ?? null,
      canLinkQuotations: canReadCockpit(access),
      now: now.toISOString(),
    });
    if (out.status === 'not-found') return NOT_FOUND_BOARD();
    if (out.status === 'op-id-reused') {
      return json(409, {
        error:
          'This batch id was already used for another change. Nothing was saved; send the changes again with a new id.',
      });
    }
    await maybePurge(db, now);
    return json(200, out.result);
  } catch (error) {
    return dbError('POST board ops', error);
  }
}
