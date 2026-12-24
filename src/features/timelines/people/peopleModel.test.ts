// People model: usage counts, grouping, the delete sentence.

import { describe, expect, it } from 'vitest';
import type { TlArea, TlPerson } from '@/domain/timelines';
import {
  deleteBody,
  groupPeople,
  peopleHeading,
  usageCounts,
  usageOf,
  usageText,
} from './peopleModel';

const person = (id: string, name: string, areaId: string | null = null): TlPerson => ({
  id,
  name,
  fullName: null,
  areaId,
  role: null,
  kind: 'member',
  color: null,
  active: true,
});
const areas: TlArea[] = [
  { id: 'a2', name: 'Design', position: 2000 },
  { id: 'a1', name: 'Delivery', position: 1000 },
];

describe('usageCounts', () => {
  const rows = [
    { boardId: 'b1', ownerId: 'p1', coOwnerId: 'p2' },
    { boardId: 'b1', ownerId: 'p1', coOwnerId: 'p1' },
    { boardId: 'b2', ownerId: 'p1', coOwnerId: null },
  ];
  const none = { functionalContactId: null, backendContactId: null, frontendContactId: null };
  const boards = [
    // Two roles on one board count that board once.
    { ...none, id: 'b1', functionalContactId: 'p2', frontendContactId: 'p2' },
    { ...none, id: 'b3', backendContactId: 'p2' },
  ];
  const u = usageCounts(rows, boards);

  it('counts owner and co-owner rows once per row, and boards once', () => {
    expect(usageOf(u, 'p1')).toMatchObject({
      owner: 3,
      coOwner: 1,
      rows: 3,
      boards: 2,
      contact: 0,
    });
    expect(usageOf(u, 'p2')).toMatchObject({
      owner: 0,
      coOwner: 1,
      rows: 1,
      contact: 2,
      boards: 2,
    });
    expect(usageOf(u, 'nobody')).toMatchObject({ rows: 0, boards: 0 });
  });

  it('prints rows and boards, plural-aware', () => {
    expect(usageText(usageOf(u, 'p1'))).toBe('3 rows · 2 boards');
    expect(usageText(usageOf(u, 'nobody'))).toBe('0 rows');
    expect(usageText({ owner: 1, coOwner: 0, rows: 1, boards: 1, contact: 0 })).toBe(
      '1 row · 1 board',
    );
  });

  it('words the delete body from the three counts', () => {
    expect(deleteBody('Person A', usageOf(u, 'p2'))).toBe(
      'Person A is owner on 0 rows, co-owner on 1 row and key contact on 2 boards.',
    );
  });
});

describe('groupPeople', () => {
  const people = [
    person('p1', 'Person B', 'a1'),
    person('p2', 'Person A', 'a1'),
    person('p3', 'Vendor One', null),
    person('p4', 'Lost', 'gone'),
  ];

  it('orders areas, then people by name, with No area last', () => {
    const g = groupPeople(people, areas);
    expect(g.map((x) => x.area?.name ?? 'No area')).toEqual(['Delivery', 'Design', 'No area']);
    expect(g[0].people.map((p) => p.name)).toEqual(['Person A', 'Person B']);
    expect(g[2].people.map((p) => p.name)).toEqual(['Lost', 'Vendor One']);
  });

  it('filters on a search and drops empty groups while searching', () => {
    const g = groupPeople(people, areas, 'vendor');
    expect(g).toHaveLength(1);
    expect(g[0].area).toBeNull();
  });

  it('heads the page with counts', () => {
    expect(peopleHeading(23, 5)).toBe('23 people across 5 areas');
    expect(peopleHeading(1, 1)).toBe('1 person across 1 area');
    expect(peopleHeading(2, 0)).toBe('2 people, no areas yet');
  });
});
