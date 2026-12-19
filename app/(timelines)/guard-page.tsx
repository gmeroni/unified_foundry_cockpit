// The per-page access check for the Timelines pages: the second of the two checks
// the layout's comment describes. Returns the refusal to render, or null when the
// request may proceed; a redirect outcome throws through `redirect()` as Next
// implements it, so nothing after it runs.
//
// IT ASKS FOR ITS OWN DECISION, from the same request-scoped cache the layout
// used, so the pair is one query. `level` is what this page needs: read for the
// list and boards, write for People.

import { redirect } from 'next/navigation';
import { AccessRefusedModule, AccessUnavailable } from '../access-refused';
import {
  moduleLevelOf,
  canReadCockpit,
  modulePageOutcome,
} from '../../server/auth/module-access.ts';
import { openStore } from '../../server/auth/guard.ts';
import { timelinesPageAccess } from '../../server/auth/module-guard.ts';
import type { ModuleLevel } from '../../db/modules.ts';

export async function refuseUnless(
  level: Exclude<ModuleLevel, 'none'>,
): Promise<React.ReactNode | null> {
  const access = await timelinesPageAccess();
  const held = await moduleLevelOf(access, 'timelines', openStore);
  const outcome = modulePageOutcome(access, held, level);
  switch (outcome.kind) {
    case 'allow':
      return null;
    case 'redirect':
      redirect(outcome.to);
      return null;
    case 'forbidden':
      return (
        <AccessRefusedModule
          module="timelines"
          canReadCockpit={canReadCockpit(access)}
          landmark={false}
        />
      );
    case 'unavailable':
      return <AccessUnavailable landmark={false} />;
  }
}
