// The filter sentence: the filtered-empty state and the print header (RQ-0013)
// name each filter by its column label and its values as the menu shows them.

import { describe, expect, it } from 'vitest';
import type { TlPerson } from '@/domain/timelines';
import { filterParts, filterSummary } from './filterValues';

const person = (id: string, name: string): TlPerson => ({
  id,
  name,
  fullName: null,
  areaId: null,
  role: null,
  kind: 'member',
  color: null,
  active: true,
});
const people = new Map([['p1', person('p1', 'Person A')]]);

describe('filterParts', () => {
  it('is empty with no filter', () => {
    expect(filterParts({}, people)).toEqual([]);
  });

  it('lists search, owner, co-owner and status in that order', () => {
    expect(
      filterParts(
        {
          statuses: ['on-hold', 'late'],
          coOwners: ['gone'],
          owners: ['p1', ''],
          text: '  launch ',
        },
        people,
      ),
    ).toEqual([
      'Search: \u201claunch\u201d',
      'Owner: Person A, No owner',
      'Co-owner: Former user',
      'Status: On hold, Late',
    ]);
  });

  it('names column filters by label, in catalogue order, with display values', () => {
    expect(
      filterParts(
        { columns: { tags: ['beta'], effort: ['30', '5'], end: ['2026-03-02'] } },
        people,
        'iso',
      ),
    ).toEqual(['End: 2026-03-02', 'Effort MD: 3 MD, 0.5 MD', 'Tags: beta']);
  });

  it('drops empty column filters and keeps an unknown key as written', () => {
    expect(filterParts({ columns: { pct: [], legacy: ['x'] } }, people)).toEqual(['legacy: x']);
  });
});

describe('filterSummary', () => {
  it('joins with a middle dot by default, or the given separator', () => {
    const f = { text: 'a', owners: ['p1'] };
    expect(filterSummary(f, people)).toBe('Search: \u201ca\u201d \u00b7 Owner: Person A');
    expect(filterSummary(f, people, { separator: '\n' })).toBe(
      'Search: \u201ca\u201d\nOwner: Person A',
    );
  });

  it('formats a date filter in the person\u2019s format', () => {
    expect(
      filterSummary({ columns: { start: ['2026-03-02'] } }, people, { dateFormat: 'dmy' }),
    ).toBe('Start: 02/03/2026');
  });
});
