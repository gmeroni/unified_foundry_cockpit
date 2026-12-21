// `/api/timelines/access` -- what the signed-in person may do in Timelines.
//
//   GET  TlAccess `{ level, cockpit, admin, sub }`, or the refusal       timelines read
//
// THE SERVER DECIDES, THE UI OBEYS. The client hides edit controls for a
// reader, quotation chips for someone without a cockpit role and settings for
// a non-admin from this answer -- but every one of those is enforced again by
// the route that would act on it, so a doctored answer buys nothing.

import type { NextRequest } from 'next/server';
import type { TlAccess } from '@/domain/timelines';
import { accessUser } from '../../../../server/auth/access.ts';
import { apiAccess } from '../../../../server/auth/guard.ts';
import { isAdmin } from '../../../../server/auth/page-access.ts';
import { pageAtLeast, readsSnapshot } from '../../../../db/pageAccess.ts';
import { json, timelinesGate } from '../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/access');
  // Either Planning page: the settings page reads this too.
  const gate = await timelinesGate(access, 'workspace-read');
  if (!gate.ok) return gate.response;
  const body: TlAccess = {
    level: gate.level === 'write' ? 'write' : 'read',
    cockpit: readsSnapshot(gate.grants),
    admin: isAdmin(access),
    settings: pageAtLeast(gate.grants.planning_settings, 'edit'),
    sub: accessUser(access)?.sub ?? '',
  };
  return json(200, body);
}
