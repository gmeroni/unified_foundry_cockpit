// People pickers: grouping by area, inactive rules, filtering, tri-state areas.

import { describe, expect, it } from 'vitest';
import type { TlArea, TlPerson } from '@/domain/timelines';
import { areaState, groupPeople, toggleArea } from './personGroups';

const p = (
  id: string,
  name: string,
  areaId: string | null,
  over: Partial<TlPerson> = {},
): TlPerson => ({
  id,
  name,
  fullName: null,
  areaId,
  role: null,
  kind: 'member',
  color: null,
  active: true,
  ...over,
});

const areas: TlArea[] = [
  { id: 'a2', name: 'Delivery', position: 2000 },
  { id: 'a1', name: 'Design', position: 1000 },
];
const people = new Map([
  ['p1', p('p1', 'Person B', 'a1')],
  ['p2', p('p2', 'Person A', 'a1')],
  ['p3', p('p3', 'Person C', 'a2')],
  ['p4', p('p4', 'Person D', null)],
  ['p5', p('p5', 'Person E', 'a2', { active: false })],
]);

describe('groupPeople', () => {
  it('groups by area in area order, people by name, with a trailing "No area"', () => {
    const g = groupPeople(people, areas, '', new Set());
    expect(g.map((x) => x.name)).toEqual(['Design', 'Delivery', 'No area']);
    expect(g[0].people.map((x) => x.name)).toEqual(['Person A', 'Person B']);
  });

  it('hides inactive people unless they are currently chosen', () => {
    expect(
      groupPeople(people, areas, '', new Set()).flatMap((g) => g.people.map((x) => x.id)),
    ).not.toContain('p5');
    expect(
      groupPeople(people, areas, '', new Set(['p5'])).flatMap((g) => g.people.map((x) => x.id)),
    ).toContain('p5');
  });

  it('filters on name and full name, dropping empty groups', () => {
    const withFull = new Map(people);
    withFull.set('p3', p('p3', 'Person C', 'a2', { fullName: 'Casey Quay' }));
    const g = groupPeople(withFull, areas, 'quay', new Set());
    expect(g.map((x) => x.name)).toEqual(['Delivery']);
    expect(groupPeople(people, areas, 'zzz', new Set())).toEqual([]);
  });
});

describe('area tri-state', () => {
  const group = groupPeople(people, areas, '', new Set())[0];

  it('is unchecked, mixed or checked from the selected people', () => {
    expect(areaState(group, new Set())).toBe(false);
    expect(areaState(group, new Set(['p1']))).toBe('mixed');
    expect(areaState(group, new Set(['p1', 'p2']))).toBe(true);
  });

  it('ticks all its people, or clears them when all are ticked', () => {
    expect(toggleArea(group, ['p3']).sort()).toEqual(['p1', 'p2', 'p3']);
    expect(toggleArea(group, ['p1', 'p2', 'p3'])).toEqual(['p3']);
    expect(toggleArea(group, ['p1']).sort()).toEqual(['p1', 'p2']);
  });
});
