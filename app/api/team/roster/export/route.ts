// `/api/team/roster/export?quarter=<key>` -- the Weekly roster as a file (RQ-0012).
//
//   GET  an attachment: `Name;Email;Role`, one row per person on that quarter's
//        roster, in the grid's order                                  Team view
//
// WHO GETS WHAT. Team View or higher may export: name and skill are what any
// Financials View already receives in /api/state. The Email column is filled
// only for a caller who also holds Planning settings Edit (an admin holds it
// implicitly) -- the bound PRODUCT.md's privacy exception puts on every address.
// For anyone else the column is blank, `readRosterEmails` is never called, and
// `X-Roster-Emails: omitted` tells the page to say why.
//
// NO MONEY. The route reads resource, resource_quarter, skill_profile and, with
// the grant, tl_person and tl_person_email. Never rate_config, an allocation or
// a contract table; src/engine/cost.ts is not involved.
//
// AN UNKNOWN QUARTER IS A HEADER-ONLY FILE, not a 404: quarter keys are open
// strings, and an empty roster is a real state the page can be in.
//
// The format is server/team/rosterCsv.ts; the reads are db/teamRoster.ts; the
// shape of the response is the board export's
// (app/api/timelines/boards/[boardId]/export/route.ts).

import type { NextRequest } from 'next/server';
import { readRosterEmails, readRosterForExport } from '../../../../../db/teamRoster.ts';
import { AREAS } from '@/domain/period';
import { todayIso } from '@/features/timelines/engine';
import { gridOrder } from '@/derive/areaSections';
import { apiAccess, openStore } from '../../../../../server/auth/guard.ts';
import { pageAtLeast } from '../../../../../db/pageAccess.ts';
import { refusal, requirePage } from '../../../../../server/auth/page-access.ts';
import { apiGrants } from '../../../../../server/auth/page-guard.ts';
import { rosterCsv, rosterFilename } from '../../../../../server/team/rosterCsv.ts';
import { failureReference } from '../../../../../db/reference.ts';

export const dynamic = 'force-dynamic';

const WHERE = 'GET /api/team/roster/export';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/** The redacted 500: the reference goes to the client, the cause to the log. */
function internalError(error: unknown): Response {
  const reference = failureReference();
  console.error(`[team] ${WHERE} failed (ref ${reference}):`, error);
  return json(500, {
    error: 'The server could not build the roster file. Try again shortly.',
    reference,
  });
}

/** Longest quarter key accepted; real ones are like `Q3.26`. */
const MAX_QUARTER = 16;

export async function GET(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, WHERE);
  if (access.status !== 'signed-in') return refusal(access);
  const gate = await apiGrants(access, WHERE);
  if (!gate.ok) return gate.response;
  const refused = requirePage(access, gate.grants, 'team', 'view');
  if (refused !== null) return refused;

  const quarter = (new URL(request.url).searchParams.get('quarter') ?? '').trim();
  if (quarter === '' || quarter.length > MAX_QUARTER) {
    return json(400, { error: `\`quarter\` is required, at most ${MAX_QUARTER} characters.` });
  }
  const withEmails = pageAtLeast(gate.grants.planning_settings, 'edit');

  try {
    const { db } = await openStore();
    const roster = gridOrder(AREAS, await readRosterForExport(db, quarter), (r) => r.skillOrder);
    const emails = withEmails ? await readRosterEmails(db, quarter) : null;
    const filename = rosterFilename(quarter, todayIso());
    return new Response(rosterCsv(roster, emails), {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Type': 'text/csv; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        ...(withEmails ? {} : { 'X-Roster-Emails': 'omitted' }),
      },
    });
  } catch (error) {
    return internalError(error);
  }
}
