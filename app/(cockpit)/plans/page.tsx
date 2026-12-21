import type { Metadata } from 'next';
// See app/(cockpit)/page.tsx and app/guarded.tsx for why every segment carries
// its own `<GuardedPage>` as well as the one in the group layout: a check that is
// only correct while a framework scheduling detail holds is not a boundary.
import { GuardedPage } from '../../guarded-page';
import { pageAtLeast } from '../../../db/pageAccess.ts';
import { cockpitPageGrants } from '../../../server/auth/page-guard.ts';
import Plans from '@/views/Plans';

export const metadata: Metadata = { title: 'Delivery Monitor' };

// `canEdit` is a HINT for the view (hide Import and dragging without Delivery
// Monitor edit), read from the same `cache()`d grants the layout and the guard
// use, so asking again costs no query. The authority is the endpoints -- POST
// /api/plans needs Delivery Monitor edit, and PUT /api/state refuses a link or a
// tag rule from anyone without it.
export default async function Page(): Promise<React.ReactNode> {
  // A failed read is the guard's to answer; the hint must not throw first.
  const grants = await cockpitPageGrants().catch(() => null);
  const canEdit = grants !== null && pageAtLeast(grants.delivery_monitor, 'edit');
  return (
    <GuardedPage page="delivery_monitor">
      <Plans canEdit={canEdit} />
    </GuardedPage>
  );
}
