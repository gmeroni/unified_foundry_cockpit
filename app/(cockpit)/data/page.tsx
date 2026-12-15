import type { Metadata } from 'next';
// See app/(cockpit)/page.tsx and app/guarded.tsx for why every segment carries
// its own `<Guarded>` as well as the one in the group layout: a check that is
// only correct while a framework scheduling detail holds is not a boundary.
import { Guarded } from '../../guarded';
import Data from '@/views/Data';

export const metadata: Metadata = { title: 'Data & Settings' };

export default function Page(): React.ReactNode {
  return (
    <Guarded required="viewer">
      <Data />
    </Guarded>
  );
}
