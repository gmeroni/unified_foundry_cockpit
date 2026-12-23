// The shared row model: order, heights and tops, collapse, filter visibility
// with filtered roll-ups, sibling sort with blanks last, and the writer-only
// add rows.

import { describe, expect, it } from 'vitest';
import type { TlRow } from '@/domain/timelines';
import { buildTree, deriveAll } from '@/features/timelines/engine';
import type { TlFilter } from '@/features/timelines/engine';
import { leaf, person, row, wd } from '@/features/timelines/engine/testkit';
import { buildRowModel, GROUP_H, ROW_H } from './rowModel';
import type { RowModelInput } from './rowModel';

const TODAY = wd(10);

function board(): TlRow[] {
  return [
    row({ id: 'g1', level: 1, num: 1, position: 1000, name: 'Discovery' }),
    leaf('a', 'g1', 0, 2, {
      num: 2,
      position: 1000,
      name: 'Stakeholder map',
      ownerId: 'p1',
      status: 'done',
      pct: 100,
    }),
    leaf('b', 'g1', 3, 6, {
      num: 3,
      position: 2000,
      name: 'Current state',
      ownerId: 'p2',
      pct: 40,
      status: 'in-progress',
    }),
    row({ id: 'g2', level: 1, num: 4, position: 2000, name: 'Build' }),
    leaf('c', 'g2', null, null, { num: 5, position: 1000, name: 'Undated task', ownerId: 'p1' }),
  ];
}

function input(over: Partial<RowModelInput> = {}): RowModelInput {
  const tree = buildTree(board());
  return {
    tree,
    derived: deriveAll(tree, TODAY),
    people: new Map([
      ['p1', person('p1', 'Person A')],
      ['p2', person('p2', 'Person B')],
    ]),
    today: TODAY,
    workingDays: 31,
    filter: {},
    collapsed: new Set(),
    sort: null,
    canEdit: true,
    ...over,
  };
}

const kinds = (m: ReturnType<typeof buildRowModel>) =>
  m.entries.map((e) => (e.kind === 'row' ? e.row.id : `${e.kind}`));

describe('buildRowModel', () => {
  it('lays rows out in display order with group footers and add rows', () => {
    const m = buildRowModel(input());
    expect(kinds(m)).toEqual([
      'g1',
      'a',
      'b',
      'add',
      'footer',
      'g2',
      'c',
      'add',
      'footer',
      'add-group',
    ]);
    expect(m.entries[0].height).toBe(GROUP_H);
    expect(m.entries[1]).toMatchObject({
      top: GROUP_H,
      height: ROW_H,
      posinset: 1,
      setsize: 2,
      groupId: 'g1',
    });
    expect(m.totalHeight).toBe(2 * GROUP_H + 8 * ROW_H);
    expect(m.indexOf.get('c')).toBe(6);
    expect(m.totalLeaves).toBe(3);
  });

  it('readers get no add rows', () => {
    expect(kinds(buildRowModel(input({ canEdit: false })))).toEqual([
      'g1',
      'a',
      'b',
      'footer',
      'g2',
      'c',
      'footer',
    ]);
  });

  it('a collapsed group hides its children, add row and footer', () => {
    const m = buildRowModel(input({ collapsed: new Set(['g1']) }));
    expect(kinds(m)).toEqual(['g1', 'g2', 'c', 'add', 'footer', 'add-group']);
    expect(m.entries[0]).toMatchObject({ kind: 'row', expanded: false, hasChildren: true });
  });

  it('a filter shows matching leaves and their ancestors, ignores collapse, re-derives roll-ups', () => {
    const filter: TlFilter = { owners: ['p1'] };
    const m = buildRowModel(input({ filter, collapsed: new Set(['g1']) }));
    expect(kinds(m)).toEqual(['g1', 'a', 'add', 'footer', 'g2', 'c', 'add', 'footer', 'add-group']);
    const g1 = m.entries[0];
    expect(g1.kind === 'row' && g1.d.pct).toBe(100);
    expect(g1.kind === 'row' && g1.d.status).toBe('done');
    expect(m.filterActive).toBe(true);
    expect(m.shownLeaves).toBe(2);
    const footer = m.entries[3];
    expect(footer.kind === 'footer' && footer.rollup).toMatchObject({
      leaves: 1,
      pct: 100,
      counts: { done: 1 },
    });
  });

  it('sorts siblings per level with blanks last in both directions', () => {
    const asc = buildRowModel(input({ sort: { column: 'start', direction: 'asc' } }));
    expect(kinds(asc).filter((k) => ['a', 'b', 'c', 'g1', 'g2'].includes(k))).toEqual([
      'g1',
      'a',
      'b',
      'g2',
      'c',
    ]);
    const desc = buildRowModel(input({ sort: { column: 'start', direction: 'desc' } }));
    expect(kinds(desc).filter((k) => ['a', 'b', 'c', 'g1', 'g2'].includes(k))).toEqual([
      'g1',
      'b',
      'a',
      'g2',
      'c',
    ]);
    const byOwner = buildRowModel(input({ sort: { column: 'owner', direction: 'desc' } }));
    expect(kinds(byOwner).slice(0, 3)).toEqual(['g1', 'b', 'a']);
  });

  it('sorts the Sprint column by the start date (the sprint anchor), not the end', () => {
    // p starts first and ends last; q sits inside it. End order is q, p; sprint order is p, q.
    const rows = [
      row({ id: 'g1', level: 1, num: 1, position: 1000, name: 'Group' }),
      leaf('q', 'g1', 5, 6, { num: 2, position: 1000, name: 'Inner' }),
      leaf('p', 'g1', 0, 20, { num: 3, position: 2000, name: 'Outer' }),
      leaf('e', 'g1', null, 2, { num: 4, position: 3000, name: 'End only' }),
    ];
    const tree = buildTree(rows);
    const over = { tree, derived: deriveAll(tree, TODAY) };
    const ids = (column: 'end' | 'sprint') =>
      kinds(buildRowModel(input({ ...over, sort: { column, direction: 'asc' } }))).filter((k) =>
        ['p', 'q', 'e'].includes(k),
      );
    expect(ids('end')).toEqual(['e', 'q', 'p']);
    expect(ids('sprint')).toEqual(['p', 'e', 'q']);
  });

  it('a footer rolls up span, average, effort and status counts', () => {
    const m = buildRowModel(input());
    const f = m.entries[4];
    expect(f.kind).toBe('footer');
    if (f.kind !== 'footer') return;
    expect(f.rollup).toMatchObject({ start: wd(0), end: wd(6), pct: 70, leaves: 2 });
    expect(f.rollup.counts).toEqual({ 'not-started': 0, 'in-progress': 1, 'on-hold': 0, done: 1 });
  });
});
