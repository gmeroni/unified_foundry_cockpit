'use client';

// Holds one board's store in React context and gives views a selector hook.
//
// THE STORE IS MADE ONCE PER boardId. Callers should give the provider a `key`
// of the board id (the route does) so a board switch is a fresh store, a fresh
// queue and a fresh history; a store reused across boards would apply one
// board's ops to another's rows.
//
// SELECTORS MUST RETURN STABLE VALUES. `useBoard(s => s.rows)` is fine;
// `useBoard(s => [...s.rows.values()])` builds a new array each call and
// re-renders forever. Select the map and derive in `useMemo`, or select several
// primitives.
//
// LOAD AND POLL START HERE. The provider calls load() on mount (idempotent under
// strict mode's double effect) and mounts the sync hook unless `sync={false}`.

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createBoardStore } from './boardStore';
import type { BoardStoreApi, BoardStoreDeps } from './boardStore';
import { BoardContext } from './contexts';
import { useBoardSync } from './useBoardSync';

function SyncMount(): null {
  useBoardSync();
  return null;
}

export interface BoardProviderProps {
  boardId: string;
  children: ReactNode;
  /** Poll the change feed. Default true. */
  sync?: boolean;
  /** Inject fetch, clock, clipboard, bus (tests). Read once. */
  deps?: BoardStoreDeps;
  /** Use an existing store instead of creating one (tests). */
  store?: BoardStoreApi;
}

export function BoardProvider({ boardId, children, sync = true, deps, store }: BoardProviderProps) {
  const [made] = useState<BoardStoreApi>(() => store ?? createBoardStore(boardId, deps));
  useEffect(() => {
    void made.getState().load();
  }, [made]);
  return (
    <BoardContext.Provider value={made}>
      {sync ? <SyncMount /> : null}
      {children}
    </BoardContext.Provider>
  );
}
