// The one adapter the four /api/scenarios route files share: resolve who is
// asking and their page grants, then hand the request to the framework-free
// handler (server/scenarios.ts), which owns every rule and is tested there.
//
// Anonymous and the other refusals are answered before any grant is read, as
// requireApiPage does, so a stranger's request opens no store.

import type { NextRequest } from 'next/server';
import { apiAccess, openStore } from '../../../server/auth/guard.ts';
import { refusal } from '../../../server/auth/page-access.ts';
import { apiGrants } from '../../../server/auth/page-guard.ts';
import { handleScenarioRequest, type ScenarioPath } from '../../../server/scenarios.ts';

export async function serveScenario(request: NextRequest, path: ScenarioPath): Promise<Response> {
  const where = `${request.method} /api/scenarios${path.kind === 'collection' ? '' : '/[id]'}${
    path.kind === 'plan' ? '/plan' : path.kind === 'applied' ? '/applied' : ''
  }`;
  const access = await apiAccess(request, where);
  if (access.status !== 'signed-in') return refusal(access);
  const gate = await apiGrants(access, where);
  if (!gate.ok) return gate.response;
  return handleScenarioRequest(request, path, {
    access,
    grants: gate.grants,
    db: (await openStore()).db,
  });
}
