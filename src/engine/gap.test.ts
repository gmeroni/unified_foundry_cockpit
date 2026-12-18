import { describe, expect, it } from 'vitest';
import type { AppState } from '@/domain/types';
import { membershipsFor } from '@/test/fixtures';
import type { GapCell } from './gap';
import { gapBySkillMonth, gapTone, maxAbsGap, skillMonthRollup } from './gap';
import { supplyBySkillMonth } from './capacity';
import { demandBySkillMonth } from './demand';

function baseState(partial: Partial<AppState>): AppState {
  // Memberships derived from the cells unless the caller sets them: supply is
  // roster-scoped, so a fixture without them asserts 0. See membershipsFor.
  partial = {
    ...partial,
    resourceQuarters: partial.resourceQuarters ?? membershipsFor(partial.allocations ?? []),
  };
  return {
    schemaVersion: 1,
    period: { label: 'Q3.26', months: ['2026-07'] },
    estimateMonths: ['2026-07'],
    skillProfiles: [{ id: 'A', name: 'A', premiumFlex: false, order: 0 }],
    resources: [{ id: 'r1', name: 'r1', area: 'Delivery', skillProfileId: 'A', order: 0 }],
    allocations: [],
    resourceQuarters: [],
    projects: [
      {
        id: 'p1',
        name: 'p1',
        description: '',
        order: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        fundingSource: 'D&A',
        fundingSplit: null,
        estimateMonths: ['2026-07'],
        woByQuarter: {},
        descoped: false,
        clientEstimate: null,
        creditWo: null,
        archived: false,
        manualRank: null,
      },
    ],
    estimateRows: [
      {
        id: 'row1',
        projectId: 'p1',
        roleLabel: 'x',
        skillProfileId: 'A',
        order: 0,
        rateOverride: null,
      },
    ],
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

describe('maxAbsGap', () => {
  const cells: GapCell[] = [
    { skillProfileId: 'A', monthKey: '2026-07', supplyFTE: 0, demandFTE: 2, gap: -2 },
    { skillProfileId: 'B', monthKey: '2026-07', supplyFTE: 1, demandFTE: 0, gap: 1 },
  ];

  it('maxAbsGap returns the largest magnitude', () => {
    expect(maxAbsGap(cells)).toBe(2);
    expect(maxAbsGap([])).toBe(0);
  });
});

// --- Slice 1: the combined roll-up -------------------------------------------
// gapBySkillMonth cannot be computed without supply AND demand, and the Cockpit
// needs all three, so skillMonthRollup is the primitive. These pin that it says
// exactly what the three separate functions said, and that it is memoized on
// (snapshot, months) identity.
describe('skillMonthRollup', () => {
  const state = baseState({
    allocations: [
      { resourceId: 'r1', weekKey: '2026-07-W1', fte: 1 },
      { resourceId: 'r1', weekKey: '2026-07-W2', fte: 1 },
      { resourceId: 'r1', weekKey: '2026-07-W3', fte: 1 },
      { resourceId: 'r1', weekKey: '2026-07-W4', fte: 1 },
    ],
    estimates: [{ rowId: 'row1', monthKey: '2026-07', fte: 1.5 }],
  });

  it('carries supply and demand alongside the gap, agreeing with the standalone roll-ups', () => {
    const out = skillMonthRollup(state);
    expect(out.supply).toEqual(supplyBySkillMonth(state));
    expect(out.demand).toEqual(demandBySkillMonth(state));
    expect(out.gap).toEqual(gapBySkillMonth(state));
    expect(out.supply[0].fte).toBeCloseTo(1, 10);
    expect(out.demand[0].fte).toBeCloseTo(1.5, 10);
    expect(out.gap[0].gap).toBeCloseTo(-0.5, 10);
  });

  it('is memoized on (snapshot, months) identity', () => {
    const months = ['2026-07'];
    const first = skillMonthRollup(state, months);
    expect(skillMonthRollup(state, months)).toBe(first);
    // gapBySkillMonth is a view onto the same cached roll-up.
    expect(gapBySkillMonth(state, months)).toBe(first.gap);
    // A different months array (even the same content) recomputes...
    expect(skillMonthRollup(state, ['2026-07'])).not.toBe(first);
    // ...as does a different snapshot.
    expect(skillMonthRollup(baseState({}), months)).not.toBe(first);
  });
});
