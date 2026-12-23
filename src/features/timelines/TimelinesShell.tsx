'use client';

// The Project Planning pages' frame: the same top bar the cockpit pages carry
// (src/components/topnav), with no save state in it -- the board header owns
// that -- and the `tl-root` class the module's stylesheets hang on.
//
// The links follow the person's page grants, as hints (topnav/workspaces.ts).
// Each page re-checks on the server, so a flipped prop gets a refusal, not data.

import type { ReactNode } from 'react';
import { ShellFrame } from '../../components/topnav/ShellFrame';
import type { NavPerms } from '../../components/topnav/workspaces';
import type { PageGrants } from '@/domain/pages';

export interface TimelinesShellProps {
  children: ReactNode;
  /** The person's level on every page: which links each workspace offers. */
  pages: PageGrants;
  /** The person is an administrator: the Administration icon is offered. */
  isAdmin?: boolean;
}

export function TimelinesShell({ children, pages, isAdmin = false }: TimelinesShellProps) {
  const perms: NavPerms = { pages, admin: isAdmin };
  return (
    <ShellFrame perms={perms} className="tl-root" mainClassName="tl-main">
      {children}
    </ShellFrame>
  );
}
