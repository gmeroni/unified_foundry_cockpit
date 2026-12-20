import type { Metadata } from 'next';
// See app/(cockpit)/page.tsx and app/guarded.tsx for why every segment carries
// its own `<Guarded>` as well as the one in the group layout: a check that is
// only correct while a framework scheduling detail holds is not a boundary.
import { Guarded } from '../../../guarded';
import { permits } from '../../../../server/auth/access.ts';
import { cockpitPageAccess } from '../../../../server/auth/guard.ts';
import PlansSettings from '@/views/PlansSettings';
import { DevopsConversionPanel } from '@/views/Data/DevopsConversionPanel';
import { SettingsTabs } from '@/views/PlanningSettings/SettingsTabs';

export const metadata: Metadata = { title: 'Planning settings' };

// Delivery Monitor's settings: the story-point conversion. A viewer may read it,
// as they may read the burn it drives.
//
// `canEdit` is a HINT (a viewer sees the factor as text), computed as
// app/(cockpit)/plans/page.tsx computes it. The authority is PUT /api/state.
//
// THE PAGE IS COMPOSED HERE, the tabs and the panel handed to the view as
// children, because a view may not reach into another view (src/views/PlansSettings
// says why each piece lives where it does).
export default async function Page(): Promise<React.ReactNode> {
  const canEdit = permits(await cockpitPageAccess(), 'editor');
  return (
    <Guarded required="viewer">
      <PlansSettings>
        <SettingsTabs />
        <DevopsConversionPanel canEdit={canEdit} />
      </PlansSettings>
    </Guarded>
  );
}
