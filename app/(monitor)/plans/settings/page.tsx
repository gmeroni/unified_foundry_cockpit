import type { Metadata } from 'next';
// See app/(cockpit)/page.tsx and app/guarded-page.tsx for why every segment carries
// its own `<GuardedPage>` as well as the one in the group layout: a check that is
// only correct while a framework scheduling detail holds is not a boundary.
import { GuardedPage } from '../../../guarded-page';
import { pageAtLeast } from '../../../../db/pageAccess.ts';
import { cockpitPageGrants } from '../../../../server/auth/page-guard.ts';
import PlansSettings from '@/features/plans/settings';
import { DevopsConversionPanel } from '@/features/data/DevopsConversionPanel';
import { SettingsTabs } from '@/components/topnav/SettingsTabs';

export const metadata: Metadata = { title: 'Planning settings' };

// Delivery Monitor's settings: the story-point conversion. A viewer may read it,
// as they may read the burn it drives.
//
// `canEdit` is a HINT (a viewer sees the factor as text), computed as
// app/(monitor)/plans/page.tsx computes it. The authority is POST /api/monitor.
//
// THE PAGE IS COMPOSED HERE, the tabs and the panel handed to the view as
// children, because a view may not reach into another view (src/features/plans/settings
// says why each piece lives where it does).
export default async function Page(): Promise<React.ReactNode> {
  // A failed read is the guard's to answer; the hint must not throw first.
  const grants = await cockpitPageGrants().catch(() => null);
  const canEdit = grants !== null && pageAtLeast(grants.delivery_monitor, 'edit');
  return (
    <GuardedPage page="delivery_monitor">
      <PlansSettings>
        <SettingsTabs />
        <DevopsConversionPanel canEdit={canEdit} />
      </PlansSettings>
    </GuardedPage>
  );
}
