'use client';

// The polling hook: wires the board's (and, when mounted, the workspace's) store
// to the rules in syncController.ts. All it adds is React lifecycle and the real
// document and window. What a poll DOES (apply remote changes, reset, board-gone)
// is the store's sync().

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
    return startSyncController({
      env: realEnv,
      isDragging: () => board.getState().dragging,
      run: () => {
        void board.getState().sync();
        void workspace?.getState().sync();
      },
    });
  }, [board, workspace, env]);
}
