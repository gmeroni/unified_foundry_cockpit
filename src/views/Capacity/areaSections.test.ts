// The regression this file exists for: a roster on areas the constant does not
// list must still render. The inlined `AREAS.filter(...)` it replaces returned
// an empty list for the live dataset and the Capacity view went blank below a
// Headcount tile still reading 15.

import { describe, expect, it } from 'vitest';
import { AREAS } from '@/domain/period';
import { areaOptions, areaSections, gridOrder, sectionPeople } from './areaSections';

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

describe('areaOptions', () => {
  it('offers the areas the data uses — the write half of the same bug', () => {
    // The live store again: fifteen people, none of them on either name in
    // AREAS. The dropdown was `AREAS.map(...)`, so a new colleague could only
    // be filed under Platform or Delivery and never joined the existing team.
    const resources = people(...Array(3).fill('Governance'), ...Array(12).fill('Execution'));

    const options = areaOptions(['Platform', 'Delivery'], resources);

    expect(options).toContain('Governance');
    expect(options).toContain('Execution');
    // Data first, in the page's own section order, so the dropdown and the
    // grid below it do not disagree about what order the areas come in.
    expect(options).toEqual(['Execution', 'Governance', 'Platform', 'Delivery']);
  });

  it('defaults to an area somebody is actually on', () => {
    // The form seeds its state from the first option. Against the live store
    // the old default was AREAS[0] = 'Platform', an area with nobody on it.
    const resources = people(...Array(3).fill('Governance'), ...Array(12).fill('Execution'));
    expect(areaOptions(['Platform', 'Delivery'], resources)[0]).toBe('Execution');
  });

  it('still offers the configured areas on an empty store, unchanged', () => {
    // A fresh install has no resources to learn from, so the constant is all
    // there is — and this must behave exactly as the old `AREAS.map` did.
    expect(areaOptions(AREAS, [])).toEqual([...AREAS]);
  });

  it('never offers the same area twice', () => {
    const options = areaOptions(['Platform', 'Delivery'], people('Platform', 'Platform', 'Zeta'));
    expect(options).toEqual([...new Set(options)]);
    expect(options).toEqual(['Platform', 'Zeta', 'Delivery']);
  });

  it('offers every area that has a section, so the page and the form agree', () => {
    // The invariant that ties the two halves together: you can always add a
    // person to any area already on screen.
    const resources = people('Governance', 'Execution', 'Platform');
    const sections = areaSections(AREAS, resources);
    const options = areaOptions(AREAS, resources);
    for (const section of sections) {
      expect(options, `${section} has a section but cannot be chosen`).toContain(section);
    }
  });
});

describe('gridOrder (the roster export reads it, RQ-0012)', () => {
  const roster = [
    { name: 'D1', area: 'Delivery', skill: 2 },
    { name: 'P1', area: 'Platform', skill: 1 },
    { name: 'Z1', area: 'Zeta', skill: 0 },
    { name: 'D2', area: 'Delivery', skill: 1 },
    { name: 'P2', area: 'Platform', skill: 1 },
    { name: 'D3', area: 'Delivery', skill: 2 },
  ];
  const skill = (r: { skill: number }) => r.skill;

  it('lists section by section, each clustered by skill then roster order', () => {
    expect(gridOrder(['Platform', 'Delivery'], roster, skill).map((r) => r.name)).toEqual([
      'P1',
      'P2',
      'D2',
      'D1',
      'D3',
      'Z1',
    ]);
  });

  it('is sectionPeople over areaSections, so it agrees with the grids', () => {
    const flat = areaSections(['Platform', 'Delivery'], roster).flatMap((a) =>
      sectionPeople(a, roster, skill),
    );
    expect(gridOrder(['Platform', 'Delivery'], roster, skill)).toEqual(flat);
  });
});
