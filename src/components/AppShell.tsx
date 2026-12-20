'use client';

// The cockpit pages' frame: the shared top bar (src/components/topnav) with the
// cockpit's SaveStatus in it. Everything about the bar itself -- the workspace
// switcher, which links each workspace shows, the icon tools -- lives in
// topnav/TopNav.tsx and topnav/workspaces.ts, so the cockpit and Project
// Planning cannot drift apart.
//
// THE QUARTER PICKER IS NOT IN THE BAR. It used to ride in the first cluster,
// present on two routes and absent on four, so every link after it moved 132px
// when you left Team or Project Estimates. It renders in the page it scopes
// (QuarterScope.tsx).

import type { ReactNode } from 'react';
import { SaveStatus } from './SaveStatus';
import { ShellFrame } from './topnav/ShellFrame';
import type { NavPerms } from './topnav/workspaces';

export function AppShell({
  children,
  isAdmin = false,
  planningLevel = 'none',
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
   * The person's Project Planning level. It decides whether the Planning
   * workspace offers Project Planning (read) and its people and budget settings
   * (write). Same contract as `isAdmin`: defaults to none, and every Project
   * Planning page and API route re-checks the grant per request.
   */
  planningLevel?: 'none' | 'read' | 'write';
}) {
  // Every cockpit page is behind `<Guarded required="viewer">`, so a person who
  // sees this shell reads the cockpit.
  const perms: NavPerms = { cockpit: true, planning: planningLevel, admin: isAdmin };
  return (
    <ShellFrame perms={perms} status={<SaveStatus />}>
      {children}
    </ShellFrame>
  );
}
