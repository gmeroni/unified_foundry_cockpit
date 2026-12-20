'use client';

// The signed-in person's NavPerms, for anything under a shell that needs to offer
// or withhold a link (the Planning settings tabs, a "go to" link in an empty
// state). Both shells provide it: AppShell on cockpit pages, TimelinesShell on
// Project Planning pages, and the admin frame on /admin.
//
// A HINT, NOT A CONTROL, like every prop it comes from: see workspaces.ts.

import { createContext, useContext } from 'react';
import { NO_PERMS, type NavPerms } from './workspaces';

export const NavPermsContext = createContext<NavPerms>(NO_PERMS);

export function useNavPerms(): NavPerms {
  return useContext(NavPermsContext);
}
