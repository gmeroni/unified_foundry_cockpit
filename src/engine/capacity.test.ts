import { describe, expect, it } from 'vitest';
import type { AppState } from '@/domain/types';
import {
  indexAllocations,
  orphanAllocations,
  resourceMonthlyFTE,
  supplyBySkillMonth,
} from './capacity';
import { seedState } from '@/state/seed';
import { membershipsFor } from '@/test/fixtures';

/**
 * A state that HOLDS THE STORE'S INVARIANT by default: every allocation implies
 * a membership in its week's quarter, derived here unless the caller passes
 * `resourceQuarters` explicitly.
 *
 * Derived rather than left empty because `supplyBySkillMonth` is roster-scoped
 * now, so a fixture with cells and no memberships is not "a simpler fixture" --
 * it is the corrupt state, and every test that only wanted to check arithmetic
 * would silently be asserting 0. A caller that passes `resourceQuarters`
 * deliberately (the orphan case below) gets exactly what it asked for.
 */
function baseState(partial: Partial<AppState>): AppState {
  const derivedMemberships = partial.resourceQuarters ?? membershipsFor(partial.allocations ?? []);
  partial = { ...partial, resourceQuarters: derivedMemberships };
  return {
    schemaVersion: 1,
    period: { label: 'Q3.26', months: ['2026-07'] },
    estimateMonths: ['2026-07'],
    skillProfiles: [],
    resources: [],
    allocations: [],
    resourceQuarters: [],
    projects: [],
    estimateRows: [],
    estimates: [],
    sows: [],
    rateConfig: {
      currency: 'EUR',
      baselineThresholdMD: 420,
      baselineRate: 833,
      flexSimpleRate: 520,
      flexPremiumRate: 1120,
      newFlexSimpleRate: 395,
      newFlexPremiumRate: 840,
    },
    businessDayOverrides: [],
    projectNames: [],
    planLinks: [],
    tagRules: [],
    deliveryConfig: { mdPerSp: 1 },
    burnArchive: [],
    meta: { appName: 'test', createdAt: '', updatedAt: '' },
    ...partial,
  };
}

describe('resourceMonthlyFTE', () => {
  it('averages 4 weeks with a missing week counting as 0 => 0.75', () => {
    const idx = indexAllocations([
      { resourceId: 'r1', weekKey: '2026-07-W2', fte: 1 },
      { resourceId: 'r1', weekKey: '2026-07-W3', fte: 1 },
      { resourceId: 'r1', weekKey: '2026-07-W4', fte: 1 },
    ]);
    expect(resourceMonthlyFTE('r1', '2026-07', idx)).toBeCloseTo(0.75, 10);
  });

  it('all weeks 0.5 => 0.5', () => {
    const idx = indexAllocations([
      { resourceId: 'r1', weekKey: '2026-07-W1', fte: 0.5 },
      { resourceId: 'r1', weekKey: '2026-07-W2', fte: 0.5 },
      { resourceId: 'r1', weekKey: '2026-07-W3', fte: 0.5 },
      { resourceId: 'r1', weekKey: '2026-07-W4', fte: 0.5 },
    ]);
    expect(resourceMonthlyFTE('r1', '2026-07', idx)).toBeCloseTo(0.5, 10);
  });

  it('no allocations => 0', () => {
    expect(resourceMonthlyFTE('r1', '2026-07', new Map())).toBe(0);
  });
});

describe('supplyBySkillMonth', () => {
  it('sums two resources of the same skill', () => {
    const state = baseState({
      skillProfiles: [{ id: 'A', name: 'Platform Engineer', premiumFlex: false, order: 0 }],
      resources: [
        { id: 'r1', name: 'r1', area: 'Delivery', skillProfileId: 'A', order: 0 },
        { id: 'r2', name: 'r2', area: 'Delivery', skillProfileId: 'A', order: 1 },
      ],
      allocations: [
        // r1 => full month at 1.0
        { resourceId: 'r1', weekKey: '2026-07-W1', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W2', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W3', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W4', fte: 1 },
        // r2 => 0.5 average (two weeks at 1.0)
        { resourceId: 'r2', weekKey: '2026-07-W1', fte: 1 },
        { resourceId: 'r2', weekKey: '2026-07-W2', fte: 1 },
      ],
    });
    const cells = supplyBySkillMonth(state);
    expect(cells).toHaveLength(1);
    expect(cells[0]).toMatchObject({ skillProfileId: 'A', monthKey: '2026-07' });
    expect(cells[0].fte).toBeCloseTo(1.5, 10); // 1.0 + 0.5
  });

  it('emits zero cells for skills with no resources', () => {
    const state = baseState({
      skillProfiles: [{ id: 'A', name: 'A', premiumFlex: false, order: 0 }],
    });
    const cells = supplyBySkillMonth(state);
    expect(cells).toEqual([{ skillProfileId: 'A', monthKey: '2026-07', fte: 0 }]);
  });

  // THE DECISION HERE WAS REVERSED ON 2026-09-11, and the old one is kept in
  // full because it was right about something this one has to answer for.
  //
  // It read: `resourceQuarters` gave the roster a quarter dimension, and the
  // invariant is that an Allocation exists only for a (resource, quarter) that
  // holds a membership. supplyBySkillMonth was deliberately NOT changed to
  // filter on it, because (1) with the store holding the invariant the filter is
  // a no-op, (2) a filter would make a broken payload LOOK fine, and the honest
  // symptom is supply that does not match the roster, which someone can see, and
  // (3) it keeps the engine a pure function of `resources` + `allocations`.
  //
  // (1) was true and is still true -- the oracle's 27 supply/demand/gap pins did
  // not move by a single cell when the filter went in, on the seed or on the
  // live dataset.
  //
  // (2) is where it broke, and only in its second clause. The mismatch was
  // visible; it was not INTERPRETABLE. Production spent 2026-09-10 to 09-11 with
  // 320 allocation cells and an empty resource_quarter, and the Team Capacity
  // view showed "Headcount 0" and "Areas staffed 0" above a "Team FTE - Q avg"
  // of 11.75 and a full nine-skill supply grid. The reading it invited was "my
  // roster was deleted" -- which was investigated as deletion, twice, before
  // anyone looked at the membership table. A page that contradicts itself does
  // not teach the reader that a payload is broken; it teaches them not to trust
  // the page.
  //
  // What the old comment was right about is the cost of the fix, and it is real:
  // an orphan cell is now INVISIBLE in supply. `orphanAllocations` is the answer
  // to that -- the corruption gets a name a caller can ask for, instead of being
  // inferred from two numbers disagreeing.
  it('does NOT count an allocation whose quarter has no membership', () => {
    const state = baseState({
      skillProfiles: [{ id: 'A', name: 'Data Eng', premiumFlex: false, order: 0 }],
      resources: [{ id: 'r1', name: 'r1', area: 'Delivery', skillProfileId: 'A', order: 0 }],
      // Staffed in Q4.26 and nowhere else...
      resourceQuarters: [{ resourceId: 'r1', quarterKey: 'Q4.26' }],
      // ...yet holding July cells, which are Q3.26. Built by hand on purpose:
      // the store refuses to produce this state, so no mutator can reach it.
      allocations: [
        { resourceId: 'r1', weekKey: '2026-07-W1', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W2', fte: 1 },
      ],
    });

    const cells = supplyBySkillMonth(state);
    expect(cells).toHaveLength(1);
    // Was 0.5 — counted. Now skipped, so Headcount and supply agree.
    expect(cells[0].fte).toBe(0);
  });

  it('but the orphan is still NAMEABLE, which is the half the old comment was right about', () => {
    const state = baseState({
      skillProfiles: [{ id: 'A', name: 'Data Eng', premiumFlex: false, order: 0 }],
      resources: [{ id: 'r1', name: 'r1', area: 'Delivery', skillProfileId: 'A', order: 0 }],
      resourceQuarters: [{ resourceId: 'r1', quarterKey: 'Q4.26' }],
      allocations: [
        { resourceId: 'r1', weekKey: '2026-07-W1', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W2', fte: 1 },
      ],
    });

    // Supply says 0 and that is now indistinguishable from "nobody staffed".
    // This is what makes the difference askable rather than lost.
    expect(orphanAllocations(state)).toHaveLength(2);
  });

  it('finds no orphan in a state that holds the invariant', () => {
    const state = baseState({
      skillProfiles: [{ id: 'A', name: 'Data Eng', premiumFlex: false, order: 0 }],
      resources: [{ id: 'r1', name: 'r1', area: 'Delivery', skillProfileId: 'A', order: 0 }],
      allocations: [{ resourceId: 'r1', weekKey: '2026-07-W1', fte: 1 }],
    });
    expect(orphanAllocations(state)).toEqual([]);
  });

  it('finds no orphan in the seed, which is the state everything else is tested on', () => {
    expect(orphanAllocations(seedState())).toEqual([]);
  });
});
