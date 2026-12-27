// The print header's words (RQ-0013), over a small tree with invented rows.

import { describe, expect, it } from 'vitest';
import type { TlPerson } from '@/domain/timelines';
import { buildTree } from '@/features/timelines/engine';
import { leaf, row } from '@/features/timelines/engine/testkit';
import { collapsedForLevel } from './levels';
import type { PrintInput } from './printModel';
import { printSummary, safeFileStem, zonedParts } from './printModel';

// g1 > item a > sub a1 ; g1 > leaf b ; g2 (empty group, a leaf)
const tree = buildTree([
  row({ id: 'g1', level: 1, num: 1 }),
  row({ id: 'a', level: 2, parentId: 'g1', num: 2, position: 0 }),
  leaf('a1', 'a', 0, 2, { num: 3, level: 3 }),
  leaf('b', 'g1', 0, 2, { num: 4, position: 1 }),
  row({ id: 'g2', level: 1, num: 5 }),
]);

const person: TlPerson = {
  id: 'p1',
  name: 'Person A',
  fullName: null,
  areaId: null,
  role: null,
  kind: 'member',
  color: null,
  active: true,
};

// 16:05 UTC on 22 Dec 2026 is 17:05 in Rome (CET, +1).
const NOW = new Date('2026-12-22T16:05:00Z');

const input = (over: Partial<PrintInput> = {}): PrintInput => ({
  boardName: 'Launch plan',
  now: NOW,
  timeZone: 'Europe/Rome',
  dateFormat: 'dmy2',
  view: 'table',
  filter: {},
  people: new Map([['p1', person]]),
  hiddenColumns: [],
  cockpit: true,
  collapsed: [],
  tree,
  sort: null,
  ...over,
});

describe('printSummary: title, time and file name', () => {
  it('names the board and the export time in the person\u2019s format, in Rome time', () => {
    const s = printSummary(input());
    expect(s.title).toBe('Launch plan');
    expect(s.exportedAt).toBe('22/12/26 17:05');
    expect(printSummary(input({ dateFormat: 'iso' })).exportedAt).toBe('2026-12-22 17:05');
  });

  it('dates the file name in the workspace zone, ISO, after a sanitised board name', () => {
    expect(printSummary(input()).fileName).toBe('Launch plan - 2026-12-22');
    // 23:30 UTC is already the next day in Rome.
    const late = printSummary(input({ now: new Date('2026-12-22T23:30:00Z') }));
    expect(late.fileName).toBe('Launch plan - 2026-12-23');
    expect(printSummary(input({ boardName: ' Q1: R&D / "Ops"? ' })).fileName).toBe(
      'Q1 R&D Ops - 2026-12-22',
    );
    expect(printSummary(input({ boardName: '   ' })).fileName).toBe('Untitled board - 2026-12-22');
  });
});

describe('printSummary: filters', () => {
  it('no filters gives "No filters"', () => {
    expect(printSummary(input()).filters).toEqual(['No filters']);
  });

  it('lists search, owner, status and column filters in order, by label', () => {
    const s = printSummary(
      input({
        filter: {
          columns: { tags: ['beta'] },
          statuses: ['late'],
          owners: ['p1'],
          text: 'kick',
        },
      }),
    );
    expect(s.filters).toEqual([
      'Search: \u201ckick\u201d',
      'Owner: Person A',
      'Status: Late',
      'Tags: beta',
    ]);
  });
});

describe('printSummary: columns', () => {
  it('Table excludes hidden columns and follows the catalogue order', () => {
    const s = printSummary(input({ hiddenColumns: ['ado', 'sprint', 'owner', 'tags'] }));
    expect(s.columns).toEqual([
      'ID',
      'Name',
      'Status',
      'Start',
      'End',
      '% done',
      'Effort MD',
      'Duration',
      'Days left',
      'Co-owner',
      'Dependencies',
      'Successors',
      'DevOps',
    ]);
    expect(s.columnsNote).toBeNull();
  });

  it("Table prints the columns in the person's order", () => {
    const s = printSummary(
      input({
        hiddenColumns: ['ado', 'devops', 'successors', 'duration', 'daysLeft', 'coOwner'],
        columnOrder: ['end', 'owner'],
      }),
    );
    expect(s.columns.slice(0, 6)).toEqual(['ID', 'Name', 'End', 'Owner', 'Status', 'Start']);
  });

  it('drops DevOps for a viewer who is not a cockpit reader, whatever the prefs say', () => {
    expect(printSummary(input({ cockpit: false })).columns).not.toContain('DevOps');
    expect(printSummary(input({ cockpit: true })).columns).toContain('DevOps');
  });

  it('Split gives ID and Name only and says why; Gantt gives Name', () => {
    const split = printSummary(input({ view: 'split', hiddenColumns: [] }));
    expect(split.view).toBe('Split');
    expect(split.columns).toEqual(['ID', 'Name']);
    expect(split.columnsNote).toMatch(/beside the Gantt/);
    const gantt = printSummary(input({ view: 'gantt' }));
    expect(gantt.view).toBe('Gantt');
    expect(gantt.columns).toEqual(['Name']);
  });
});

describe('printSummary: levels', () => {
  it('names level 1, 2 and 3', () => {
    expect(printSummary(input({ collapsed: collapsedForLevel(tree, 1) })).levels).toBe(
      'Level 1 shown',
    );
    expect(printSummary(input({ collapsed: collapsedForLevel(tree, 2) })).levels).toBe(
      'Levels 1-2 shown',
    );
    expect(printSummary(input({ collapsed: [] })).levels).toBe('All levels shown');
  });

  it('a mixed collapse is custom, with its count', () => {
    expect(printSummary(input({ collapsed: ['g1'] })).levels).toBe(
      'Custom collapse (1 row collapsed)',
    );
  });

  it('ignores collapsed ids that no longer name a container', () => {
    expect(printSummary(input({ collapsed: ['a', 'gone', 'b'] })).levels).toBe('Levels 1-2 shown');
  });

  it('under a filter says collapse is off, as the row model does', () => {
    const s = printSummary(input({ collapsed: collapsedForLevel(tree, 1), filter: { text: 'x' } }));
    expect(s.levels).toMatch(/collapse is off while a filter is on/);
  });
});

describe('printSummary: sort', () => {
  it('board order with no sort, else the column label and direction', () => {
    expect(printSummary(input()).sort).toBe('Board order');
    expect(printSummary(input({ sort: { column: 'end', direction: 'desc' } })).sort).toBe(
      'End, descending',
    );
    expect(printSummary(input({ sort: { column: 'pct', direction: 'asc' } })).sort).toBe(
      '% done, ascending',
    );
  });
});

describe('helpers', () => {
  it('zonedParts falls back to UTC for an unknown zone', () => {
    expect(zonedParts(NOW, 'Not/AZone')).toEqual({ day: '2026-12-22', time: '16:05' });
  });

  it('safeFileStem strips refused characters, trailing dots and caps the length', () => {
    expect(safeFileStem('a<b>c|d*e')).toBe('a b c d e');
    expect(safeFileStem('Plan...')).toBe('Plan');
    expect(safeFileStem('x'.repeat(300))).toHaveLength(100);
    expect(safeFileStem('???')).toBe('Board');
  });
});
