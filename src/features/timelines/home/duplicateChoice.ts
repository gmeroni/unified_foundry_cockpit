// The Duplicate dialog's state (design.md §11.7) and the `from` it posts. The controls
// are DuplicateOptions.tsx; every flag off is the plain copy.

import type { BoardCopyReset } from '@/domain/timelines';

export interface DuplicateChoice {
  scope: 'groups' | 'items';
  reset: BoardCopyReset;
}

export const DEFAULT_DUPLICATE: DuplicateChoice = {
  scope: 'items',
  reset: { dates: false, owners: false, progress: false },
};

/** The `from` of POST /api/timelines/boards for this choice. */
export function duplicateFrom(boardId: string, c: DuplicateChoice) {
  return { boardId, withRows: c.scope === 'items', reset: c.reset };
}
