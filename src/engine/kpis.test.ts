import { describe, expect, it } from 'vitest';
import type { AppState } from '../domain/types';
import type { GapCell } from './gap';
import { biggestDeficits, computeKpis } from './kpis';

function baseState(partial: Partial<AppState>): AppState {
  return {
    schemaVersion: 3,
    period: { label: 'Q3.26', months: ['2026-07', '2026-08'] },
    estimateMonths: ['2026-07', '2026-08'],
    skillProfiles: [{ id: 'A', name: 'A', premiumFlex: false, order: 0 }],
    resources: [{ id: 'r1', name: 'r1', area: 'Execution', skillProfileId: 'A', order: 0 }],
    allocations: [],
    projects: [
      { id: 'p1', name: 'p1', description: '', order: 0, createdAt: '2026-01-01T00:00:00.000Z', fundingSource: 'D&A', fundingSplit: null, estimateMonths: ['2026-07', '2026-08'], woByQuarter: {}, descoped: false, clientEstimate: null, creditWo: null },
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

describe('computeKpis', () => {
  it('aggregates supply/demand totals, per-month series and deficit count', () => {
    const state = baseState({
      // r1 full month July only => supply July 1.0, Aug 0.
      allocations: [
        { resourceId: 'r1', weekKey: '2026-07-W1', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W2', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W3', fte: 1 },
        { resourceId: 'r1', weekKey: '2026-07-W4', fte: 1 },
      ],
      // demand: 2.0 in July (deficit), 0 in Aug (neutral)
      estimates: [{ rowId: 'row1', monthKey: '2026-07', fte: 2 }],
    });
    const kpis = computeKpis(state);

    expect(kpis.totalSupplyFTE).toBeCloseTo(1, 10);
    expect(kpis.totalDemandFTE).toBeCloseTo(2, 10);
    expect(kpis.netGapFTE).toBeCloseTo(-1, 10);

    expect(kpis.supplyByMonth).toEqual([
      { monthKey: '2026-07', fte: 1 },
      { monthKey: '2026-08', fte: 0 },
    ]);
    expect(kpis.demandByMonth).toEqual([
      { monthKey: '2026-07', fte: 2 },
      { monthKey: '2026-08', fte: 0 },
    ]);

    expect(kpis.deficitCellCount).toBe(1); // only July is a deficit
    expect(kpis.totalContractValue).toBe(0); // p1 is pipeline (no WO) => not in contract value
  });
});

describe('biggestDeficits', () => {
  it('returns the n most negative gaps, most negative first', () => {
    const cells: GapCell[] = [
      { skillProfileId: 'A', monthKey: '2026-07', supplyFTE: 0, demandFTE: 1, gap: -1 },
      { skillProfileId: 'B', monthKey: '2026-07', supplyFTE: 0, demandFTE: 3, gap: -3 },
      { skillProfileId: 'C', monthKey: '2026-07', supplyFTE: 2, demandFTE: 0, gap: 2 },
      { skillProfileId: 'D', monthKey: '2026-07', supplyFTE: 0, demandFTE: 2, gap: -2 },
    ];
    const top = biggestDeficits(cells, 2);
    expect(top.map((c) => c.gap)).toEqual([-3, -2]);
  });

  it('excludes non-deficit cells', () => {
    const cells: GapCell[] = [
      { skillProfileId: 'A', monthKey: '2026-07', supplyFTE: 1, demandFTE: 0, gap: 1 },
    ];
    expect(biggestDeficits(cells, 5)).toEqual([]);
  });
});
