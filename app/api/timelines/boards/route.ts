// `/api/timelines/boards` -- the home list and board creation.
//
//   GET   `{ boards: TlBoardSummary[] }`, live boards in list order       timelines read
//   POST  `{ opId, name, from? }` -> 201 `{ board }` (200 on a replay)      timelines write
//
// THE GUARD RUNS BEFORE ANYTHING ELSE, as in every Timelines handler: the
// access decision, then the module level (server/timelines/http.ts), and only
// then the body. A reader's POST is a 403 having read nothing.
//
// CREATE IS IDEMPOTENT BY opId (db/timelinesOps.ts createBoard), so a client
// that lost the response can resend the same body and get the same board.
// `from` duplicates a live board (`from.reset` clears dates, owners, progress on the
// copy); a missing source is 404.

import type { NextRequest } from 'next/server';
import { parseBoardCreate } from '../../../../db/timelinesWire.ts';
import { createBoard } from '../../../../db/timelinesOps.ts';
import { accessUser } from '../../../../server/auth/access.ts';
import { adminStore, apiAccess, openStore } from '../../../../server/auth/guard.ts';
import {
  dbError,
  internalError,
  invalidBody,
  json,
  readJson,
  timelinesGate,
} from '../../../../server/timelines/http.ts';
import { listBoardSummaries } from '../../../../server/timelines/summary.ts';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/boards');
  const gate = await timelinesGate(access, 'read');
  if (!gate.ok) return gate.response;
  try {
    return json(200, { boards: await listBoardSummaries((await openStore()).db) });
  } catch (error) {
    return internalError('GET boards', error);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'POST /api/timelines/boards');
  const gate = await timelinesGate(access, 'write');
  if (!gate.ok) return gate.response;

  const body = await readJson(request);
  if (!body.ok) return body.response;
  const parsed = parseBoardCreate(body.value);
  if (!parsed.ok) return invalidBody(parsed.errors);

  try {
    const out = await createBoard(await adminStore(), {
      ...parsed.value,
      actor: accessUser(access)?.sub ?? null,
      now: new Date().toISOString(),
    });
    switch (out.status) {
      case 'ok':
        return json(out.replayed ? 200 : 201, { board: out.board });
      case 'not-found':
        return json(404, {
          error:
            'The board to copy does not exist or was deleted. Nothing was created; pick another board.',
        });
      case 'op-id-reused':
        return json(409, {
          error:
            'This request id was already used for another change. Nothing was created; try again.',
        });
    }
  } catch (error) {
    return dbError('POST boards', error);
  }
}
