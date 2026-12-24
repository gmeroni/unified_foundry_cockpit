'use client';

// The polling hook: wires the board's (and, when mounted, the workspace's) store
// to the rules in syncController.ts. All it adds is React lifecycle and the real
// document and window. What a poll DOES (apply remote changes, reset, board-gone)
// is the store's sync().
//
// LIVE MODE (RQ-0022) is the board's alone: the controller reads `live` from the
// board store's last answer and asks it to hold; the workspace feed stays on the
// 15 s tick (`background`). A store change to `live` or `dragging` wakes the
// controller, so a drag that ends resumes live sync at once.
//
// ONE REQUEST AS SOON AS THE BOARD IS READY (RQ-0022), so the tab is on the
// board's presence list, and learns who else is, at once rather than at the
// first 15 s tick.

import { useContext, useEffect } from 'react';
import { BoardContext, WorkspaceContext } from './contexts';
import { startSyncController } from './syncController';
import type { SyncEnv } from './syncController';

/** Polls the surrounding BoardProvider's store. `env` is for tests. */
export function useBoardSync(env?: SyncEnv): void {
  const board = useContext(BoardContext);
  const workspace = useContext(WorkspaceContext);

  useEffect(() => {
    if (!board) return;
    const realEnv: SyncEnv = env ?? {
      doc: document,
      win: window,
      now: () => Date.now(),
    };
    let greeted = false;
    const greet = (): void => {
      if (greeted || board.getState().status !== 'ready') return;
      greeted = true;
      void board.getState().sync();
    };
    const stopGreeting = board.subscribe(greet);
    greet();
    const stop = startSyncController({
      env: realEnv,
      isDragging: () => board.getState().dragging,
      isLive: () => board.getState().live,
      run: (mode) => board.getState().sync({ wait: mode === 'live' }),
      background: () => {
        void workspace?.getState().sync();
      },
      abort: () => board.getState().endLive(),
      subscribe: (wake) =>
        board.subscribe((s, prev) => {
          if (s.live !== prev.live || s.dragging !== prev.dragging) wake();
        }),
    });
    return () => {
      stopGreeting();
      stop();
    };
  }, [board, workspace, env]);
}
