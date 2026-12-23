'use client';

// The React contexts that hold the stores. Separate from the providers so the
// sync hook can read both without the providers importing each other.

import { createContext } from 'react';
import type { BoardStoreApi } from './boardStore';
import type { WorkspaceStoreApi } from './workspaceStore';

export const BoardContext = createContext<BoardStoreApi | null>(null);
export const WorkspaceContext = createContext<WorkspaceStoreApi | null>(null);
