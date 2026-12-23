import { describe, expect, it } from 'vitest';
import { variance } from './baseline';
import { deriveAll } from './derive';
import { isFilterActive, leafMatches, visibleRows } from './filters';
import { lowestFreeNum } from './num';
import { POSITION_STEP, compareValues, positionBetween } from './order';
import { iterationPath, rowSprintDate, sprintLabel, sprintOf } from './sprint';
import { buildTree } from './tree';
import { leaf, person, row, wd } from './testkit';
import type { TlFilter } from './filters';
import type { TlRow } from '@/domain/timelines';

describe('lowestFreeNum', () => {
  it('fills the lowest gap', () => {
    expect(lowestFreeNum([])).toBe(1);
    expect(lowestFreeNum([1, 2, 3])).toBe(4);
    expect(lowestFreeNum([1, 3, 4])).toBe(2);
    expect(lowestFreeNum(new Set([2, 3]))).toBe(1);
  });
});

describe('positionBetween', () => {
  it('takes the integer midpoint', () => {
    expect(positionBetween(1000, 2000)).toBe(1500);
    expect(positionBetween(1000, 1003)).toBe(1001);
    expect(positionBetween(0, 1001)).toBe(500);
  });
  it('is null when no integer fits or the order is wrong', () => {
    expect(positionBetween(5, 6)).toBeNull();
    expect(positionBetween(5, 5)).toBeNull();
    expect(positionBetween(9, 4)).toBeNull();
  });
  it('steps away from a single neighbour', () => {
    expect(positionBetween(null, null)).toBe(POSITION_STEP);
    expect(positionBetween(2000, null)).toBe(3000);
    expect(positionBetween(null, 2000)).toBe(1000);
    expect(positionBetween(null, 0)).toBe(-1000);
  });
});

describe('compareValues', () => {
  it('puts blanks last', () => {
    const sorted = ['b', null, 'a', '', undefined].sort(compareValues);
    expect(sorted.slice(0, 2)).toEqual(['a', 'b']);
    expect(compareValues(null, undefined)).toBe(0);
    expect(compareValues('', 'a')).toBeGreaterThan(0);
    expect(compareValues('a', null)).toBeLessThan(0);
  });
  it('compares numbers numerically and text naturally, ignoring case', () => {
    expect(compareValues(2, 10)).toBeLessThan(0);
    expect(compareValues(0, 5)).toBeLessThan(0); // 0 is a value, not blank
    expect(compareValues('Phase 2', 'Phase 10')).toBeLessThan(0);
    expect(compareValues('alpha', 'ALPHA')).toBe(0);
    expect(compareValues('a', 'b')).toBeLessThan(0);
  });
});

describe('sprintLabel', () => {
  it('is null without a date', () => {
    expect(sprintLabel(null)).toBeNull();
  });
  it('labels the first weeks of 2026', () => {
    expect(sprintLabel('2026-01-05')).toBe('P01.W1W2'); // ISO week 2
    expect(sprintLabel('2025-12-29')).toBe('P01.W1W2'); // Monday of ISO week 1 of 2026
    expect(sprintLabel('2026-01-19')).toBe('P01.W3W4'); // week 4
    expect(sprintLabel('2026-01-26')).toBe('P02.W1W2'); // week 5
    expect(sprintLabel('2026-03-02')).toBe('P03.W1W2'); // week 10: p3, k=2
    expect(sprintLabel('2026-03-09')).toBe('P03.W3W4'); // week 11
  });
  it('uses the ISO week-year around New Year', () => {
    expect(sprintLabel('2027-01-01')).toBe('P13.W5'); // a Friday in ISO week 53 of 2026
    expect(sprintLabel('2027-01-04')).toBe('P01.W1W2');
  });
  it('a 53-week year: P13 absorbs week 53 as W5', () => {
    // 2026 has 53 ISO weeks. Week 49 starts 2026-11-30; week 52 starts 2026-12-21; week 53 2026-12-28.
    expect(sprintLabel('2026-11-30')).toBe('P13.W1W2');
    expect(sprintLabel('2026-12-14')).toBe('P13.W3W4'); // week 51
    expect(sprintLabel('2026-12-21')).toBe('P13.W3W4'); // week 52
    expect(sprintLabel('2026-12-28')).toBe('P13.W5'); // week 53
    expect(sprintLabel('2026-11-23')).toBe('P12.W3W4'); // week 48
  });
  it('a 52-week year never reaches W5', () => {
    // 2025 has 52 weeks: week 52 starts 2025-12-22.
    expect(sprintLabel('2025-12-22')).toBe('P13.W3W4');
    expect(sprintLabel('2025-12-28')).toBe('P13.W3W4');
  });
});

describe('sprintOf', () => {
  it('carries the fiscal year, the period and the sprint', () => {
    expect(sprintOf('2026-03-02')).toEqual({
      year: 2026,
      period: 3,
      sprint: 'W1W2',
      label: 'P03.W1W2',
    });
    expect(sprintOf(null)).toBeNull();
  });
  it('the fiscal year is the ISO week-year, not the calendar year', () => {
    expect(sprintOf('2027-01-01')).toMatchObject({ year: 2026, period: 13, sprint: 'W5' });
    expect(sprintOf('2025-12-29')).toMatchObject({ year: 2026, period: 1, sprint: 'W1W2' });
  });
});

describe('rowSprintDate', () => {
  it('anchors on the start, else the end', () => {
    expect(rowSprintDate({ start: '2026-03-16', end: '2026-04-03' })).toBe('2026-03-16');
    expect(rowSprintDate({ start: null, end: '2026-04-03' })).toBe('2026-04-03');
    expect(rowSprintDate({ start: null, end: null })).toBeNull();
  });
  it('a row spanning P03 into P04 (a quarter boundary) gets P03', () => {
    // Week 12 (P03.W3W4) starts 2026-03-16; week 13 (P04.W1W2) starts 2026-03-23.
    const d = { start: '2026-03-16', end: '2026-04-03' };
    expect(sprintLabel(d.end)).toBe('P04.W1W2');
    expect(sprintLabel(rowSprintDate(d))).toBe('P03.W3W4');
  });
  it('a row spanning the year end gets the sprint of its start, in week 53', () => {
    const d = { start: '2026-12-28', end: '2027-01-10' };
    expect(iterationPath(rowSprintDate(d), '{yyyy}\\{pp}\\{sprint}')).toBe('2026\\P13\\P13.W5');
  });
});

describe('iterationPath', () => {
  const pattern = 'Root\\{yyyy}\\{pp}\\{sprint}';
  it('fills every token', () => {
    expect(iterationPath('2027-01-04', pattern)).toBe('Root\\2027\\P01\\P01.W1W2');
    expect(iterationPath('2026-05-11', pattern)).toBe('Root\\2026\\P05\\P05.W3W4'); // week 20
  });
  it('fills a token used twice', () => {
    expect(iterationPath('2026-03-02', '{pp}-{pp}\\{sprint}')).toBe('P03-P03\\P03.W1W2');
  });
  it('is null without a pattern or without a date', () => {
    expect(iterationPath('2026-03-02', null)).toBeNull();
    expect(iterationPath('2026-03-02', '  ')).toBeNull();
    expect(iterationPath(null, pattern)).toBeNull();
  });
});

describe('variance', () => {
  const cur = (end: string | null) => ({ end }) as never;
  const base = (end: string | null) =>
    ({ rowId: 'x', start: null, end, effortTenths: null, status: 'not-started', pct: 0 }) as const;
  it('compares end dates in working days', () => {
    expect(variance(cur('2026-03-09'), base('2026-03-06'))).toEqual({
      endDeltaDays: 1,
      state: 'delayed',
    });
    expect(variance(cur('2026-03-04'), base('2026-03-06'))).toEqual({
      endDeltaDays: -2,
      state: 'ahead',
    });
    expect(variance(cur('2026-03-06'), base('2026-03-06'))).toEqual({
      endDeltaDays: 0,
      state: 'on-track',
    });
  });
  it('is empty without a baseline or an end', () => {
    expect(variance(cur('2026-03-06'), undefined)).toEqual({ endDeltaDays: null, state: null });
    expect(variance(cur(null), base('2026-03-06'))).toEqual({ endDeltaDays: null, state: null });
    expect(variance(cur('2026-03-06'), base(null))).toEqual({ endDeltaDays: null, state: null });
  });
  it('honours the mask', () => {
    expect(variance(cur('2026-03-08'), base('2026-03-06'), 127).endDeltaDays).toBe(2);
  });
});

describe('filters', () => {
  const TODAY = wd(5);
  const people = new Map([
    ['p1', person('p1', 'Person A')],
    ['p2', person('p2', 'Person B')],
  ]);
  const rows: TlRow[] = [
    row({ id: 'G1', num: 1 }),
    leaf('a', 'G1', 0, 1, {
      num: 11,
      name: 'Harbour Intake',
      ownerId: 'p1',
      status: 'in-progress',
      tags: ['Alpha', 'beta'],
      pct: 50,
      effortTenths: 20,
    }),
    leaf('b', 'G1', 6, 8, { num: 12, name: 'Quay Review', ownerId: 'p2', coOwnerId: 'p1' }),
    row({ id: 'G2', num: 2 }),
    leaf('c', 'G2', 6, 8, { num: 13, name: 'Dock Survey', status: 'done', pct: 100 }),
  ];
  const tree = buildTree(rows);
  const derived = deriveAll(tree, TODAY);
  const run = (f: TlFilter, collapsed: string[] = []) =>
    visibleRows(tree, derived, f, new Set(collapsed), people).map((r) => r.id);
  const match = (id: string, f: TlFilter) =>
    leafMatches(tree.byId.get(id)!, derived.get(id)!, f, people);

  it('detects an active filter', () => {
    expect(isFilterActive({})).toBe(false);
    expect(isFilterActive({ text: '  ', owners: [], columns: { owner: [] } })).toBe(false);
    expect(isFilterActive({ text: 'x' })).toBe(true);
    expect(isFilterActive({ owners: ['p1'] })).toBe(true);
    expect(isFilterActive({ coOwners: ['p1'] })).toBe(true);
    expect(isFilterActive({ statuses: ['late'] })).toBe(true);
    expect(isFilterActive({ columns: { tags: ['alpha'] } })).toBe(true);
  });

  it('matches text on name, #num, owner name and tags, case-insensitively', () => {
    expect(match('a', { text: 'harbour' })).toBe(true);
    expect(match('a', { text: '#11' })).toBe(true);
    expect(match('a', { text: '#12' })).toBe(false);
    expect(match('a', { text: 'person a' })).toBe(true);
    expect(match('a', { text: 'BETA' })).toBe(true);
    expect(match('a', { text: 'quay' })).toBe(false);
  });

  it('matches owners and co-owners by id, "" meaning unassigned', () => {
    expect(match('a', { owners: ['p1'] })).toBe(true);
    expect(match('a', { owners: ['p2'] })).toBe(false);
    expect(match('b', { coOwners: ['p1'] })).toBe(true);
    expect(match('c', { owners: [''] })).toBe(true);
    expect(match('a', { owners: ['p2', 'p1'] })).toBe(true);
  });

  it('matches statuses, including the computed late', () => {
    expect(match('a', { statuses: ['in-progress'] })).toBe(true);
    expect(match('a', { statuses: ['done'] })).toBe(false);
    expect(match('a', { statuses: ['late'] })).toBe(true); // ends before today
    expect(match('c', { statuses: ['late'] })).toBe(false);
    expect(match('b', { statuses: ['late'] })).toBe(false);
  });

  it('matches column values and ignores unknown columns', () => {
    expect(match('a', { columns: { tags: ['ALPHA'] } })).toBe(true);
    expect(match('a', { columns: { tags: ['gamma'] } })).toBe(false);
    expect(match('b', { columns: { tags: [''] } })).toBe(true);
    expect(match('a', { columns: { pct: ['50'] } })).toBe(true);
    expect(match('a', { columns: { effort: ['20'] } })).toBe(true);
    expect(match('a', { columns: { start: [wd(0)] } })).toBe(true);
    expect(match('a', { columns: { status: ['done', 'in-progress'] } })).toBe(true);
    expect(match('a', { columns: { nonsense: ['x'] } })).toBe(true);
  });

  it('requires ALL criteria', () => {
    expect(match('a', { text: 'harbour', owners: ['p2'] })).toBe(false);
    expect(match('a', { text: 'harbour', owners: ['p1'], statuses: ['in-progress'] })).toBe(true);
  });

  it('with no filter shows everything, minus rows under a collapsed ancestor', () => {
    expect(run({})).toEqual(['G1', 'a', 'b', 'G2', 'c']);
    expect(run({}, ['G1'])).toEqual(['G1', 'G2', 'c']);
  });

  it('with a filter shows matching leaves and their containers, ignoring collapse', () => {
    expect(run({ owners: ['p1'] })).toEqual(['G1', 'a']);
    expect(run({ owners: ['p1'] }, ['G1'])).toEqual(['G1', 'a']);
    expect(run({ text: 'dock' })).toEqual(['G2', 'c']);
    expect(run({ text: 'zzz' })).toEqual([]);
  });

  it('a nested container is visible when any leaf below it matches', () => {
    const deep = buildTree([
      row({ id: 'G' }),
      row({ id: 'I', parentId: 'G', level: 2 }),
      leaf('s', 'I', 0, 1, { level: 3, name: 'needle' }),
      leaf('t', 'G', 0, 1, { name: 'hay' }),
    ]);
    const d = deriveAll(deep, TODAY);
    const ids = visibleRows(deep, d, { text: 'needle' }, new Set(['G']), people).map((r) => r.id);
    expect(ids).toEqual(['G', 'I', 's']);
  });
});
