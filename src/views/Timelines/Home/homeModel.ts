// The Home list's logic, pure (design.md §3.2, §11.1, §11.6): the headline claim,
// search and archive filtering, the viewer's own sort, and what a "Move up" or
// "Move down" asks the server for.
//
// CLAIMS, NOT LABELS. The h1 states the worst fact ("54 items are overdue across
// 9 boards") and says "Every board is on schedule" when there is none, so the page
// answers the one question a lead opens it with.
//
// ORDER IS SHARED, SORT IS PRIVATE. The default order is the boards' `position`,
// the same for everyone. A header sort overrides it for this viewer only and turns
// reordering off, because a drag in a sorted list would not mean what it shows.

import type { TlBoardSummary } from '@/domain/timelines';
import { plural } from '../ui/toastModel';

export interface HomeHeadline {
  title: string;
  note: string | null;
}

export function homeHeadline(boards: readonly TlBoardSummary[]): HomeHeadline {
  const live = boards.filter((b) => !b.archived);
  if (live.length === 0) return { title: 'No boards yet', note: null };
  const overdue = live.reduce((n, b) => n + b.overdueCount, 0);
  const overdueBoards = live.filter((b) => b.overdueCount > 0).length;
  const items = live.reduce((n, b) => n + b.leafCount, 0);
  const due = live.reduce((n, b) => n + b.dueIn14Count, 0);
  const title =
    overdue > 0
      ? `${overdue} ${overdue === 1 ? 'item is' : 'items are'} overdue across ${plural(overdueBoards, 'board')}`
      : 'Every board is on schedule';
  return {
    title,
    note: `${plural(live.length, 'board')} \u00b7 ${plural(items, 'item')} \u00b7 ${due} due in the next 14 days`,
  };
}

export type HomeSortKey =
  | 'name'
  | 'lead'
  | 'dates'
  | 'pct'
  | 'overdue'
  | 'due'
  | 'items'
  | 'effort';

export interface HomeSort {
  key: HomeSortKey;
  direction: 'asc' | 'desc';
}

export interface HomeFilter {
  query: string;
  showArchived: boolean;
}

export function archivedCount(boards: readonly TlBoardSummary[]): number {
  return boards.filter((b) => b.archived).length;
}

export function filterBoards(boards: readonly TlBoardSummary[], f: HomeFilter): TlBoardSummary[] {
  const q = f.query.trim().toLowerCase();
  return boards.filter(
    (b) => (f.showArchived || !b.archived) && (q === '' || b.name.toLowerCase().includes(q)),
  );
}

export function sortBoards(
  boards: readonly TlBoardSummary[],
  sort: HomeSort | null,
  leadName: (id: string | null) => string,
): TlBoardSummary[] {
  const byPosition = [...boards].sort(
    (a, b) => a.position - b.position || a.name.localeCompare(b.name),
  );
  if (!sort) return byPosition;
  const sign = sort.direction === 'asc' ? 1 : -1;
  const value = (b: TlBoardSummary): string | number => {
    switch (sort.key) {
      case 'name':
        return b.name.toLowerCase();
      case 'lead':
        return leadName(b.leadId).toLowerCase();
      case 'dates':
        return b.end ?? '';
      case 'pct':
        return b.pct;
      case 'overdue':
        return b.overdueCount;
      case 'due':
        return b.dueIn14Count;
      case 'items':
        return b.leafCount;
      case 'effort':
        return b.effortTenths ?? '';
    }
  };
  return byPosition.sort((a, b) => {
    const x = value(a);
    const y = value(b);
    // Blanks (no dates, no lead, no estimate) go last in both directions, as in the table.
    if (x === '' && y !== '') return 1;
    if (y === '' && x !== '') return -1;
    return x < y ? -sign : x > y ? sign : 0;
  });
}

export interface PositionUpdate {
  boardId: string;
  rev: number;
  from: number;
  to: number;
}

/**
 * The board.update position changes that move `id` one place up or down among
 * the boards in `order` (position order, archived included so the shared order
 * stays whole). One update when a free integer exists between the neighbours,
 * else the two boards swap positions.
 */
export function movePositions(
  order: readonly TlBoardSummary[],
  id: string,
  dir: 'up' | 'down',
): PositionUpdate[] {
  const i = order.findIndex((b) => b.id === id);
  const j = dir === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= order.length) return [];
  const me = order[i];
  const other = order[j];
  const beyond = order[dir === 'up' ? j - 1 : j + 1];
  const target =
    beyond === undefined
      ? dir === 'up'
        ? other.position - 1000
        : other.position + 1000
      : Math.floor((other.position + beyond.position) / 2);
  const free = target !== other.position && target !== (beyond?.position ?? Number.NaN);
  if (free) return [{ boardId: me.id, rev: me.rev, from: me.position, to: target }];
  return [
    { boardId: me.id, rev: me.rev, from: me.position, to: other.position },
    { boardId: other.id, rev: other.rev, from: other.position, to: me.position },
  ];
}
