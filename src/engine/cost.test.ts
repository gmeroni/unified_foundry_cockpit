import { describe, expect, it } from 'vitest';
import type { AppState } from '../domain/types';
import { cellMD, computeCost } from './cost';

// Fixture from the spec: baselineThresholdMD 10, baselineRate 100, flexSimple 50,
// flexPremium 200; July forced to 20 business days. One project CONTRACTED to WO06
// in Q3.26 with two role rows: skill A (non-premium) 1.0 FTE => 20 MD; skill B
// (premium) 0.5 FTE => 10 MD. Both rows are auto (rateOverride null).
function costState(partial: Partial<AppState> = {}): AppState {
  return {
    schemaVersion: 4,
    period: { label: 'Q3.26', months: ['2026-07'] },
    estimateMonths: ['2026-07'],
    skillProfiles: [
      { id: 'A', name: 'Simple', premiumFlex: false, order: 0 },
      { id: 'B', name: 'Premium', premiumFlex: true, order: 1 },
    ],
    resources: [],
    allocations: [],
    projects: [
      { id: 'p1', name: 'contracted', order: 0, fundingSource: 'D&A', woByQuarter: { 'Q3.26': 'WO06' }, descoped: false, clientEstimate: null },
    ],
    estimateRows: [
      { id: 'rowA', projectId: 'p1', roleLabel: 'A', skillProfileId: 'A', order: 0, rateOverride: null },
      { id: 'rowB', projectId: 'p1', roleLabel: 'B', skillProfileId: 'B', order: 1, rateOverride: null },
    ],
    estimates: [
      { rowId: 'rowA', monthKey: '2026-07', fte: 1 },
      { rowId: 'rowB', monthKey: '2026-07', fte: 0.5 },
    ],
    sows: [{ code: 'WO06', order: 0 }],
    rateConfig: {
      currency: 'EUR',
      baselineThresholdMD: 10,
      baselineRate: 100,
      flexSimpleRate: 50,
      flexPremiumRate: 200,
    },
    businessDayOverrides: [{ monthKey: '2026-07', businessDays: 20 }],
    meta: { appName: 'test', createdAt: '', updatedAt: '' },
    ...partial,
  };
}

describe('cellMD', () => {
  it('is fte x business days (override-aware)', () => {
    expect(cellMD(1, '2026-07', [{ monthKey: '2026-07', businessDays: 20 }])).toBe(20);
  });
});

describe('computeCost (spec fixture — contracted auto pool)', () => {
  const result = computeCost(costState());

  it('one quarter (Q3.26) with pooledMD = 30 and f = 1/3', () => {
    expect(result.quarters).toHaveLength(1);
    expect(result.quarters[0].quarterKey).toBe('Q3.26');
    expect(result.quarters[0].pooledMD).toBeCloseTo(30, 10);
    expect(result.quarters[0].baselineFraction).toBeCloseTo(1 / 3, 10);
    expect(result.quarters[0].contractedValue).toBeCloseTo(3000, 6);
    expect(result.quarters[0].pipelineValue).toBe(0);
  });

  it('project cost = 3000, projectMD = 30', () => {
    expect(result.projectCost.get('p1')).toBeCloseTo(3000, 6);
    expect(result.projectMD.get('p1')).toBeCloseTo(30, 10);
  });

  it('baselineValue = 1000, flexValue = 2000', () => {
    expect(result.baselineValue).toBeCloseTo(1000, 6);
    expect(result.flexValue).toBeCloseTo(2000, 6);
  });

  it('contractedValue = 3000 (single SOW), pipelineValue = 0', () => {
    expect(result.contractedValue).toBeCloseTo(3000, 6);
    expect(result.totalContractValue).toBeCloseTo(3000, 6);
    expect(result.pipelineValue).toBe(0);
    expect(result.sowComputed.get('WO06')).toBeCloseTo(3000, 6);
    expect(result.sowEffective).toHaveLength(1);
    expect(result.sowEffective[0]).toMatchObject({ code: 'WO06', override: null });
    expect(result.sowEffective[0].effective).toBeCloseTo(3000, 6);
  });
});

describe('computeCost — pipeline projects (pooled the same way, attributed to pipeline)', () => {
  it('a pipeline project (no WO) shares the baseline pool; its cost lands in pipelineValue', () => {
    const state = costState({
      projects: [
        { id: 'p1', name: 'pipeline', order: 0, fundingSource: 'D&A', woByQuarter: {}, descoped: false, clientEstimate: null },
      ],
    });
    const result = computeCost(state);

    // Pipeline cells STILL enter the pool (costing is uniform): pool = 30 MD, f = 1/3.
    expect(result.quarters[0].pooledMD).toBeCloseTo(30, 10);
    expect(result.quarters[0].baselineFraction).toBeCloseTo(1 / 3, 10);
    expect(result.contractedValue).toBe(0); // nothing has a WO
    expect(result.totalContractValue).toBe(0);
    expect(result.sowComputed.get('WO06')).toBeUndefined();

    // Same math as the contracted fixture (baseline 1000 + flex 2000 = 3000), just
    // attributed to pipeline instead of a WO.
    expect(result.pipelineValue).toBeCloseTo(3000, 6);
    expect(result.quarters[0].pipelineValue).toBeCloseTo(3000, 6);
    expect(result.baselineValue).toBeCloseTo(1000, 6);
    expect(result.flexValue).toBeCloseTo(2000, 6);
    expect(result.projectCost.get('p1')).toBeCloseTo(3000, 6);
    expect(result.projectMD.get('p1')).toBeCloseTo(30, 10);
  });

  it('a descoped project is excluded from cost entirely (projectMD still counts)', () => {
    const state = costState({
      projects: [
        { id: 'p1', name: 'descoped', order: 0, fundingSource: 'D&A', woByQuarter: { 'Q3.26': 'WO06' }, descoped: true, clientEstimate: null },
      ],
    });
    const result = computeCost(state);

    expect(result.contractedValue).toBe(0);
    expect(result.pipelineValue).toBe(0);
    expect(result.sowComputed.get('WO06')).toBeUndefined();
    expect(result.projectCost.get('p1')).toBe(0);
    expect(result.projectMD.get('p1')).toBeCloseTo(30, 10); // still counts for display
  });
});

describe('computeCost — rate override bills flat + is excluded from the pool', () => {
  // Two projects, each one non-premium 1.0-FTE cell = 20 MD, both contracted to
  // WO06 in Q3. baselineThreshold 10.
  const twoProjectState = (overrideB: number | null): AppState =>
    costState({
      skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
      projects: [
        { id: 'pA', name: 'A', order: 0, fundingSource: 'D&A', woByQuarter: { 'Q3.26': 'WO06' }, descoped: false, clientEstimate: null },
        { id: 'pB', name: 'B', order: 1, fundingSource: 'D&A', woByQuarter: { 'Q3.26': 'WO06' }, descoped: false, clientEstimate: null },
      ],
      estimateRows: [
        { id: 'rowA', projectId: 'pA', roleLabel: 'A', skillProfileId: 'A', order: 0, rateOverride: null },
        { id: 'rowB', projectId: 'pB', roleLabel: 'A', skillProfileId: 'A', order: 0, rateOverride: overrideB },
      ],
      estimates: [
        { rowId: 'rowA', monthKey: '2026-07', fte: 1 },
        { rowId: 'rowB', monthKey: '2026-07', fte: 1 },
      ],
    });

  it('both auto: pool = 40 MD, f = 0.25, each cell = 1250', () => {
    const r = computeCost(twoProjectState(null));
    expect(r.quarters[0].pooledMD).toBeCloseTo(40, 10);
    expect(r.quarters[0].baselineFraction).toBeCloseTo(0.25, 10);
    // cell = 20*.25*100 + 20*.75*50 = 500 + 750 = 1250
    expect(r.projectCost.get('pA')).toBeCloseTo(1250, 6);
    expect(r.projectCost.get('pB')).toBeCloseTo(1250, 6);
  });

  it('overriding B removes it from the pool, raising A’s baseline fraction + cost', () => {
    const r = computeCost(twoProjectState(80));
    // Only A remains auto: pool = 20 MD, f = 0.5.
    expect(r.quarters[0].pooledMD).toBeCloseTo(20, 10);
    expect(r.quarters[0].baselineFraction).toBeCloseTo(0.5, 10);
    // A: 20*.5*100 + 20*.5*50 = 1000 + 500 = 1500 (was 1250 before the override).
    expect(r.projectCost.get('pA')).toBeCloseTo(1500, 6);
    // B bills flat: 20 MD x 80 = 1600, still contracted to WO06.
    expect(r.projectCost.get('pB')).toBeCloseTo(1600, 6);
    expect(r.contractedValue).toBeCloseTo(3100, 6);
    expect(r.sowComputed.get('WO06')).toBeCloseTo(3100, 6);
    expect(r.pipelineValue).toBe(0);
  });
});

describe('computeCost — contracted in Q3, pipeline in Q4 (split)', () => {
  const state = costState({
    skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
    estimateMonths: ['2026-07', '2026-10'],
    projects: [
      // Contracted only in Q3; Q4 absent => pipeline that quarter.
      { id: 'p1', name: 'split', order: 0, fundingSource: 'D&A', woByQuarter: { 'Q3.26': 'WO06' }, descoped: false, clientEstimate: null },
    ],
    estimateRows: [{ id: 'rowA', projectId: 'p1', roleLabel: 'A', skillProfileId: 'A', order: 0, rateOverride: null }],
    estimates: [
      { rowId: 'rowA', monthKey: '2026-07', fte: 1 }, // Q3: 20 MD contracted-auto
      { rowId: 'rowA', monthKey: '2026-10', fte: 1 }, // Q4: 10 MD pipeline-auto
    ],
    businessDayOverrides: [
      { monthKey: '2026-07', businessDays: 20 },
      { monthKey: '2026-10', businessDays: 10 },
    ],
  });
  const r = computeCost(state);

  it('Q3 is contracted, Q4 is pipeline (each pooled in its own quarter)', () => {
    expect(r.quarters.map((q) => q.quarterKey)).toEqual(['Q3.26', 'Q4.26']);
    const [q3, q4] = r.quarters;
    // Q3: pool = 20, f = 0.5 => 20*.5*100 + 20*.5*50 = 1500, attributed to WO06.
    expect(q3.pooledMD).toBeCloseTo(20, 10);
    expect(q3.baselineFraction).toBeCloseTo(0.5, 10);
    expect(q3.contractedValue).toBeCloseTo(1500, 6);
    expect(q3.pipelineValue).toBe(0);
    // Q4: no WO, but STILL pooled: 10 MD, f = min(1,10/10)=1 => 10*1*100 = 1000,
    // attributed to pipeline (same costing, different bucket).
    expect(q4.pooledMD).toBeCloseTo(10, 10);
    expect(q4.baselineFraction).toBeCloseTo(1, 10);
    expect(q4.contractedValue).toBe(0);
    expect(q4.pipelineValue).toBeCloseTo(1000, 6);
  });

  it('totals split into contractedValue (Q3) + pipelineValue (Q4)', () => {
    expect(r.contractedValue).toBeCloseTo(1500, 6);
    expect(r.pipelineValue).toBeCloseTo(1000, 6);
    expect(r.projectCost.get('p1')).toBeCloseTo(2500, 6);
    expect(r.projectCostByQuarter.get('p1')?.get('Q3.26')).toBeCloseTo(1500, 6);
    expect(r.projectCostByQuarter.get('p1')?.get('Q4.26')).toBeCloseTo(1000, 6);
    expect(r.sowByQuarter.get('WO06')?.get('Q3.26')).toBeCloseTo(1500, 6);
    expect(r.sowByQuarter.get('WO06')?.get('Q4.26')).toBe(0);
    expect(r.pipelineByQuarter.get('Q4.26')).toBeCloseTo(1000, 6);
  });
});

describe('computeCost — per-quarter pools (contracted in both Q3 + Q4)', () => {
  const state = costState({
    skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
    estimateMonths: ['2026-07', '2026-10'],
    projects: [
      { id: 'p1', name: 'both', order: 0, fundingSource: 'D&A', woByQuarter: { 'Q3.26': 'WO06', 'Q4.26': 'WO06' }, descoped: false, clientEstimate: null },
    ],
    estimateRows: [{ id: 'rowA', projectId: 'p1', roleLabel: 'A', skillProfileId: 'A', order: 0, rateOverride: null }],
    estimates: [
      { rowId: 'rowA', monthKey: '2026-07', fte: 1 }, // Q3: 20 MD
      { rowId: 'rowA', monthKey: '2026-10', fte: 1 }, // Q4: 10 MD
    ],
    businessDayOverrides: [
      { monthKey: '2026-07', businessDays: 20 },
      { monthKey: '2026-10', businessDays: 10 },
    ],
  });
  const r = computeCost(state);

  it('each quarter gets its own 10-MD baseline pool', () => {
    const [q3, q4] = r.quarters;
    expect(q3.pooledMD).toBeCloseTo(20, 10);
    expect(q3.baselineFraction).toBeCloseTo(0.5, 10); // 10/20
    expect(q3.contractedValue).toBeCloseTo(1500, 6);
    expect(q4.pooledMD).toBeCloseTo(10, 10);
    expect(q4.baselineFraction).toBeCloseTo(1, 10); // min(1, 10/10)
    expect(q4.contractedValue).toBeCloseTo(1000, 6);
  });

  it('totals sum across quarters and split by WO / project', () => {
    expect(r.contractedValue).toBeCloseTo(2500, 6);
    expect(r.projectCost.get('p1')).toBeCloseTo(2500, 6);
    expect(r.projectCostByQuarter.get('p1')?.get('Q3.26')).toBeCloseTo(1500, 6);
    expect(r.projectCostByQuarter.get('p1')?.get('Q4.26')).toBeCloseTo(1000, 6);
    expect(r.sowByQuarter.get('WO06')?.get('Q3.26')).toBeCloseTo(1500, 6);
    expect(r.sowByQuarter.get('WO06')?.get('Q4.26')).toBeCloseTo(1000, 6);
  });
});

describe('computeCost — SOW override', () => {
  it('a SOW override wins over the computed value', () => {
    const state = costState({
      sows: [{ code: 'WO06', order: 0, overrideValue: 9999 }],
    });
    const result = computeCost(state);
    expect(result.sowComputed.get('WO06')).toBeCloseTo(3000, 6);
    expect(result.sowEffective[0].effective).toBe(9999);
    expect(result.contractedValue).toBe(9999);
    expect(result.totalContractValue).toBe(9999);
  });
});
