import type { Metadata } from 'next';
// See app/(cockpit)/page.tsx and app/guarded-page.tsx for why every segment carries
// its own `<GuardedPage>` as well as the one in the group layout: a check that is
// only correct while a framework scheduling detail holds is not a boundary.
import { GuardedPage } from '../../guarded-page';
import Demand from '@/features/demand';

export const metadata: Metadata = { title: 'Quotations' };

export default function Page(): React.ReactNode {
  return (
    <GuardedPage page="estimates">
      <Demand />
    </GuardedPage>
  );
}
