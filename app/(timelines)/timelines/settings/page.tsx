// /timelines/settings: Project Planning's settings. Owners, co-owners and areas,
// and for admins the workspace settings and budget groups. Writers only. It was
// /timelines/people, which now redirects here.
//
// A READER IS REFUSED IN PLACE with the sentence that says what to do, not the
// generic access page: they hold Project Planning, they just cannot edit its
// settings.
//
// THE TABS ARE COMPOSED HERE, NOT IN THE VIEW. SettingsTabs joins this page to
// Delivery Monitor's settings (/plans/settings), and a view may not reach into
// another view, so the route hands it to PeoplePage as a slot. It decides what
// to show from NavPerms, which TimelinesShell provides.

import Link from 'next/link';
import type { Metadata } from 'next';
// The component file, not the barrel: the barrel re-exports client-only modules
// (Toast uses state) and this is a server component.
import { EmptyState } from '@/components/ui/EmptyState';
import { PeoplePage } from '@/views/Timelines/People/PeoplePage';
import { SettingsTabs } from '@/views/PlanningSettings/SettingsTabs';
import { refuseUnless } from '../../guard-page';
import { timelinesPageAccess } from '../../../../server/auth/module-guard.ts';
import { moduleLevelOf } from '../../../../server/auth/module-access.ts';
import { openStore } from '../../../../server/auth/guard.ts';

export const metadata: Metadata = { title: 'Planning settings' };

export default async function ProjectPlanningSettings() {
  const refused = await refuseUnless('read');
  if (refused !== null) return refused;
  const held = await moduleLevelOf(await timelinesPageAccess(), 'timelines', openStore);
  if (held !== 'write') {
    return (
      <div className="tl-people">
        <h1 className="tl-people__h1">Planning settings</h1>
        <EmptyState
          title="Planning settings are for editors"
          hint="You have view-only access to Project Planning, so its people, areas and budget groups are closed to you."
          action={
            <Link className="ui-btn ui-btn--primary ui-btn--sm" href="/timelines">
              Back to boards
            </Link>
          }
        />
      </div>
    );
  }
  return <PeoplePage tabs={<SettingsTabs />} />;
}
