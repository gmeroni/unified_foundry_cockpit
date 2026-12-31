'use client';

// The cockpit pages' frame: the shared top bar (src/components/topnav) with the
// cockpit's SaveStatus in it. Everything about the bar itself -- the workspace
// switcher, which links each workspace shows, the icon tools -- lives in
// topnav/TopNav.tsx and topnav/workspaces.ts, so the cockpit and Project
// Planning cannot drift apart.
//
// THE QUARTER PICKER IS NOT IN THE BAR. It used to ride in the first cluster,
// present on two routes and absent on four, so every link after it moved 132px
// when you left Team or Quotations. It renders in the page it scopes
// (QuarterScope.tsx).

import type { ReactNode } from 'react';
import { SaveStatus } from './SaveStatus';
import { UndoRedo } from './UndoRedo';
import { ShellFrame } from './topnav/ShellFrame';
import type { NavPerms } from './topnav/workspaces';
import { NO_GRANTS, type PageGrants } from '@/domain/pages';

export function AppShell({
  children,
  isAdmin = false,
  pages = NO_GRANTS,
}: {
  children: ReactNode;
  /**
   * Whether to offer the Administration icon.
   *
   * DEFAULTS TO FALSE, AND THE DEFAULT IS THE SAFE ONE: a caller that forgets
   * to thread the prop under-offers rather than over-offers.
   *
   * IT IS A HINT AND NOT A CONTROL. `/admin` derives the answer for itself on
   * the server (app/admin/page.tsx, above its store read), so a reader who
   * flips this in devtools gets a link to a page that refuses them by name.
   */
  isAdmin?: boolean;
  /**
   * The person's level on every page. It decides which links each workspace
   * offers. Same contract as `isAdmin`: defaults to nothing, and every page and
   * API route re-checks the grant per request.
   */
  pages?: PageGrants;
}) {
  const perms: NavPerms = { pages, admin: isAdmin };
  return (
    <ShellFrame
      perms={perms}
      status={
        <>
          <UndoRedo />
          <SaveStatus />
        </>
      }
    >
      {children}
    </ShellFrame>
  );
}
