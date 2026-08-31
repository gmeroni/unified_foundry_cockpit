import { describe, expect, it } from 'vitest';
import type { AppState } from '../domain/types';
import type { GapCell } from './gap';
import { gapBySkillMonth, gapTone, maxAbsGap, tintIntensity } from './gap';

function baseState(partial: Partial<AppState>): AppState {
  return {
    schemaVersion: 1,
    period: { label: 'Q3.26', months: ['2026-07'] },
    estimateMonths: ['2026-07'],
    skillProfiles: [{ id: 'A', name: 'A', premiumFlex: false, order: 0 }],
    resources: [{ id: 'r1', name: 'r1', area: 'Execution', skillProfileId: 'A', order: 0 }],
    allocations: [],
    projects: [
      { id: 'p1', name: 'p1', description: '', order: 0, createdAt: '2026-01-01T00:00:00.000Z', fundingSource: 'D&A', fundingSplit: null, estimateMonths: ['2026-07'], woByQuarter: {}, descoped: false, clientEstimate: null, creditWo: null },
    ],
    estimateRows: [{ id: 'row1', projectId: 'p1', roleLabel: 'x', skillProfileId: 'A', order: 0, rateOverride: null }],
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

describe('gapBySkillMonth', () => {
  it('computes gap = supply - demand', () => {
    const state = baseState({
      // supply: r1 full month => 1.0
      allocations: [
        { resourceId: 'r1', weekKey: '2026-07-W1', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W2', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W3', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W4', fte: 1 },
      ],
      // demand: 1.5
      estimates: [{ rowId: 'row1', monthKey: '2026-07', fte: 1.5 }],
    });
    const cells = gapBySkillMonth(state);
    expect(cells).toHaveLength(1);
    expect(cells[0].supplyFTE).toBeCloseTo(1, 10);
    expect(cells[0].demandFTE).toBeCloseTo(1.5, 10);
    expect(cells[0].gap).toBeCloseTo(-0.5, 10);
  });
});

describe('gapTone', () => {
  it('classifies boundaries', () => {
    expect(gapTone(0)).toBe('neutral');
    expect(gapTone(1e-7)).toBe('neutral'); // within epsilon
    expect(gapTone(-0.5)).toBe('deficit');
    expect(gapTone(0.5)).toBe('surplus');
  });
});

describe('maxAbsGap / tintIntensity', () => {
  const cells: GapCell[] = [
    { skillProfileId: 'A', monthKey: '2026-07', supplyFTE: 0, demandFTE: 2, gap: -2 },
    { skillProfileId: 'B', monthKey: '2026-07', supplyFTE: 1, demandFTE: 0, gap: 1 },
  ];

  it('maxAbsGap returns the largest magnitude', () => {
    expect(maxAbsGap(cells)).toBe(2);
    expect(maxAbsGap([])).toBe(0);
  });

  it('tintIntensity scales 0..1 and is 0 when maxAbs is 0', () => {
    expect(tintIntensity(-2, 2)).toBeCloseTo(1, 10);
    expect(tintIntensity(1, 2)).toBeCloseTo(0.5, 10);
    expect(tintIntensity(5, 0)).toBe(0);
  });
});
