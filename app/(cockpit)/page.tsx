import type { Metadata } from 'next';
// Team — the roster and the gap it leaves, one page with a view switch
// (`?view=gap|roster`; see src/features/team/index.tsx). It was the Cockpit, and
// `/capacity` now redirects here.
//
// This shape is every cockpit route segment: a view wrapped in one page check
// (app/guarded-page.tsx), and nothing else. Team's is the LANDING one: `/` is
// where sign-in returns, so a person who cannot open Team but can open another
// page is sent to the first of those rather than refused.
//
// WHY THE CHECK IS HERE AND NOT ONLY IN app/(cockpit)/layout.tsx. Whether Next
// re-executes a shared layout for a client-side navigation between two of its
// own children is a framework scheduling detail, and a check that is only
// correct while that detail holds is not a boundary -- especially for a payload
// rendered inside a provider tree carrying ~124 KB of client data.
// app/guarded-page.tsx has the argument in full, including what could and could not
// be verified about that detail. The cost here is one component and no extra
// query, because both checks read the same request-scoped decision.
//
// The view is unchanged and carries 'use client' itself, so a page still adds
// no behaviour of its own.
import { GuardedPage } from '../guarded-page';
import Team from '@/features/team';

export const metadata: Metadata = { title: 'Team' };

export default function Page(): React.ReactNode {
  return (
    <GuardedPage page="team" landing>
      <Team />
    </GuardedPage>
  );
}
