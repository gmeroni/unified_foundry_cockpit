'use client';

// Selector hooks over the surrounding WorkspaceProvider's store.

import { useContext } from 'react';
import { useStore } from 'zustand';
import { WorkspaceContext } from './contexts';
import type { WorkspaceStore } from './types';
import type { WorkspaceStoreApi } from './workspaceStore';

export function useWorkspaceApi(): WorkspaceStoreApi {
  const api = useContext(WorkspaceContext);
  if (!api) throw new Error('useWorkspace must be used inside a WorkspaceProvider.');
  return api;
}

export function useWorkspace<T>(selector: (state: WorkspaceStore) => T): T {
  return useStore(useWorkspaceApi(), selector);
}
