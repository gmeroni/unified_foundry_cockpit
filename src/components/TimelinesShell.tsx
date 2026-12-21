'use client';

// The Project Planning pages' frame: the same top bar the cockpit pages carry
// (src/components/topnav), with no save state in it -- the board header owns
// that -- and the `tl-root` class the module's stylesheets hang on.
//
// The links follow the person's grants, as hints: Delivery Monitor when the
// cockpit role is at least viewer, Project Planning always (this shell is only
// rendered behind a read grant), Settings for writers. Each page re-checks on the
// server, so a flipped prop gets a refusal, not data.

import type { ReactNode } from 'react';
import { ShellFrame } from './topnav/ShellFrame';
import type { NavPerms } from './topnav/workspaces';

export interface TimelinesShellProps {
  children: ReactNode;
  /** The person holds write on Project Planning: its settings are offered. */
  canWrite: boolean;
  /** The cockpit role is at least viewer: Financials and Delivery Monitor are offered. */
  canReadCockpit: boolean;
  /** The person is an administrator: the Administration icon is offered. */
  isAdmin?: boolean;
}

export function TimelinesShell({
  children,
  canWrite,
  canReadCockpit,
  isAdmin = false,
}: TimelinesShellProps) {
  const perms: NavPerms = {
    cockpit: canReadCockpit,
    planning: canWrite ? 'write' : 'read',
    admin: isAdmin,
  };
  return (
    <ShellFrame perms={perms} className="tl-root" mainClassName="tl-main">
      {children}
    </ShellFrame>
  );
}
