'use client';

/**
 * The row model for the open board, memoised over the store slices it reads.
 * Both panes call this with the same prefs, so they get the same entries; the
 * Board frame calls it once and passes the result down rather than letting
 * each pane rebuild it.
 */

import { useMemo } from 'react';
import { useBoard, useWorkspace } from '@/features/timelines/state';
import type { ViewPrefs } from '@/features/timelines/state';
import { buildRowModel } from './rowModel';
import type { RowModel } from './rowModel';

export function useRowModel(
  prefs: Pick<ViewPrefs, 'filter' | 'collapsed' | 'sort'>,
  canEdit: boolean,
): RowModel {
  const tree = useBoard((s) => s.tree);
  const derived = useBoard((s) => s.derived);
  const today = useBoard((s) => s.today);
  const workingDays = useBoard((s) => s.board?.workingDays ?? 31);
  const people = useWorkspace((s) => s.people);
  const { filter, collapsed, sort } = prefs;
  const collapsedSet = useMemo(() => new Set(collapsed), [collapsed]);
  return useMemo(
    () =>
      buildRowModel({
        tree,
        derived,
        people,
        today,
        workingDays,
        filter,
        collapsed: collapsedSet,
        sort,
        canEdit,
      }),
    [tree, derived, people, today, workingDays, filter, collapsedSet, sort, canEdit],
  );
}
