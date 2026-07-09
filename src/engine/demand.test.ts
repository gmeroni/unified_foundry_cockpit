import { describe, expect, it } from 'vitest';
import type { AppState } from '../domain/types';
import { demandBySkillMonth } from './demand';

function baseState(partial: Partial<AppState>): AppState {
  return {
    schemaVersion: 1,
    period: { label: 'Q3.26', months: ['2026-07'] },
    estimateMonths: ['2026-07'],
    skillProfiles: [{ id: 'A', name: 'A', premiumFlex: false, order: 0 }],
    resources: [],
    allocations: [],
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
    },
    businessDayOverrides: [],
    meta: { appName: 'test', createdAt: '', updatedAt: '' },
    ...partial,
  };
}

describe('demandBySkillMonth', () => {
  it('sums estimate cells by skill x month; includes pipeline, excludes descoped', () => {
    const state = baseState({
      projects: [
        { id: 'p1', name: 'pipeline', order: 0, fundingSource: 'D&A', fundingSplit: null, estimateMonths: ['2026-07'], woByQuarter: {}, descoped: false, clientEstimate: null },
        { id: 'p2', name: 'descoped', order: 1, fundingSource: 'D&A', fundingSplit: null, estimateMonths: ['2026-07'], woByQuarter: {}, descoped: true, clientEstimate: null },
      ],
      estimateRows: [
        { id: 'row1', projectId: 'p1', roleLabel: 'x', skillProfileId: 'A', order: 0, rateOverride: null },
        { id: 'row2', projectId: 'p2', roleLabel: 'y', skillProfileId: 'A', order: 1, rateOverride: null },
      ],
      estimates: [
        { rowId: 'row1', monthKey: '2026-07', fte: 2 }, // pipeline => counts (prospective need)
        { rowId: 'row2', monthKey: '2026-07', fte: 5 }, // descoped => must NOT count
      ],
    });
    const cells = demandBySkillMonth(state);
    expect(cells).toHaveLength(1);
    expect(cells[0].fte).toBeCloseTo(2, 10);
  });

  it('honours a passed month list (Q4 months with no cells => zero)', () => {
    const state = baseState({
      projects: [
        { id: 'p1', name: 'pipeline', order: 0, fundingSource: 'D&A', fundingSplit: null, estimateMonths: ['2026-07'], woByQuarter: {}, descoped: false, clientEstimate: null },
      ],
      estimateRows: [
        { id: 'row1', projectId: 'p1', roleLabel: 'x', skillProfileId: 'A', order: 0, rateOverride: null },
      ],
      estimates: [{ rowId: 'row1', monthKey: '2026-07', fte: 2 }],
    });
    const cells = demandBySkillMonth(state, ['2026-10']);
    expect(cells).toEqual([{ skillProfileId: 'A', monthKey: '2026-10', fte: 0 }]);
  });

  it('emits a zero cell when a skill has no demand', () => {
    const cells = demandBySkillMonth(baseState({}));
    expect(cells).toEqual([{ skillProfileId: 'A', monthKey: '2026-07', fte: 0 }]);
  });
});
