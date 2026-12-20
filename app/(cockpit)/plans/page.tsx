import type { Metadata } from 'next';
// See app/(cockpit)/page.tsx and app/guarded.tsx for why every segment carries
// its own `<Guarded>` as well as the one in the group layout: a check that is
// only correct while a framework scheduling detail holds is not a boundary.
import { Guarded } from '../../guarded';
import { permits } from '../../../server/auth/access.ts';
import { cockpitPageAccess } from '../../../server/auth/guard.ts';
import Plans from '@/views/Plans';

export const metadata: Metadata = { title: 'Delivery Monitor' };

// `canEdit` is a HINT for the view (hide Import and dragging from a viewer),
// computed the way the group layout computes `isAdmin`: `cockpitPageAccess` is
// `cache()`d, so asking again costs no query. The authority is the endpoints --
// POST /api/plans and PUT /api/state both refuse a viewer.
export default async function Page(): Promise<React.ReactNode> {
  const canEdit = permits(await cockpitPageAccess(), 'editor');
  return (
    <Guarded required="viewer">
      <Plans canEdit={canEdit} />
    </Guarded>
  );
}
