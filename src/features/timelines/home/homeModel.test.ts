// The Home list's pure logic: the headline claim, filters, sort and reorder.
// Board names are invented.

import { describe, expect, it } from 'vitest';
import type { TlBoardSummary } from '@/domain/timelines';
import {
  activityHref,
  archivedCount,
  boardHref,
  filterBoards,
  homeBackLabel,
  homeHeadline,
  homeHref,
  movePositions,
  parseHomeOrigin,
  sortBoards,
} from './homeModel';

function board(over: Partial<TlBoardSummary> & { id: string }): TlBoardSummary {
  return {
    name: over.id,
    functionalContactId: null,
    backendContactId: null,
    frontendContactId: null,
    position: 1000,
    start: null,
    end: null,
    pct: 0,
    status: null,
    leafCount: 0,
    doneCount: 0,
    overdueCount: 0,
    dueIn14Count: 0,
    effortTenths: null,
    missingEffortCount: 0,
    archived: false,
    quotationIds: [],
    rev: 1,
    ...over,
  };
}

const none = () => '';

describe('homeHeadline', () => {
  it('states the overdue claim and the note', () => {
    const h = homeHeadline([
      board({ id: 'a', overdueCount: 3, leafCount: 10, dueIn14Count: 2 }),
      board({ id: 'b', overdueCount: 1, leafCount: 5, dueIn14Count: 1 }),
      board({ id: 'c', leafCount: 4 }),
    ]);
    expect(h.title).toBe('4 items are overdue across 2 boards');
    expect(h.note).toBe('3 boards \u00b7 19 items \u00b7 3 due in the next 14 days');
  });

  it('uses the singular forms', () => {
    const h = homeHeadline([board({ id: 'a', overdueCount: 1, leafCount: 1 })]);
    expect(h.title).toBe('1 item is overdue across 1 board');
  });

  it('says every board is on schedule when nothing is overdue', () => {
    expect(homeHeadline([board({ id: 'a', leafCount: 2 })]).title).toBe(
      'Every board is on schedule',
    );
  });

  it('says there are no boards, ignoring archived ones', () => {
    expect(homeHeadline([]).title).toBe('No boards yet');
    expect(homeHeadline([board({ id: 'a', archived: true })]).title).toBe('No boards yet');
  });
});

describe('filterBoards', () => {
  const boards = [board({ id: 'Harbour Intake' }), board({ id: 'Quay Wall', archived: true })];
  it('hides archived boards unless asked', () => {
    expect(filterBoards(boards, { query: '', showArchived: false }).map((b) => b.id)).toEqual([
      'Harbour Intake',
    ]);
    expect(archivedCount(boards)).toBe(1);
    expect(filterBoards(boards, { query: '', showArchived: true })).toHaveLength(2);
  });
  it('matches the name case-insensitively', () => {
    expect(filterBoards(boards, { query: ' quay', showArchived: true }).map((b) => b.id)).toEqual([
      'Quay Wall',
    ]);
  });
});

describe('sortBoards', () => {
  const boards = [
    board({ id: 'a', position: 3000, overdueCount: 1, end: '2027-04-30' }),
    board({ id: 'b', position: 1000, overdueCount: 5 }),
    board({ id: 'c', position: 2000, overdueCount: 3, end: '2027-01-12' }),
  ];
  it('defaults to the shared position order', () => {
    expect(sortBoards(boards, null, none).map((b) => b.id)).toEqual(['b', 'c', 'a']);
  });
  it('sorts by a column in either direction', () => {
    expect(
      sortBoards(boards, { key: 'overdue', direction: 'desc' }, none).map((b) => b.id),
    ).toEqual(['b', 'c', 'a']);
    expect(sortBoards(boards, { key: 'overdue', direction: 'asc' }, none).map((b) => b.id)).toEqual(
      ['a', 'c', 'b'],
    );
  });
  it('keeps blanks last in both directions', () => {
    expect(sortBoards(boards, { key: 'dates', direction: 'asc' }, none).map((b) => b.id)).toEqual([
      'c',
      'a',
      'b',
    ]);
    expect(sortBoards(boards, { key: 'dates', direction: 'desc' }, none).map((b) => b.id)).toEqual([
      'a',
      'c',
      'b',
    ]);
  });
  it('sorts by total effort, a board with no estimate last both ways', () => {
    const efforts = [
      board({ id: 'x', position: 1000 }),
      board({ id: 'y', position: 2000, effortTenths: 125 }),
      board({ id: 'z', position: 3000, effortTenths: 5 }),
      board({ id: 'w', position: 4000, effortTenths: 0 }),
    ];
    const ids = (direction: 'asc' | 'desc') =>
      sortBoards(efforts, { key: 'effort', direction }, none).map((b) => b.id);
    expect(ids('asc')).toEqual(['w', 'z', 'y', 'x']);
    expect(ids('desc')).toEqual(['y', 'z', 'w', 'x']);
  });
  it('sorts by the first filled key contact (Functional, Backend, Frontend), none last', () => {
    const names: Record<string, string> = { p1: 'Bea', p2: 'Ada', p3: 'Cy' };
    const name = (id: string) => names[id] ?? '';
    const list = [
      board({ id: 'none', position: 1000 }),
      // Backend Ada sorts here only because Functional is empty.
      board({ id: 'back', position: 2000, backendContactId: 'p2', frontendContactId: 'p3' }),
      board({ id: 'func', position: 3000, functionalContactId: 'p1', backendContactId: 'p2' }),
      board({ id: 'front', position: 4000, frontendContactId: 'p3' }),
    ];
    const ids = (direction: 'asc' | 'desc') =>
      sortBoards(list, { key: 'contacts', direction }, name).map((b) => b.id);
    expect(ids('asc')).toEqual(['back', 'func', 'front', 'none']);
    expect(ids('desc')).toEqual(['front', 'func', 'back', 'none']);
  });
});

describe('movePositions', () => {
  const order = [
    board({ id: 'a', position: 1000 }),
    board({ id: 'b', position: 2000 }),
    board({ id: 'c', position: 3000 }),
  ];
  it('moves into the gap with one update', () => {
    expect(movePositions(order, 'c', 'up')).toEqual([
      { boardId: 'c', rev: 1, from: 3000, to: 1500 },
    ]);
    expect(movePositions(order, 'a', 'down')).toEqual([
      { boardId: 'a', rev: 1, from: 1000, to: 2500 },
    ]);
  });
  it('steps past the end by 1000', () => {
    expect(movePositions(order, 'b', 'up')).toEqual([{ boardId: 'b', rev: 1, from: 2000, to: 0 }]);
    expect(movePositions(order, 'b', 'down')).toEqual([
      { boardId: 'b', rev: 1, from: 2000, to: 4000 },
    ]);
  });
  it('swaps when no integer fits between the neighbours', () => {
    const tight = [
      board({ id: 'a', position: 1 }),
      board({ id: 'b', position: 2 }),
      board({ id: 'c', position: 3 }),
    ];
    expect(movePositions(tight, 'c', 'up')).toEqual([
      { boardId: 'c', rev: 1, from: 3, to: 2 },
      { boardId: 'b', rev: 1, from: 2, to: 3 },
    ]);
  });
  it('does nothing at the edges or for an unknown board', () => {
    expect(movePositions(order, 'a', 'up')).toEqual([]);
    expect(movePositions(order, 'c', 'down')).toEqual([]);
    expect(movePositions(order, 'zz', 'up')).toEqual([]);
  });
});

describe('the way back from a plan', () => {
  const q = (s: string) => new URLSearchParams(s);

  it('reads only portfolio from ?from=, and everything else is List', () => {
    expect(parseHomeOrigin(q('from=portfolio'))).toBe('portfolio');
    expect(parseHomeOrigin(q(''))).toBe('list');
    expect(parseHomeOrigin(q('from=list'))).toBe('list');
    expect(parseHomeOrigin(q('from=https://evil.example'))).toBe('list');
    expect(parseHomeOrigin(q('from=Portfolio'))).toBe('list');
    expect(parseHomeOrigin(q('view=portfolio'))).toBe('list');
  });

  it('returns to the tab it came from, and never outside /timelines', () => {
    expect(homeHref('list')).toBe('/timelines');
    expect(homeHref('portfolio')).toBe('/timelines?view=portfolio');
  });

  it('builds plan links that encode the id and carry from only for Portfolio', () => {
    expect(boardHref('b1')).toBe('/timelines/b1');
    expect(boardHref('b1', 'list')).toBe('/timelines/b1');
    expect(boardHref('a/b c', 'portfolio')).toBe('/timelines/a%2Fb%20c?from=portfolio');
  });

  it('keeps the plan\u2019s own params beside the origin', () => {
    expect(boardHref('b1', 'portfolio', { row: 'r 1' })).toBe(
      '/timelines/b1?row=r+1&from=portfolio',
    );
    expect(boardHref('b1', 'list', { row: 'r1' })).toBe('/timelines/b1?row=r1');
    expect(boardHref('b1', 'list', { from: 'portfolio' })).toBe('/timelines/b1');
  });

  it('names the way back after the tab it returns to', () => {
    expect(homeBackLabel('list')).toEqual({ short: 'Boards', long: 'Back to boards' });
    expect(homeBackLabel('portfolio')).toEqual({ short: 'Portfolio', long: 'Back to portfolio' });
  });

  it('keeps the origin on the Activity round trip', () => {
    expect(activityHref('b1', 'portfolio')).toBe('/timelines/b1/activity?from=portfolio');
    expect(activityHref('b1', 'list')).toBe('/timelines/b1/activity');
  });
});
