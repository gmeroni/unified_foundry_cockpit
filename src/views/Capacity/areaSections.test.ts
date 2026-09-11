// The regression this file exists for: a roster on areas the constant does not
// list must still render. The inlined `AREAS.filter(...)` it replaces returned
// an empty list for the live dataset and the Capacity view went blank below a
// Headcount tile still reading 15.

import { describe, expect, it } from 'vitest';
import { AREAS } from '@/domain/period';
import { areaSections } from './areaSections';

const people = (...areas: string[]) => areas.map((area) => ({ area }));

describe('areaSections', () => {
  it('renders areas the constant does not know — the bug that hid a real dataset', () => {
    // Exactly the live store's shape when this was found: 15 people, 3 on
    // Governance and 12 on Execution, against AREAS = ['Platform','Delivery'].
    const roster = people(...Array(3).fill('Governance'), ...Array(12).fill('Execution'));

    const sections = areaSections(['Platform', 'Delivery'], roster);

    // The old filter returned [] here, which is what made every cell unreachable.
    expect(sections).not.toEqual([]);
    expect(sections).toEqual(['Execution', 'Governance']);
  });

  it('keeps the configured order for the areas the constant DOES list', () => {
    // Not alphabetical: 'Platform' comes first because AREAS says so, and the
    // view's section order is a display decision rather than a sort.
    expect(areaSections(['Platform', 'Delivery'], people('Delivery', 'Platform'))).toEqual([
      'Platform',
      'Delivery',
    ]);
  });

  it('puts known areas before unknown ones, and sorts the unknown', () => {
    const sections = areaSections(
      ['Platform', 'Delivery'],
      people('Zeta', 'Delivery', 'Alpha', 'Platform'),
    );
    expect(sections).toEqual(['Platform', 'Delivery', 'Alpha', 'Zeta']);
  });

  it('is stable against roster order, so adding a person cannot reshuffle the page', () => {
    const a = areaSections(['Platform'], people('Governance', 'Execution', 'Platform'));
    const b = areaSections(['Platform'], people('Execution', 'Platform', 'Governance'));
    expect(a).toEqual(b);
  });

  it('de-duplicates: one section per area however many people are on it', () => {
    expect(areaSections(['Platform'], people('Platform', 'Platform', 'Platform'))).toEqual([
      'Platform',
    ]);
  });

  it('returns nothing for an empty roster, which is what selects the empty state', () => {
    expect(areaSections(AREAS, [])).toEqual([]);
  });

  it('works against the real AREAS constant, whatever it currently holds', () => {
    // Pinned against the live constant rather than a literal, so renaming AREAS
    // again cannot quietly reintroduce the filter behaviour.
    const roster = people(...AREAS, 'Some-Area-Nobody-Configured');
    const sections = areaSections(AREAS, roster);
    expect(sections).toEqual([...AREAS, 'Some-Area-Nobody-Configured']);
    for (const person of roster) {
      expect(sections, `${person.area} must have a section`).toContain(person.area);
    }
  });
});
