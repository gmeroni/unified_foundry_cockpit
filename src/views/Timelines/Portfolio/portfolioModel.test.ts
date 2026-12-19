// Portfolio model: board bars from leaves, groups and items beneath, filters,
// collapse, axis, links. Invented data.

import { describe, expect, it } from 'vitest';
import {
  buildLinks,
  buildPortfolioAxis,
  buildPortfolioLines,
  chunkRanges,
  emptyFilter,
} from './portfolioModel';
import type { PBoard, PRow, PortfolioData } from './portfolioModel';

const board = (id: string, name: string, position: number, over: Partial<PBoard> = {}): PBoard => ({
  id,
  name,
  leadId: null,
  position,
  archived: false,
  workingDays: 31,
  ...over,
});
let n = 0;
const row = (over: Partial<PRow> & { id: string; boardId: string }): PRow => {
  n += 1;
  return {
    parentId: null,
    level: 1,
    position: n * 1000,
    num: n,
    name: over.id,
    ownerId: null,
    coOwnerId: null,
    status: 'not-started',
    statusOverride: null,
    start: null,
    end: null,
    pct: 0,
    milestone: false,
    ...over,
  };
};

const data: PortfolioData = {
  boards: [
    board('b2', 'Pier Works', 2000),
    board('b1', 'Harbour Intake', 1000),
    board('b9', 'Old', 3000, { archived: true }),
  ],
  rows: [
    row({ id: 'g1', boardId: 'b1' }),
    row({
      id: 'i1',
      boardId: 'b1',
      parentId: 'g1',
      level: 2,
      start: '2026-03-02',
      end: '2026-03-06',
      status: 'done',
      pct: 100,
      ownerId: 'p1',
    }),
    row({
      id: 'i2',
      boardId: 'b1',
      parentId: 'g1',
      level: 2,
      start: '2026-03-09',
      end: '2026-03-13',
      status: 'in-progress',
      pct: 40,
      ownerId: 'p2',
    }),
    row({ id: 'g2', boardId: 'b2' }),
    row({
      id: 'j1',
      boardId: 'b2',
      parentId: 'g2',
      level: 2,
      start: '2026-04-01',
      end: '2026-04-10',
      ownerId: 'p1',
    }),
  ],
  deps: [{ boardId: 'b1', predId: 'i1', succId: 'i2', type: 'FS', lagDays: 0 }],
};

describe('buildPortfolioLines', () => {
  const lines = buildPortfolioLines(data, emptyFilter(), new Set(), '2026-03-04');

  it('lists boards in position order, each followed by its groups and items; archived boards are left out', () => {
    expect(lines.map((l) => [l.kind, l.name])).toEqual([
      ['board', 'Harbour Intake'],
      ['group', 'g1'],
      ['item', 'i1'],
      ['item', 'i2'],
      ['board', 'Pier Works'],
      ['group', 'g2'],
      ['item', 'j1'],
    ]);
  });

  it('derives the board bar from its leaves', () => {
    const b = lines[0];
    expect(b.start).toBe('2026-03-02');
    expect(b.end).toBe('2026-03-13');
    expect(b.pct).toBe(70);
    expect(b.status).toBe('in-progress');
  });

  it('flags a board late when a leaf is', () => {
    const l = buildPortfolioLines(data, emptyFilter(), new Set(), '2026-03-20');
    expect(l[0].late).toBe(true);
  });

  it('hides the children of a collapsed board', () => {
    const l = buildPortfolioLines(data, emptyFilter(), new Set(['b1']), '2026-03-04');
    expect(l.map((x) => x.kind)).toEqual(['board', 'board', 'group', 'item']);
    expect(l[0].collapsed).toBe(true);
  });

  it('filters by owner and drops boards with no match', () => {
    const l = buildPortfolioLines(
      data,
      { ...emptyFilter(), owners: ['p2'] },
      new Set(),
      '2026-03-04',
    );
    expect(l.map((x) => x.name)).toEqual(['Harbour Intake', 'g1', 'i2']);
  });

  it('filters by board and by status', () => {
    expect(
      buildPortfolioLines(data, { ...emptyFilter(), boards: ['b2'] }, new Set(), '2026-03-04').map(
        (x) => x.name,
      ),
    ).toEqual(['Pier Works', 'g2', 'j1']);
    expect(
      buildPortfolioLines(
        data,
        { ...emptyFilter(), statuses: ['done'] },
        new Set(),
        '2026-03-04',
      ).map((x) => x.name),
    ).toEqual(['Harbour Intake', 'g1', 'i1']);
  });
});

describe('axis and links', () => {
  const lines = buildPortfolioLines(data, emptyFilter(), new Set(), '2026-03-04');
  const axis = buildPortfolioAxis(lines, '2026-03-04');

  it('pads to whole weeks from a Monday and places today', () => {
    expect(axis).not.toBeNull();
    expect(axis?.days).toBe(Math.ceil(axis!.days / 7) * 7);
    expect(axis?.todayX).toBe(2 * 3);
    expect(axis?.months[0].label).toBe('Mar 2026');
  });

  it('is null when nothing has a date', () => {
    expect(buildPortfolioAxis([], '2026-03-04')).toBeNull();
  });

  it('draws a link between two listed rows and marks a violated one', () => {
    const links = buildLinks(lines, data.deps, axis!, data);
    expect(links).toHaveLength(1);
    expect(links[0].violated).toBe(false);
    const bad = buildLinks(lines, [{ ...data.deps[0], predId: 'i2', succId: 'i1' }], axis!, data);
    expect(bad[0].violated).toBe(true);
  });

  it('cuts lines into chunks', () => {
    expect(chunkRanges(5, 2)).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 },
      { from: 4, to: 5 },
    ]);
  });
});
