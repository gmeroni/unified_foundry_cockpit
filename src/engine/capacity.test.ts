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
      skillProfiles: [{ id: 'A', name: 'Data Eng', premiumFlex: false, order: 0 }],
      resources: [
        { id: 'r1', name: 'r1', area: 'Execution', skillProfileId: 'A', order: 0 },
        { id: 'r2', name: 'r2', area: 'Execution', skillProfileId: 'A', order: 1 },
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
});
