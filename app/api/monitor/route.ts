// Delivery Monitor's own data (A3): GET the feed, POST one change.
//
//   GET   Delivery Monitor view. The feed src/domain/monitor.ts defines: names,
//         months, WO codes and quoted man-days per project, plus the Monitor's
//         tag rules, burn archive and story-point factor. No rate, euro or person:
//         that is the point of this route, and of the Monitor not reading
//         /api/state any more.
//   POST  Delivery Monitor edit. Exactly one op (`parseMonitorOp`), applied to
//         the stored rows (db/monitor.ts), answered with the fresh feed so the
//         browser replaces its optimistic copy with what was stored.
//
// THE DEVOPS EXTRACTS ARE NOT HERE. They are /api/plans, under the same grant,
// because they are append-only imports with their own size cap and dedup, and
// the Monitor already reads them from there.
//
// 503 WHEN THE STORE HOLDS NO SNAPSHOT. The Monitor's quotes come from the
// Financials data, so before the store is seeded there is nothing to read
// against, and "try again shortly" is the honest answer on a store that is
// being seeded. GET /api/state is what seeds an empty embedded store.

import type { NextRequest } from 'next/server';
import { applyMonitorOpToStore } from '../../../db/monitor.ts';
import { readMonitorFeed } from '../../../server/monitor.ts';
import { failureReference } from '../../../db/reference.ts';
import { hasSnapshot } from '../../../db/snapshot.ts';
import { adminStore, apiAccess, openStore } from '../../../server/auth/guard.ts';
import { requireApiPage } from '../../../server/auth/page-guard.ts';
import { INVALID_MONITOR_OP, parseMonitorOp } from '../../../src/domain/monitor.ts';

export const dynamic = 'force-dynamic';

/** A Monitor op is a few hundred bytes; anything near this is not one. */
const MAX_BODY_BYTES = 16 * 1024;

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });
}

/** The redacted 500: the reference goes to the client, the cause to the log. */
function internalError(where: string, error: unknown): Response {
  const reference = failureReference();
  console.error(`[monitor] ${where} failed (ref ${reference}):`, error);
  return json(500, { error: 'The server could not complete this request.', reference });
}

const NO_SNAPSHOT = (): Response =>
  json(
    503,
    { error: 'The Financials data has not been loaded into this deployment yet.' },
    { 'Retry-After': '2' },
  );

export async function GET(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/monitor');
  const refused = await requireApiPage(access, 'delivery_monitor', 'view', 'GET /api/monitor');
  if (refused !== null) return refused;
  try {
    const feed = await readMonitorFeed((await openStore()).db);
    return feed === null ? NO_SNAPSHOT() : json(200, feed);
  } catch (error) {
    return internalError('GET', error);
  }
}

export async function POST(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'POST /api/monitor');
  const refused = await requireApiPage(access, 'delivery_monitor', 'edit', 'POST /api/monitor');
  if (refused !== null) return refused;

  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return json(413, { error: 'The request is larger than a Monitor change can be.' });
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return json(413, { error: 'The request is larger than a Monitor change can be.' });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    // Not the parser's own message: V8 quotes the offending fragment.
    return json(400, { error: 'body is not valid JSON' });
  }
  const op = parseMonitorOp(raw);
  if (op === null) return json(400, { error: INVALID_MONITOR_OP });

  try {
    // The full store, as app/api/timelines/boards/route.ts writes: the op needs
    // `transact`, which `openStore()` does not hand out.
    const db = await adminStore();
    // Checked first, so a change is not stored into a deployment with nothing to
    // read it against (and then answered 503 as if it had not been).
    if (!(await hasSnapshot(db))) return NO_SNAPSHOT();
    await applyMonitorOpToStore(db, op);
    const feed = await readMonitorFeed(db);
    return feed === null ? NO_SNAPSHOT() : json(200, feed);
  } catch (error) {
    return internalError('POST', error);
  }
}
