'use client';

// The Home list's data and its mutations, over the REST endpoints the board
// store does not own: GET and POST /api/timelines/boards and a board's /ops.
//
// A MUTATION IS ONE POST, THEN A RELOAD. Rename, archive, restore, delete and
// reorder are board ops sent to the board's own endpoint with the `rev` the list
// last saw; the list then re-reads rather than patching itself, so what it shows
// is always what the server holds (the summaries are derived server-side).
//
// EVERY MUTATION RETURNS A RESULT, NEVER THROWS. The caller turns `{ok:false}`
// into the sentence; the server's own `error` text is used when it sent one.

import { useCallback, useMemo } from 'react';
import type {
  BoardCopyReset,
  TlBoard,
  TlBoardOp,
  TlBoardSummary,
  TlOpResult,
} from '@/domain/timelines';
import { newOpId, postJson } from '../hooks/postJson';
import type { MutationResult } from '../hooks/postJson';
import { useJsonGet } from '../hooks/useJsonGet';
import type { JsonGet } from '../hooks/useJsonGet';

export type { MutationResult };

export interface BoardList {
  resource: JsonGet<{ boards: TlBoardSummary[] }>;
  boards: TlBoardSummary[];
  create(
    name: string,
    from?: { boardId: string; withRows: boolean; reset?: BoardCopyReset },
  ): Promise<MutationResult<TlBoard>>;
  applyOps(boardId: string, rev: number, ops: TlBoardOp[]): Promise<MutationResult>;
  rename(b: TlBoardSummary, name: string): Promise<MutationResult>;
  archive(b: TlBoardSummary): Promise<MutationResult>;
  restore(b: TlBoardSummary): Promise<MutationResult>;
  remove(b: TlBoardSummary): Promise<MutationResult>;
  setPosition(boardId: string, rev: number, from: number, to: number): Promise<MutationResult>;
}

const EMPTY: TlBoardSummary[] = [];

export function useBoardList(): BoardList {
  const resource = useJsonGet<{ boards: TlBoardSummary[] }>('/api/timelines/boards');
  const { reload } = resource;
  const boards = resource.data?.boards ?? EMPTY;

  const applyOps = useCallback(
    async (boardId: string, rev: number, ops: TlBoardOp[]): Promise<MutationResult> => {
      const out = await postJson<TlOpResult>(
        `/api/timelines/boards/${encodeURIComponent(boardId)}/ops`,
        {
          opId: newOpId(),
          baseRev: rev,
          ops,
        },
      );
      if (!out.ok) return out;
      const rejected = out.value.rejected[0];
      if (rejected) return { ok: false, message: rejected.reason };
      if (out.value.conflicts.length > 0) {
        return {
          ok: false,
          message: 'Someone else changed this board. Their version is shown now; try again.',
        };
      }
      reload();
      return { ok: true, value: undefined };
    },
    [reload],
  );

  return useMemo<BoardList>(
    () => ({
      resource,
      boards,
      applyOps,
      async create(name, from) {
        const out = await postJson<{ board: TlBoard }>('/api/timelines/boards', {
          opId: newOpId(),
          name,
          ...(from ? { from } : {}),
        });
        if (!out.ok) return out;
        reload();
        return { ok: true, value: out.value.board };
      },
      rename: (b, name) =>
        applyOps(b.id, b.rev, [
          { kind: 'board.update', fields: { name: { from: b.name, to: name } } },
        ]),
      archive: (b) => applyOps(b.id, b.rev, [{ kind: 'board.archive' }]),
      restore: (b) => applyOps(b.id, b.rev, [{ kind: 'board.restore' }]),
      remove: (b) => applyOps(b.id, b.rev, [{ kind: 'board.delete' }]),
      setPosition: (boardId, rev, from, to) =>
        applyOps(boardId, rev, [{ kind: 'board.update', fields: { position: { from, to } } }]),
    }),
    [resource, boards, applyOps, reload],
  );
}
