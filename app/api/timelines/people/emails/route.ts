// `/api/timelines/people/emails` -- the work emails behind the Azure DevOps
// export, read and written apart from everything else about a person.
//
//   GET  { emails: { [personId]: email } }                    Planning settings edit
//   PUT  { personId, email: string | null } -> the same pair  Planning settings edit
//
// WHY ITS OWN ROUTE, AND WHY SETTINGS EDIT FOR READING TOO. A Project Planning
// viewer receives people in the workspace feed; an address there would reach
// every viewer. So addresses live in their own table
// (db/migrations/0013_person_email.sql) and only this route returns them, to
// the people who may change them: Planning settings editors (an admin holds it
// implicitly). A board editor without settings gets 403 here even to read.
//
// NOT IN THE FEED. A PUT writes no tl_change row and bumps no workspace rev
// (db/personEmail.ts), so open tabs are not told and no viewer's poll carries
// it. The value is never echoed in an error and never logged.

import type { NextRequest } from 'next/server';
import { readPersonEmails, setPersonEmail } from '../../../../../db/personEmail.ts';
import { parsePersonEmailPut } from '../../../../../src/domain/personEmail.ts';
import { accessUser } from '../../../../../server/auth/access.ts';
import { adminStore, apiAccess, openStore } from '../../../../../server/auth/guard.ts';
import {
  dbError,
  internalError,
  json,
  readJson,
  timelinesGate,
} from '../../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/people/emails');
  const gate = await timelinesGate(access, 'settings');
  if (!gate.ok) return gate.response;
  try {
    return json(200, { emails: await readPersonEmails((await openStore()).db) });
  } catch (error) {
    return internalError('GET people emails', error);
  }
}

export async function PUT(request: NextRequest): Promise<Response> {
  const access = await apiAccess(request, 'PUT /api/timelines/people/emails');
  const gate = await timelinesGate(access, 'settings');
  if (!gate.ok) return gate.response;

  const body = await readJson(request);
  if (!body.ok) return body.response;
  const parsed = parsePersonEmailPut(body.value);
  if (!parsed.ok) {
    return json(400, {
      error: 'That is not one work email address. Nothing was saved; `details` says what to fix.',
      details: parsed.errors,
    });
  }

  try {
    const out = await setPersonEmail(await adminStore(), {
      ...parsed.value,
      actor: accessUser(access)?.sub ?? null,
      now: new Date().toISOString(),
    });
    if (out === 'not-found') {
      return json(404, {
        error:
          'This person does not exist or was deleted. Nothing was saved; reload the People page.',
      });
    }
    return json(200, parsed.value);
  } catch (error) {
    return dbError('PUT people emails', error);
  }
}
