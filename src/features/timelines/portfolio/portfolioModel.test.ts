// Portfolio model: board bars from leaves, groups and items beneath, filters,
// collapse (boards and groups), the Levels tree, axis, links. Invented data.

import { describe, expect, it } from 'vitest';
import {
  buildLinks,
  buildPortfolioAxis,
  buildPortfolioLines,
  buildTabularLines,
  sortTabularLines,
  chunkRanges,
  emptyFilter,
  portfolioColumnText,
  portfolioLevelTree,
} from './portfolioModel';
import { person } from '@/features/timelines/engine/testkit';
import type { PBoard, PRow, PortfolioData } from './portfolioModel';
import { collapsedForLevel, shownLevel } from '../board/levels';

const board = (id: string, name: string, position: number, over: Partial<PBoard> = {}): PBoard => ({
  id,
  name,
  functionalContactId: null,
  backendContactId: null,
  frontendContactId: null,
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

describe('group collapse', () => {
  it('hides the items of a collapsed group and keeps the group line', () => {
    const l = buildPortfolioLines(data, emptyFilter(), new Set(['g1']), '2026-03-04');
    expect(l.map((x) => [x.kind, x.name])).toEqual([
      ['board', 'Harbour Intake'],
      ['group', 'g1'],
      ['board', 'Pier Works'],
      ['group', 'g2'],
      ['item', 'j1'],
    ]);
    const g1 = l[1];
    expect(g1.collapsed).toBe(true);
    expect(g1.childCount).toBe(2);
    expect(l[3].collapsed).toBe(false);
  });

  it('counts only the items a filter keeps', () => {
    const l = buildPortfolioLines(
      data,
      { ...emptyFilter(), owners: ['p2'] },
      new Set(),
      '2026-03-04',
    );
    expect(l.find((x) => x.name === 'g1')?.childCount).toBe(1);
  });
});

describe('row filters narrow containers to their kept leaves', () => {
  const d: PortfolioData = {
    boards: [board('b1', 'Harbour', 1000)],
    rows: [
      row({ id: 'g', boardId: 'b1' }),
      row({
        id: 'a',
        boardId: 'b1',
        parentId: 'g',
        level: 2,
        ownerId: 'fn',
        start: '2026-01-01',
        end: '2026-01-05',
        pct: 0,
      }),
      row({
        id: 'b',
        boardId: 'b1',
        parentId: 'g',
        level: 2,
        ownerId: 'dv',
        start: '2026-01-06',
        end: '2026-01-09',
        pct: 50,
        status: 'in-progress',
      }),
      row({
        id: 'c',
        boardId: 'b1',
        parentId: 'g',
        level: 2,
        ownerId: 'dv',
        start: '2026-01-10',
        end: '2026-01-12',
        pct: 100,
        status: 'done',
      }),
    ],
    deps: [],
  };
  const group = (f: Parameters<typeof buildPortfolioLines>[1], today = '2026-02-01') =>
    buildPortfolioLines(d, f, new Set(), today).find((x) => x.name === 'g');

  it('draws the group over the kept leaves only (request example: 06-12 Jan)', () => {
    const g = group({ ...emptyFilter(), owners: ['dv'] });
    expect(g?.start).toBe('2026-01-06');
    expect(g?.end).toBe('2026-01-12');
    expect(g?.narrowed).toEqual({ kept: 2, total: 3 });
  });

  it('follows the kept leaves for % and late', () => {
    // today 01-07: a (hidden) is late, b is not.
    const g = group({ ...emptyFilter(), owners: ['dv'] }, '2026-01-07');
    expect(g?.pct).toBe(75);
    expect(g?.late).toBe(false);
    const all = group({ ...emptyFilter(), owners: ['fn'] }, '2026-01-07');
    expect(all?.late).toBe(true);
  });

  it('leaves every line unchanged without a row filter', () => {
    const g = group(emptyFilter());
    expect(g?.start).toBe('2026-01-01');
    expect(g?.end).toBe('2026-01-12');
    expect(g?.narrowed).toBeNull();
  });

  it('marks nothing when every leaf is kept', () => {
    const g = group({ ...emptyFilter(), owners: ['fn', 'dv'] });
    expect(g?.narrowed).toBeNull();
    expect(g?.start).toBe('2026-01-01');
  });
});

describe('portfolioLevelTree', () => {
  // data, plus: an empty group on b2, a sub-item under i1, and a row on the archived board.
  const wider: PortfolioData = {
    ...data,
    rows: [
      ...data.rows,
      row({ id: 'g3', boardId: 'b2' }),
      row({ id: 's1', boardId: 'b1', parentId: 'i1', level: 3 }),
      row({ id: 'gx', boardId: 'b9' }),
    ],
  };
  const tree = portfolioLevelTree(wider);

  it('puts boards at depth 1, groups at 2 and items at 3, in display order', () => {
    expect(tree.order).toEqual([
      { id: 'b1', level: 1 },
      { id: 'g1', level: 2 },
      { id: 'i1', level: 3 },
      { id: 'i2', level: 3 },
      { id: 'b2', level: 1 },
      { id: 'g2', level: 2 },
      { id: 'j1', level: 3 },
      { id: 'g3', level: 2 },
    ]);
  });

  it('treats items as leaves (sub-items are not listed), and an empty group as a leaf', () => {
    expect(tree.isLeaf('b1')).toBe(false);
    expect(tree.isLeaf('g1')).toBe(false);
    expect(tree.isLeaf('i1')).toBe(true);
    expect(tree.isLeaf('g3')).toBe(true);
    expect(tree.order.some((r) => r.id === 's1')).toBe(false);
  });

  it('leaves out archived boards and their rows', () => {
    expect(tree.order.some((r) => r.id === 'b9' || r.id === 'gx')).toBe(false);
  });

  it('gives level 1 = boards only, 2 = + groups, 3 = + items', () => {
    expect(collapsedForLevel(tree, 1)).toEqual(['b1', 'g1', 'b2', 'g2']);
    expect(collapsedForLevel(tree, 2)).toEqual(['g1', 'g2']);
    expect(collapsedForLevel(tree, 3)).toEqual([]);
    const at = (lv: 1 | 2 | 3) =>
      buildPortfolioLines(wider, emptyFilter(), new Set(collapsedForLevel(tree, lv)), '2026-03-04')
        .map((x) => x.kind)
        .join(',');
    expect(at(1)).toBe('board,board');
    expect(at(2)).toBe('board,group,board,group,group');
    expect(at(3)).toBe('board,group,item,item,board,group,item,group');
  });

  it('names the uniform level, and none once one row is toggled by hand', () => {
    expect(shownLevel(tree, [])).toBe(3);
    expect(shownLevel(tree, ['g1', 'g2'])).toBe(2);
    expect(shownLevel(tree, ['g2'])).toBeNull();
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

describe('portfolioColumnText (RQ-0020)', () => {
  const people = new Map([
    ['p1', person('p1', 'Person A')],
    ['p2', person('p2', 'Person B')],
    ['fx', person('fx', 'Functional F')],
    ['fe', person('fe', 'Frontend E')],
  ]);
  const ctx = { people, dateFormat: 'iso' as const };
  const withContacts: PortfolioData = {
    ...data,
    boards: data.boards.map((b) =>
      b.id === 'b1' ? { ...b, functionalContactId: 'fx', frontendContactId: 'fe' } : b,
    ),
    rows: data.rows.map((r) => (r.id === 'g1' ? { ...r, coOwnerId: 'p2', ownerId: 'p1' } : r)),
  };
  const ls = buildPortfolioLines(withContacts, emptyFilter(), new Set(), '2026-03-04');
  const text = (i: number, k: Parameters<typeof portfolioColumnText>[0]) =>
    portfolioColumnText(k, ls[i], ctx);

  it('a board line reads the earliest start, the latest end, the mean percent and the key contacts', () => {
    expect(text(0, 'start')).toBe('2026-03-02');
    expect(text(0, 'end')).toBe('2026-03-13');
    expect(text(0, 'pct')).toBe('70%');
    expect(text(0, 'owner')).toBe('Functional F, Frontend E');
    expect(text(0, 'coOwner')).toBe('');
    expect(ls[0]).toMatchObject({
      ownerId: null,
      contacts: [
        { label: 'Functional', personId: 'fx' },
        { label: 'Frontend', personId: 'fe' },
      ],
    });
    expect(ls[1]!.contacts).toEqual([]);
  });

  it('owner filters still act on rows, never on a board line', () => {
    const f = { ...emptyFilter(), owners: ['fx'] };
    expect(buildPortfolioLines(withContacts, f, new Set(), '2026-03-04')).toEqual([]);
  });

  it('a group line shows its own owner and co-owner', () => {
    expect(text(1, 'owner')).toBe('Person A');
    expect(text(1, 'coOwner')).toBe('Person B');
  });

  it('an item line shows its own owner', () => {
    expect(text(3, 'owner')).toBe('Person B');
  });

  it('status reads the label, with the Late mark when late', () => {
    expect(text(2, 'status')).toBe('Completed');
    const late = { ...ls[3], status: 'in-progress' as const, late: true };
    expect(portfolioColumnText('status', late, ctx)).toBe('In progress \u00b7 Late');
  });

  it('dates follow the date format', () => {
    expect(portfolioColumnText('start', ls[0], { people, dateFormat: 'dmy' })).toBe('02/03/2026');
  });

  it('no owner, no dates and a key the band does not offer give an empty string', () => {
    expect(portfolioColumnText('owner', ls[4], ctx)).toBe('');
    const none = { ...ls[0], start: null, end: null };
    expect(portfolioColumnText('start', none, ctx)).toBe('');
    expect(portfolioColumnText('end', none, ctx)).toBe('');
    expect(portfolioColumnText('effort', ls[0], ctx)).toBe('');
  });
});

describe('buildTabularLines (RQ-0019)', () => {
  const tdata: PortfolioData = {
    boards: [
      board('b2', 'Pier Works', 2000),
      board('b1', 'Harbour Intake', 1000),
      board('b3', 'Empty Yard', 2500),
      board('b9', 'Old', 3000, { archived: true }),
    ],
    rows: [
      row({ id: 'g1', boardId: 'b1', name: 'Group One', color: 'tl-group-3' }),
      row({
        id: 'i1',
        boardId: 'b1',
        parentId: 'g1',
        level: 2,
        name: 'Item A',
        start: '2026-03-02',
        end: '2026-03-06',
        ownerId: 'p1',
      }),
      row({ id: 'i2', boardId: 'b1', parentId: 'g1', level: 2, name: 'Item B' }),
      row({
        id: 's1',
        boardId: 'b1',
        parentId: 'i2',
        level: 3,
        name: 'Sub X',
        start: '2026-03-09',
        end: '2026-03-13',
        ownerId: 'p2',
        status: 'in-progress',
      }),
      row({
        id: 'g2',
        boardId: 'b1',
        name: 'Lone Group',
        start: '2026-03-16',
        end: '2026-03-17',
        coOwnerId: 'p1',
      }),
      row({
        id: 'j1',
        boardId: 'b2',
        name: 'Pier Group',
        start: '2026-04-01',
        end: '2026-04-10',
        ownerId: 'p2',
      }),
      row({ id: 'z1', boardId: 'b9', name: 'Archived' }),
    ],
    deps: [{ boardId: 'b1', predId: 'i1', succId: 's1', type: 'FS', lagDays: 0 }],
  };
  const all = buildTabularLines(tdata, emptyFilter(), '2026-03-04');

  it('emits one row per leaf, ancestors placed by level, sub-items listed, archived skipped', () => {
    expect(all.map((l) => l.path)).toEqual([
      ['Harbour Intake', 'Group One', 'Item A', ''],
      ['Harbour Intake', 'Group One', 'Item B', 'Sub X'],
      ['Harbour Intake', 'Lone Group', '', ''],
      ['Pier Works', 'Pier Group', '', ''],
      ['Empty Yard', '', '', ''],
    ]);
  });

  it('an unfiltered board with no rows is one project-only row', () => {
    const e = all[4];
    expect(e.kind).toBe('board');
    expect(e.rowId).toBeNull();
  });

  it('takes the hue of the level-1 ancestor', () => {
    expect(all[0].hue).toBe(all[1].hue);
    expect(all[0].hue).not.toBe(all[2].hue);
  });

  it('applies the owner, co-owner, status and board filters', () => {
    const run = (f: Partial<ReturnType<typeof emptyFilter>>) =>
      buildTabularLines(tdata, { ...emptyFilter(), ...f }, '2026-03-04').map((l) => l.name);
    expect(run({ owners: ['p2'] })).toEqual(['Sub X', 'Pier Group']);
    expect(run({ coOwners: ['p1'] })).toEqual(['Lone Group']);
    expect(run({ statuses: ['in-progress'] })).toEqual(['Sub X']);
    expect(run({ boards: ['b2'] })).toEqual(['Pier Group']);
  });

  it('skips a board with no matching leaf when a row filter is on', () => {
    const l = buildTabularLines(tdata, { ...emptyFilter(), owners: ['p1'] }, '2026-03-04');
    expect(l.every((x) => x.boardId === 'b1')).toBe(true);
  });

  it('feeds the axis and the links like any PLine list', () => {
    const axis = buildPortfolioAxis(all, '2026-03-04');
    expect(axis).not.toBeNull();
    const links = buildLinks(all, tdata.deps, axis!, tdata);
    expect(links).toHaveLength(1);
    expect([links[0].fromRow, links[0].toRow]).toEqual([0, 1]);
  });
});

describe('sortTabularLines (RQ-0019)', () => {
  const sdata: PortfolioData = {
    boards: [board('b1', 'Alpha', 1000), board('b2', 'Beta', 2000)],
    rows: [
      row({
        id: 'a',
        boardId: 'b1',
        name: 'a',
        start: '2026-03-10',
        end: '2026-03-11',
        ownerId: 'p2',
      }),
      row({ id: 'b', boardId: 'b1', name: 'b', ownerId: null }),
      row({
        id: 'c',
        boardId: 'b2',
        name: 'c',
        start: '2026-03-02',
        end: '2026-03-03',
        ownerId: 'p1',
      }),
      row({
        id: 'd',
        boardId: 'b2',
        name: 'd',
        start: '2026-03-02',
        end: '2026-03-04',
        ownerId: 'p1',
      }),
    ],
    deps: [],
  };
  const people = new Map([
    ['p1', person('p1', 'Ada')],
    ['p2', person('p2', 'Zed')],
  ]);
  const base = buildTabularLines(sdata, emptyFilter(), '2026-03-04');
  const names = (k: Parameters<typeof sortTabularLines>[1], d: 'asc' | 'desc') =>
    sortTabularLines(base, k, d, people).map((l) => l.name);

  it('sorts ascending and descending, empty values last in both', () => {
    expect(names('start', 'asc')).toEqual(['c', 'd', 'a', 'b']);
    expect(names('start', 'desc')).toEqual(['a', 'c', 'd', 'b']);
    expect(names('owner', 'asc')).toEqual(['c', 'd', 'a', 'b']);
    expect(names('owner', 'desc')).toEqual(['a', 'c', 'd', 'b']);
  });

  it('is stable on equal keys', () => {
    expect(names('end', 'asc').slice(0, 2)).toEqual(['c', 'd']);
    expect(names('project', 'desc')).toEqual(['c', 'd', 'a', 'b']);
  });

  it('does not touch the input, which is already the default order', () => {
    expect(base.map((l) => l.name)).toEqual(['a', 'b', 'c', 'd']);
  });
});
