import type { Metadata } from 'next';
// See app/(cockpit)/page.tsx and app/guarded.tsx for why every segment carries
// its own `<Guarded>` as well as the one in the group layout: a check that is
// only correct while a framework scheduling detail holds is not a boundary.
import { Guarded } from '../../guarded';
import { permits } from '../../../server/auth/access.ts';
import { cockpitPageAccess } from '../../../server/auth/guard.ts';
import Data from '@/views/Data';

export const metadata: Metadata = { title: 'Data & Settings' };

// `canEdit` is a HINT (a viewer sees the DevOps conversion factor as text), computed as
// app/(cockpit)/plans/page.tsx computes it. The authority is PUT /api/state.
export default async function Page(): Promise<React.ReactNode> {
  const canEdit = permits(await cockpitPageAccess(), 'editor');
  return (
    <Guarded required="viewer">
      <Data canEdit={canEdit} />
    </Guarded>
  );
}
