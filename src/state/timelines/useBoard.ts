'use client';

// Selector hooks over the surrounding BoardProvider's store. Selector rules are
// in BoardProvider.tsx: return stable values (a map, a primitive), never a fresh
// array or object.

import { useContext } from 'react';
import { useStore } from 'zustand';
import type { BoardStoreApi } from './boardStore';
import { BoardContext } from './contexts';
import type { BoardStore } from './types';

/** The raw store, for imperative reads (`getState()`) in event handlers. */
export function useBoardApi(): BoardStoreApi {
  const api = useContext(BoardContext);
  if (!api) throw new Error('useBoard must be used inside a BoardProvider.');
  return api;
}

export function useBoard<T>(selector: (state: BoardStore) => T): T {
  return useStore(useBoardApi(), selector);
}
