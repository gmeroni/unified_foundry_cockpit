// The per-page access check for the Timelines pages: the second of the two checks
// the layout's comment describes. Returns the refusal to render, or null when the
// request may proceed; a redirect outcome throws through `redirect()` as Next
// implements it, so nothing after it runs.
//
// IT ASKS FOR ITS OWN DECISION, from the same request-scoped cache the layout
// used, so the pair is one query. `page` and `need` are what this page needs:
// Project Planning view for the list and boards, Planning settings edit for the
// people and budget settings.
//
// A FUNCTION RATHER THAN app/guarded-page.tsx's `GuardedPage`, because these
// pages render the refusal inside the shell's own <main> (`landmark={false}`)
// and compose it with their own markup.

import { redirect } from 'next/navigation';
import { AccessUnavailable } from '../access-refused';
import { PageRefused } from '../guarded-page';
import type { PageId, PageLevel } from '../../db/pageAccess.ts';
import { timelinesPageAccess } from '../../server/auth/module-guard.ts';
import { pageAccessOutcome } from '../../server/auth/page-access.ts';
import { timelinesPageGrants } from '../../server/auth/page-guard.ts';

export async function refuseUnless(
  page: PageId,
  need: Exclude<PageLevel, 'none'>,
): Promise<React.ReactNode | null> {
  const access = await timelinesPageAccess();
  let grants;
  try {
    grants = await timelinesPageGrants();
  } catch (error) {
    console.error('[access] timelines page grant read failed:', error);
    return <AccessUnavailable landmark={false} />;
  }
  const outcome = pageAccessOutcome(access, grants, page, need);
  switch (outcome.kind) {
    case 'allow':
      return null;
    case 'redirect':
      redirect(outcome.to);
      return null;
    case 'forbidden':
      return <PageRefused page={page} need={need} grants={grants} landmark={false} />;
    case 'unavailable':
      return <AccessUnavailable landmark={false} />;
  }
}
