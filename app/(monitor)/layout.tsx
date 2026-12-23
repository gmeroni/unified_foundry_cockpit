// Delivery Monitor's pages: /plans and /plans/settings.
//
// A ROUTE GROUP OF ITS OWN SINCE A3, out of (cockpit). The cockpit group renders
// the whole Financials snapshot into the document (app/(cockpit)/layout.tsx), so
// as long as the Monitor lived there, View on Delivery Monitor sent every rate,
// euro and named person to the browser. Here there is no BootGate and no
// snapshot: the Monitor reads its own feed from GET /api/monitor
// (src/domain/monitor.ts says what is in it and why none of it is money).
// The parentheses add nothing to the URL, so the paths did not change.
//
// `force-dynamic` because the access decision is per request and per person.
//
// THE FIRST CHECK, and each page makes its own (`<GuardedPage>`) for the reason
// app/guarded-page.tsx argues. The surface opens for Delivery Monitor view; a person
// who can open other pages is told, where they stand, that this one is not
// granted (`refuseAs`), and one who can open nothing is sent to /no-access.
//
// SURFACE 'cockpit' names which cached access read to use: the cockpit's, the one
// GET /api/monitor and POST /api/plans use too. It does not mean the snapshot.
//
// THE SHELL PROPS ARE HINTS, as in the other groups: which links the bar offers.
// The pages and the APIs re-derive, and the reads are `cache()`d per request.

import { GuardedSurface } from '../guarded-page';
import { NO_GRANTS, opensPage } from '../../db/pageAccess.ts';
import type { PageGrants } from '../../db/pageAccess.ts';
import { cockpitPageAccess } from '../../server/auth/guard.ts';
import { isAdmin } from '../../server/auth/page-access.ts';
import { cockpitPageGrants } from '../../server/auth/page-guard.ts';
import { MonitorRoot } from './monitor-root';

export const dynamic = 'force-dynamic';

const opensMonitor = (grants: PageGrants) => opensPage(grants, 'delivery_monitor');

export default async function MonitorLayout({ children }: { children: React.ReactNode }) {
  const access = await cockpitPageAccess();
  // A failed read is `<GuardedSurface>`'s to answer; here it must not throw first.
  const pages = await cockpitPageGrants().catch(() => NO_GRANTS);
  return (
    <GuardedSurface surface="cockpit" allows={opensMonitor} refuseAs="delivery_monitor">
      <MonitorRoot pages={pages} isAdmin={isAdmin(access)}>
        {children}
      </MonitorRoot>
    </GuardedSurface>
  );
}
