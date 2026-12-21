// /timelines/settings: Project Planning's settings. Owners, co-owners and areas,
// and for admins the workspace settings and budget groups. It was
// /timelines/people, which now redirects here.
//
// ITS OWN PAGE GRANT: Planning settings, edit only (src/domain/pages.ts has no
// view level for it -- every control here writes). Edit on Project Planning
// does not include it: editing plans is not editing the team list every board
// draws from. A person without it is refused in place, with links to the pages
// they can open.
//
// THE TABS ARE COMPOSED HERE, NOT IN THE VIEW. SettingsTabs joins this page to
// Delivery Monitor's settings (/plans/settings), and a view may not reach into
// another view, so the route hands it to PeoplePage as a slot. It decides what
// to show from NavPerms, which TimelinesShell provides.

import type { Metadata } from 'next';
import { PeoplePage } from '@/views/Timelines/People/PeoplePage';
import { SettingsTabs } from '@/views/PlanningSettings/SettingsTabs';
import { refuseUnless } from '../../guard-page';

export const metadata: Metadata = { title: 'Planning settings' };

export default async function ProjectPlanningSettings() {
  const refused = await refuseUnless('planning_settings', 'edit');
  if (refused !== null) return refused;
  return <PeoplePage tabs={<SettingsTabs />} />;
}
