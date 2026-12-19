// /timelines/people: owners, co-owners and areas. Writers only.
//
// A READER IS REFUSED IN PLACE with the sentence that says what to do, not the
// generic access page: they hold Timelines, they just cannot edit its people.

import Link from 'next/link';
import type { Metadata } from 'next';
// The component file, not the barrel: the barrel re-exports client-only modules
// (Toast uses state) and this is a server component.
import { EmptyState } from '@/components/ui/EmptyState';
import { PeoplePage } from '@/views/Timelines/People/PeoplePage';
import { refuseUnless } from '../../guard-page';
import { timelinesPageAccess } from '../../../../server/auth/module-guard.ts';
import { moduleLevelOf } from '../../../../server/auth/module-access.ts';
import { openStore } from '../../../../server/auth/guard.ts';

export const metadata: Metadata = { title: 'Timelines people' };

export default async function TimelinesPeople() {
  const refused = await refuseUnless('read');
  if (refused !== null) return refused;
  const held = await moduleLevelOf(await timelinesPageAccess(), 'timelines', openStore);
  if (held !== 'write') {
    return (
      <EmptyState
        title="People is for editors"
        hint="You have view-only access to Timelines, so the people list is closed to you."
        action={
          <Link className="ui-btn ui-btn--primary ui-btn--sm" href="/timelines">
            Back to boards
          </Link>
        }
      />
    );
  }
  return <PeoplePage />;
}
