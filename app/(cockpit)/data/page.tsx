import type { Metadata } from 'next';
// See app/(cockpit)/page.tsx and app/guarded-page.tsx for why every segment carries
// its own `<GuardedPage>` as well as the one in the group layout: a check that is
// only correct while a framework scheduling detail holds is not a boundary.
import { GuardedPage } from '../../guarded-page';
import Data from '@/features/data';

export const metadata: Metadata = { title: 'Financials settings' };

// Financials' Settings: the nav calls it Settings, the tab Financials settings.
// The URL stayed /data (workspaces.ts says why no address moved). It passes no
// `canEdit` any more: the one control that read it, the DevOps conversion, is
// Delivery Monitor's and lives on /plans/settings.
export default function Page(): React.ReactNode {
  return (
    <GuardedPage page="financials_settings">
      <Data />
    </GuardedPage>
  );
}
