import { describe, expect, it } from 'vitest';
import type { AppState } from '@/domain/types';
import { indexAllocations, resourceMonthlyFTE, supplyBySkillMonth } from './capacity';

function baseState(partial: Partial<AppState>): AppState {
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

  // KNOWN GAP, labelled not fixed — in the style of validation.test.ts's three.
  //
  // `resourceQuarters` gave the roster a quarter dimension, and the invariant is
  // that an Allocation exists only for a (resource, quarter) that holds a
  // membership row. This function was deliberately NOT changed to filter on it:
  //
  //   1. With the store holding the invariant, the filter is a no-op. Every
  //      mutator that can create a cell refuses one whose quarter has no
  //      membership (src/state/slices/capacity.ts, setAllocation), and every
  //      mutator that drops a membership drops that quarter's cells with it.
  //   2. A filter would make a broken payload LOOK fine. An orphan cell means the
  //      store's guard was bypassed — a bad migration, a hand-edited file, an
  //      import — and the honest symptom is supply that does not match the
  //      roster, which someone can see. Silently omitting the FTE hides the
  //      corruption behind a number that is merely wrong.
  //   3. It keeps the engine a pure function of `resources` + `allocations`. The
  //      existing cases below build both with NO memberships at all and still
  //      compute; membership is the store's concern, not the roll-up's.
  it('counts an allocation whose quarter has no membership — the STORE is what prevents one existing', () => {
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
    expect(cells[0].fte).toBeCloseTo(0.5, 10); // 2 of 4 weeks — counted, not skipped
  });
});
