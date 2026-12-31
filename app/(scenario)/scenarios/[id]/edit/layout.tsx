// The scenario editor: its own route group, so it is its own document tree with
// no live boot. `(cockpit)`'s layout reads the live snapshot and mounts the live
// autosave; this one reads nothing and mounts the scenario instead. The two
// halves of the boundary are src/state/scenarioMode.ts (a document that opened a
// scenario can never save live) and src/features/scenarios/ScenarioEditor.tsx
// (leaving is a hard navigation). docs/design/2026-12-scenarios.md, "Scenario
// mode".
//
// QUOTATIONS VIEW TO OPEN IT, EDIT TO CHANGE IT. A viewer gets the same pages
// with every edit refused by the store's write scope; the API refuses the save
// either way (server/scenarios.ts). `canEdit` is presentation, like the nav's
// links: the endpoint decides.

import { GuardedPage } from '../../../../guarded-page';
import { NO_GRANTS, pageAtLeast } from '../../../../../db/pageAccess.ts';
import { cockpitPageGrants } from '../../../../../server/auth/page-guard.ts';
import { ScenarioEditorRoot } from '@/features/scenarios';

export const dynamic = 'force-dynamic';

export default async function ScenarioEditLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: React.ReactNode;
}): Promise<React.ReactNode> {
  const { id } = await params;
  const grants = await cockpitPageGrants().catch(() => NO_GRANTS);
  return (
    <GuardedPage page="estimates" landmark={false}>
      <ScenarioEditorRoot id={id} canEdit={pageAtLeast(grants.estimates, 'edit')}>
        {children}
      </ScenarioEditorRoot>
    </GuardedPage>
  );
}
