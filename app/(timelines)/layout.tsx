// The Timelines module's pages: /timelines, /timelines/[boardId], its activity page
// and /timelines/settings (/timelines/people redirects there).
//
// A ROUTE GROUP, FOR THE SAME REASON AS (cockpit): the parentheses add nothing to
// the URL but give these pages their own boundary. What it deliberately does NOT
// contain is a boot read. Timelines never loads the cockpit's AppState; a board is
// read row by row from /api/timelines by the client store, so there is no
// BootGate and no snapshot in this document's payload.
//
// `force-dynamic` because the access decision is per request and per person.
//
// THE FIRST CHECK, and each page makes its own (guard-page.tsx) for the reason
// app/guarded-page.tsx argues: whether Next re-runs a layout on a client-side
// navigation is a scheduling detail, so no page relies on this one alone. The
// surface opens for either Planning page that lives here -- Project Planning
// (view) or Planning settings (edit); a person who can open neither but can
// open something else is sent there, one who can open nothing to /no-access.
//
// THE SHELL PROPS ARE HINTS. Which links the bar offers comes from the server's
// reading of the grant table here, passed down as props because a layout
// cannot hand anything past `children` and the client tree cannot ask. The pages
// and APIs re-derive; a flipped value in the browser gets a link to a refusal.
// The reads here and in each page are one `cache()`d query per request.

import { GuardedSurface } from '../guarded-page';
import { accessUser } from '../../server/auth/access.ts';
import { NO_GRANTS, opensPage, pageAtLeast, readsSnapshot } from '../../db/pageAccess.ts';
import type { PageGrants } from '../../db/pageAccess.ts';
import { timelinesPageAccess } from '../../server/auth/module-guard.ts';
import { isAdmin } from '../../server/auth/page-access.ts';
import { timelinesPageGrants } from '../../server/auth/page-guard.ts';
import { TimelinesRoot } from './timelines-root';

export const dynamic = 'force-dynamic';

const opensPlanning = (grants: PageGrants) =>
  opensPage(grants, 'project_planning') || opensPage(grants, 'planning_settings');

export default async function TimelinesLayout({ children }: { children: React.ReactNode }) {
  const access = await timelinesPageAccess();
  // A failed read is `<GuardedSurface>`'s to answer; here it must not throw first.
  const grants = await timelinesPageGrants().catch(() => NO_GRANTS);
  return (
    <GuardedSurface surface="timelines" allows={opensPlanning} refuseAs="project_planning">
      <TimelinesRoot
        pages={grants}
        access={{
          level: pageAtLeast(grants.project_planning, 'edit') ? 'write' : 'read',
          cockpit: readsSnapshot(grants),
          admin: isAdmin(access),
          settings: pageAtLeast(grants.planning_settings, 'edit'),
          sub: accessUser(access)?.sub ?? '',
        }}
      >
        {children}
      </TimelinesRoot>
    </GuardedSurface>
  );
}
