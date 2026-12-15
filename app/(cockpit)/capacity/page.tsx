import type { Metadata } from 'next';
// See app/(cockpit)/page.tsx and app/guarded.tsx for why every segment carries
// its own `<Guarded>` as well as the one in the group layout: a check that is
// only correct while a framework scheduling detail holds is not a boundary.
import { Guarded } from '../../guarded';
import Capacity from '@/views/Capacity';

export const metadata: Metadata = { title: 'Team Capacity' };

export default function Page(): React.ReactNode {
  return (
    <Guarded required="viewer">
      <Capacity />
    </Guarded>
  );
}
