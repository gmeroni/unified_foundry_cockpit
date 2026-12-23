'use client';

// Holds the workspace store (people, areas, budget groups, settings) in React
// context. One per tab: mount it above every BoardProvider so boards can read
// people and the board sync hook can poll the workspace feed too. Selector rules
// are the same as BoardProvider's.

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { WorkspaceContext } from './contexts';
import { createWorkspaceStore } from './workspaceStore';
import type { WorkspaceStoreApi, WorkspaceStoreDeps } from './workspaceStore';

export interface WorkspaceProviderProps {
  children: ReactNode;
  deps?: WorkspaceStoreDeps;
  store?: WorkspaceStoreApi;
}

export function WorkspaceProvider({ children, deps, store }: WorkspaceProviderProps) {
  const [made] = useState<WorkspaceStoreApi>(() => store ?? createWorkspaceStore(deps));
  useEffect(() => {
    void made.getState().load();
  }, [made]);
  return <WorkspaceContext.Provider value={made}>{children}</WorkspaceContext.Provider>;
}
