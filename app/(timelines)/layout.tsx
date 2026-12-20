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
// app/guarded.tsx argues: whether Next re-runs a layout on a client-side
// navigation is a scheduling detail, so no page relies on this one alone.
// `GuardedModule` is the module variant of the cockpit's `Guarded`: a `pending`
// account holding a Timelines grant is allowed in, one without goes to /no-access.
//
// THE SHELL PROPS ARE HINTS. Whether People and Cockpit are offered comes from the
// server's reading of the grant table here, passed down as props because a layout
// cannot hand anything past `children` and the client tree cannot ask. The pages
// and APIs re-derive; a flipped boolean in the browser gets a link to a refusal.
// The two reads (this and GuardedModule's) are the same `SELECT` for a non-admin
// and none for an admin, who holds write by rule.

import { GuardedModule } from '../guarded';
import { accessUser } from '../../server/auth/access.ts';
import { canReadCockpit, isAdminAccess, moduleLevelOf } from '../../server/auth/module-access.ts';
import { openStore } from '../../server/auth/guard.ts';
import { timelinesPageAccess } from '../../server/auth/module-guard.ts';
import { TimelinesRoot } from './timelines-root';

export const dynamic = 'force-dynamic';

export default async function TimelinesLayout({ children }: { children: React.ReactNode }) {
  const access = await timelinesPageAccess();
  const held = await moduleLevelOf(access, 'timelines', openStore);
  return (
    <GuardedModule module="timelines" level="read" access={Promise.resolve(access)}>
      <TimelinesRoot
        access={{
          level: held === 'write' ? 'write' : 'read',
          cockpit: canReadCockpit(access),
          admin: isAdminAccess(access),
          sub: accessUser(access)?.sub ?? '',
        }}
      >
        {children}
      </TimelinesRoot>
    </GuardedModule>
  );
}
