import { describe, expect, it } from 'vitest';
import type { AppState, EstimateRow, Project } from '@/domain/types';
import { cellMD, computeCost, resolveCellRate } from './cost';
import { quarterKeyOf } from './time';
import { seedState } from '@/state/seed';

// Fixture rates: baselineThresholdMD 10, baselineRate 100, LEGACY flexSimple 50,
// flexPremium 200; NEW (post-cutoff) flexSimple 30, flexPremium 120; July forced
// to 20 business days. Skill A = simple, B = premium. `proj` is pre-cutoff
// (legacy rates); `projNew` is post-cutoff (new rates).
function costState(partial: Partial<AppState> = {}): AppState {
  return {
    schemaVersion: 5,
    period: { label: 'Q3.26', months: ['2026-07'] },
    estimateMonths: ['2026-07'],
    skillProfiles: [
      { id: 'A', name: 'Simple', premiumFlex: false, order: 0 },
      { id: 'B', name: 'Premium', premiumFlex: true, order: 1 },
    ],
    resources: [],
    allocations: [],
    resourceQuarters: [],
    projects: [proj('p1', 'SOW-B2')],
    estimateRows: [rowAuto('rowA', 'p1', 'A'), rowAuto('rowB', 'p1', 'B')],
    estimates: [
      { rowId: 'rowA', monthKey: '2026-07', fte: 1 }, // 20 MD simple
      { rowId: 'rowB', monthKey: '2026-07', fte: 0.5 }, // 10 MD premium
    ],
    sows: [{ code: 'SOW-B2', order: 0 }],
    rateConfig: {
      currency: 'EUR',
      baselineThresholdMD: 10,
      baselineRate: 100,
      flexSimpleRate: 50,
      flexPremiumRate: 200,
      newFlexSimpleRate: 30,
      newFlexPremiumRate: 120,
    },
    businessDayOverrides: [{ monthKey: '2026-07', businessDays: 20 }],
    projectNames: [],
    planLinks: [],
    tagRules: [],
    deliveryConfig: { mdPerSp: 1 },
    burnArchive: [],
    meta: { appName: 'test', createdAt: '', updatedAt: '' },
    ...partial,
  };
}

/** A project contracted to `wo` in Q3 (or pipeline when wo is null). */
function proj(id: string, wo: string | null, order = 0): Project {
  return {
    id,
    name: id,
    description: '',
    order,
    createdAt: '2026-01-01T00:00:00.000Z',
    fundingSource: 'D&A',
    fundingSplit: null,
    estimateMonths: ['2026-07'],
    woByQuarter: wo ? { 'Q3.26': wo } : {},
    descoped: false,
    clientEstimate: null,
    creditWo: null,
    archived: false,
    manualRank: null,
  };
}

/** A post-cutoff project (created on/after RATE_CUTOFF_ISO) — bills NEW flex rates. */
function projNew(id: string, wo: string | null, order = 0): Project {
  return { ...proj(id, wo, order), createdAt: '2026-09-01T00:00:00.000Z' };
}

/** An auto (no rate override) estimate row. */
function rowAuto(id: string, projectId: string, skillId: string, order = 0): EstimateRow {
  return { id, projectId, roleLabel: skillId, skillProfileId: skillId, order, rateOverride: null };
}

describe('cellMD', () => {
  it('is fte x business days (override-aware)', () => {
    expect(cellMD(1, '2026-07', [{ monthKey: '2026-07', businessDays: 20 }])).toBe(20);
  });
});

describe('computeCost — whole-project tiers (NO averaging)', () => {
  it('a project within the budget bills entirely at baseline', () => {
    // 0.5 FTE simple in July = 10 MD == threshold => fits => baseline.
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        estimateRows: [rowAuto('rowA', 'p1', 'A')],
        estimates: [{ rowId: 'rowA', monthKey: '2026-07', fte: 0.5 }],
      }),
    );
    expect(r.quarters[0].pooledMD).toBeCloseTo(10, 10);
    expect(r.projectTierByQuarter.get('p1')?.get('Q3.26')).toBe('baseline');
    expect(r.projectCost.get('p1')).toBeCloseTo(1000, 6); // 10 MD × 100
    expect(r.baselineValue).toBeCloseTo(1000, 6);
    expect(r.flexValue).toBe(0);
  });

  it('a project OVER the budget bills entirely at flex — never split at the threshold', () => {
    // 1.0 FTE simple July = 20 MD > 10 => whole project flex.
    // Crucially NOT 10 MD @100 + 10 MD @50; it is 20 MD @50.
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        estimateRows: [rowAuto('rowA', 'p1', 'A')],
        estimates: [{ rowId: 'rowA', monthKey: '2026-07', fte: 1 }],
      }),
    );
    expect(r.projectTierByQuarter.get('p1')?.get('Q3.26')).toBe('flex');
    expect(r.projectCost.get('p1')).toBeCloseTo(1000, 6); // 20 × 50, not 1000+? no blend
    expect(r.baselineValue).toBe(0);
    expect(r.flexValue).toBeCloseTo(1000, 6);
  });

  it('a flex project bills premium rows at the premium flex rate', () => {
    // Default fixture: p1 = simple 1.0 (20 MD) + premium 0.5 (10 MD) = 30 MD > 10 => flex.
    const r = computeCost(costState());
    expect(r.projectTierByQuarter.get('p1')?.get('Q3.26')).toBe('flex');
    // A: 20 × 50 = 1000 ; B: 10 × 200 = 2000
    expect(r.projectCost.get('p1')).toBeCloseTo(3000, 6);
    expect(r.baselineValue).toBe(0);
    expect(r.flexValue).toBeCloseTo(3000, 6);
  });
});

describe('computeCost — flex rate era by project createdAt (rate cutoff)', () => {
  it('a post-cutoff project bills flex at the NEW rates', () => {
    // projNew p1: simple 20 MD + premium 10 MD = 30 MD > 10 => flex.
    // NEW rates: simple 30, premium 120.
    const r = computeCost(costState({ projects: [projNew('p1', 'SOW-B2')] }));
    expect(r.projectTierByQuarter.get('p1')?.get('Q3.26')).toBe('flex');
    // A: 20 × 30 = 600 ; B: 10 × 120 = 1200
    expect(r.projectCost.get('p1')).toBeCloseTo(1800, 6);
    expect(r.flexValue).toBeCloseTo(1800, 6);
  });

  it('old and new projects share the baseline pool but each flexes at its own era', () => {
    // threshold 10. p1 old baseline (6 MD), p2 new flex, p3 old flex (hard cutoff).
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        projects: [proj('p1', 'SOW-B2', 0), projNew('p2', 'SOW-B2', 1), proj('p3', 'SOW-B2', 2)],
        estimateRows: [
          rowAuto('r1', 'p1', 'A'),
          rowAuto('r2', 'p2', 'A'),
          rowAuto('r3', 'p3', 'A'),
        ],
        estimates: [
          { rowId: 'r1', monthKey: '2026-07', fte: 0.3 }, // 6 MD => baseline
          { rowId: 'r2', monthKey: '2026-07', fte: 1 }, // 20 MD => flex (new)
          { rowId: 'r3', monthKey: '2026-07', fte: 0.25 }, // 5 MD => flex (legacy)
        ],
      }),
    );
    expect(r.projectCost.get('p1')).toBeCloseTo(600, 6); // 6 × 100 baseline (shared)
    expect(r.projectCost.get('p2')).toBeCloseTo(600, 6); // 20 × 30 NEW flex
    expect(r.projectCost.get('p3')).toBeCloseTo(250, 6); // 5 × 50 LEGACY flex
    expect(r.baselineValue).toBeCloseTo(600, 6);
  });
});

describe('computeCost — ordered budget fill with hard cutoff', () => {
  // Four projects in list order; per-project auto MD 6, 3, 5, 1; threshold 10.
  const state = costState({
    skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
    projects: [
      proj('p1', 'SOW-B2', 0),
      proj('p2', 'SOW-B2', 1),
      proj('p3', 'SOW-B2', 2),
      proj('p4', 'SOW-B2', 3),
    ],
    estimateRows: [
      rowAuto('r1', 'p1', 'A'),
      rowAuto('r2', 'p2', 'A'),
      rowAuto('r3', 'p3', 'A'),
      rowAuto('r4', 'p4', 'A'),
    ],
    estimates: [
      { rowId: 'r1', monthKey: '2026-07', fte: 0.3 }, // 6 MD
      { rowId: 'r2', monthKey: '2026-07', fte: 0.15 }, // 3 MD
      { rowId: 'r3', monthKey: '2026-07', fte: 0.25 }, // 5 MD
      { rowId: 'r4', monthKey: '2026-07', fte: 0.05 }, // 1 MD
    ],
  });
  const r = computeCost(state);

  it('fills baseline in project order until the budget is crossed', () => {
    const t = r.projectTierByQuarter;
    expect(t.get('p1')?.get('Q3.26')).toBe('baseline'); // cum 6
    expect(t.get('p2')?.get('Q3.26')).toBe('baseline'); // cum 9
    expect(t.get('p3')?.get('Q3.26')).toBe('flex'); // 9 + 5 = 14 > 10 => flex
    // Hard cutoff: p4 (1 MD) WOULD fit the leftover budget, but stays flex.
    expect(t.get('p4')?.get('Q3.26')).toBe('flex');
  });

  it('prices each whole project at its tier', () => {
    expect(r.projectCost.get('p1')).toBeCloseTo(600, 6); // 6 × 100
    expect(r.projectCost.get('p2')).toBeCloseTo(300, 6); // 3 × 100
    expect(r.projectCost.get('p3')).toBeCloseTo(250, 6); // 5 × 50
    expect(r.projectCost.get('p4')).toBeCloseTo(50, 6); // 1 × 50
    expect(r.baselineValue).toBeCloseTo(900, 6);
    expect(r.flexValue).toBeCloseTo(300, 6);
    expect(r.quarters[0].baselineMD).toBeCloseTo(9, 10);
    expect(r.quarters[0].pooledMD).toBeCloseTo(15, 10);
  });
});

describe('computeCost — per-quarter budget, tier decided per quarter', () => {
  // One project, heavy in Q3 (20 MD > 10 => flex) and light in Q4 (5 MD <= 10 => baseline).
  const state = costState({
    skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
    estimateMonths: ['2026-07', '2026-10'],
    estimateRows: [rowAuto('r1', 'p1', 'A')],
    estimates: [
      { rowId: 'r1', monthKey: '2026-07', fte: 1 }, // Q3: 20 MD
      { rowId: 'r1', monthKey: '2026-10', fte: 0.5 }, // Q4: 5 MD
    ],
    businessDayOverrides: [
      { monthKey: '2026-07', businessDays: 20 },
      { monthKey: '2026-10', businessDays: 10 },
    ],
  });
  const r = computeCost(state);

  it('the same project is flex in the heavy quarter, baseline in the light one', () => {
    expect(r.projectTierByQuarter.get('p1')?.get('Q3.26')).toBe('flex');
    expect(r.projectTierByQuarter.get('p1')?.get('Q4.26')).toBe('baseline');
  });

  it('costs per quarter follow that quarter’s tier', () => {
    expect(r.projectCostByQuarter.get('p1')?.get('Q3.26')).toBeCloseTo(1000, 6); // 20 × 50 flex
    expect(r.projectCostByQuarter.get('p1')?.get('Q4.26')).toBeCloseTo(500, 6); // 5 × 100 baseline
  });
});

describe('computeCost — rate override bills flat, outside the budget', () => {
  // p1 (first) is an override-only project; p2 is auto. p1 must NOT consume the budget.
  const state = costState({
    skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
    projects: [proj('p1', 'SOW-B2', 0), proj('p2', 'SOW-B2', 1)],
    estimateRows: [
      {
        id: 'r1',
        projectId: 'p1',
        roleLabel: 'A',
        skillProfileId: 'A',
        order: 0,
        rateOverride: 80,
      },
      rowAuto('r2', 'p2', 'A'),
    ],
    estimates: [
      { rowId: 'r1', monthKey: '2026-07', fte: 1 }, // 20 MD override @80
      { rowId: 'r2', monthKey: '2026-07', fte: 0.3 }, // 6 MD auto
    ],
  });
  const r = computeCost(state);

  it('override bills flat; it neither counts toward nor blocks the baseline budget', () => {
    expect(r.projectCost.get('p1')).toBeCloseTo(1600, 6); // 20 × 80 flat
    // p2's 6 auto MD still fits the full budget (p1's override didn't consume it).
    expect(r.projectTierByQuarter.get('p2')?.get('Q3.26')).toBe('baseline');
    expect(r.projectCost.get('p2')).toBeCloseTo(600, 6); // 6 × 100
  });
});

describe('computeCost — descoped + SOW override', () => {
  it('a descoped project is excluded from cost entirely (projectMD still counts)', () => {
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        projects: [{ ...proj('p1', 'SOW-B2', 0), descoped: true }],
        estimateRows: [rowAuto('r1', 'p1', 'A')],
        estimates: [{ rowId: 'r1', monthKey: '2026-07', fte: 1 }],
      }),
    );
    expect(r.projectCost.get('p1')).toBe(0);
    expect(r.projectMD.get('p1')).toBeCloseTo(20, 10);
    expect(r.contractedValue).toBe(0);
  });

  it('a SOW override wins over the computed value', () => {
    const r = computeCost(costState({ sows: [{ code: 'SOW-B2', order: 0, overrideValue: 9999 }] }));
    expect(r.sowComputed.get('SOW-B2')).toBeCloseTo(3000, 6); // default fixture flex cost
    expect(r.sowEffective[0].effective).toBe(9999);
    expect(r.contractedValue).toBe(9999);
    expect(r.totalContractValue).toBe(9999);
  });
});

describe('computeCost — archived', () => {
  it('an archived project costs nothing, is attributed nowhere, and does not tier', () => {
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        projects: [{ ...proj('p1', 'SOW-B2', 0), archived: true }],
        estimateRows: [rowAuto('r1', 'p1', 'A')],
        estimates: [{ rowId: 'r1', monthKey: '2026-07', fte: 1 }],
      }),
    );
    expect(r.projectCost.get('p1')).toBe(0);
    expect(r.contractedValue).toBe(0);
    expect(r.pipelineValue).toBe(0);
    // No tier at all, which is the load-bearing half: a project that reached
    // `priceAutoCells` with no tier would fall through the `?? 'flex'` default
    // and bill, silently, at the most expensive rate there is.
    expect(r.projectTierByQuarter.get('p1')?.get('Q3.26')).toBeUndefined();
  });

  it('keeps a zero entry rather than disappearing from the per-project maps', () => {
    // `projectCost.get(id)` returning undefined instead of 0 sends
    // projectEstimateSplit down proratedEstimateByQuarter's EVEN-SPLIT branch,
    // so an archived card would render a per-quarter estimate the app never
    // computed. The 0-fill is what stops that.
    const r = computeCost(
      costState({
        projects: [{ ...proj('p1', 'SOW-B2', 0), archived: true }],
        estimateRows: [rowAuto('r1', 'p1', 'A')],
        estimates: [{ rowId: 'r1', monthKey: '2026-07', fte: 1 }],
      }),
    );
    expect(r.projectCost.has('p1')).toBe(true);
    expect(r.projectCost.get('p1')).toBe(0);
  });

  it('archived beats descoped: it subtracts no client Estimate from pipeline', () => {
    // Descoped alone would put 30000 into descopedEstimateTotal, a NEGATIVE
    // adjustment. Archived must contribute nothing in either direction --
    // otherwise shelving a project that never happened would read the
    // portfolio LOWER than the truth.
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        projects: [
          { ...proj('p1', null, 0), descoped: true, archived: true, clientEstimate: 30000 },
        ],
        estimateRows: [rowAuto('r1', 'p1', 'A')],
        estimates: [{ rowId: 'r1', monthKey: '2026-07', fte: 1 }],
      }),
    );
    expect(r.descopedEstimateTotal).toBe(0);
    // 0 rather than absent: `emptyAccumulators` 0-fills every quarter key, so
    // "contributed nothing" is a zero here, not a missing entry.
    expect(r.descopedEstimateByQuarter.get('Q3.26')).toBe(0);
    expect(r.projectCost.get('p1')).toBe(0);
  });

  it('returns its man-days to the baseline budget for the projects after it', () => {
    // The budget is 10 MD. p1 takes all of it, so p2 is pushed to flex; archive
    // p1 and p2 fits. This is the one way archiving moves ANOTHER project's
    // money, and it is the correct direction -- a shelved project should not
    // hold budget that live work needs.
    const live = costState({
      skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
      projects: [proj('p1', 'SOW-B2', 0), proj('p2', 'SOW-B2', 1)],
      estimateRows: [rowAuto('r1', 'p1', 'A'), rowAuto('r2', 'p2', 'A')],
      estimates: [
        { rowId: 'r1', monthKey: '2026-07', fte: 0.5 }, // 10 MD -- fills the budget
        { rowId: 'r2', monthKey: '2026-07', fte: 0.5 }, // 10 MD -- over it
      ],
    });
    expect(computeCost(live).projectTierByQuarter.get('p2')?.get('Q3.26')).toBe('flex');

    const shelved = computeCost({
      ...live,
      projects: [{ ...live.projects[0], archived: true }, live.projects[1]],
    });
    expect(shelved.projectTierByQuarter.get('p2')?.get('Q3.26')).toBe('baseline');
    expect(shelved.projectCost.get('p2')).toBeCloseTo(1000, 6); // 10 MD x 100
  });
});

describe('computeCost — descoped client Estimate attributed per quarter', () => {
  it('puts a single-quarter descoped project’s whole client Estimate in that quarter', () => {
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        projects: [{ ...proj('p1', 'SOW-B2', 0), descoped: true, clientEstimate: 30000 }],
        estimateRows: [rowAuto('r1', 'p1', 'A')],
        estimates: [{ rowId: 'r1', monthKey: '2026-07', fte: 1 }],
      }),
    );
    expect(r.descopedEstimateTotal).toBe(30000);
    expect(r.descopedEstimateByQuarter.get('Q3.26')).toBeCloseTo(30000, 6);
    // Descoped => excluded from cost; gross pipeline stays 0 (net would be −30000).
    expect(r.pipelineValue).toBe(0);
    expect(r.projectCost.get('p1')).toBe(0);
  });

  it('splits the client Estimate across quarters by MD share', () => {
    // Q3: 1 FTE × 20 days = 20 MD; Q4: 1 FTE × 10 days = 10 MD => 2:1.
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        estimateMonths: ['2026-07', '2026-10'],
        projects: [
          {
            ...proj('p1', 'SOW-B2', 0),
            descoped: true,
            clientEstimate: 30000,
            estimateMonths: ['2026-07', '2026-10'],
          },
        ],
        estimateRows: [rowAuto('r1', 'p1', 'A')],
        estimates: [
          { rowId: 'r1', monthKey: '2026-07', fte: 1 },
          { rowId: 'r1', monthKey: '2026-10', fte: 1 },
        ],
        businessDayOverrides: [
          { monthKey: '2026-07', businessDays: 20 },
          { monthKey: '2026-10', businessDays: 10 },
        ],
      }),
    );
    expect(r.descopedEstimateTotal).toBe(30000);
    expect(r.descopedEstimateByQuarter.get('Q3.26')).toBeCloseTo(20000, 6);
    expect(r.descopedEstimateByQuarter.get('Q4.26')).toBeCloseTo(10000, 6);
  });
});

describe('computeCost — descoped credit against a WO', () => {
  it('credits an existing WO (reduces its effective + contracted), out of pipeline', () => {
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        sows: [{ code: 'WO07', order: 0 }],
        projects: [
          { ...proj('p1', 'WO07', 0) }, // contracted: 20 MD simple flex = €1000
          { ...proj('p2', 'SOW-B2', 1), descoped: true, clientEstimate: 30000, creditWo: 'WO07' },
        ],
        estimateRows: [rowAuto('r1', 'p1', 'A'), rowAuto('r2', 'p2', 'A')],
        estimates: [
          { rowId: 'r1', monthKey: '2026-07', fte: 1 },
          { rowId: 'r2', monthKey: '2026-07', fte: 1 },
        ],
      }),
    );
    const wo07 = r.sowEffective.find((s) => s.code === 'WO07');
    expect(wo07?.computed).toBeCloseTo(1000, 6);
    expect(wo07?.credit).toBeCloseTo(30000, 6);
    expect(wo07?.effective).toBeCloseTo(-29000, 6); // 1000 − 30000
    expect(r.contractedValue).toBeCloseTo(-29000, 6);
    // Credit is NOT a pipeline reduction.
    expect(r.descopedEstimateTotal).toBe(0);
    expect(r.descopedEstimateByQuarter.get('Q3.26')).toBe(0);
    // Credit lands in the WO's billing quarter (Q3).
    const q3 = r.quarters.find((q) => q.quarterKey === 'Q3.26');
    expect(q3?.contractedValue).toBeCloseTo(-29000, 6); // 1000 billed − 30000 credit
  });

  it('a pure-credit WO (no billing) falls back to the descoped project’s own quarter', () => {
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        sows: [{ code: 'WO07', order: 0 }],
        projects: [
          { ...proj('p1', 'SOW-B2', 0), descoped: true, clientEstimate: 30000, creditWo: 'WO07' },
        ],
        estimateRows: [rowAuto('r1', 'p1', 'A')],
        estimates: [{ rowId: 'r1', monthKey: '2026-07', fte: 1 }],
      }),
    );
    const wo07 = r.sowEffective.find((s) => s.code === 'WO07');
    expect(wo07?.computed).toBe(0);
    expect(wo07?.effective).toBeCloseTo(-30000, 6);
    expect(r.contractedValue).toBeCloseTo(-30000, 6);
    expect(r.descopedEstimateTotal).toBe(0);
    expect(r.quarters.find((q) => q.quarterKey === 'Q3.26')?.contractedValue).toBeCloseTo(
      -30000,
      6,
    );
  });

  it('an unknown creditWo falls back to a pipeline reduction (unchanged behaviour)', () => {
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        sows: [{ code: 'SOW-B2', order: 0 }],
        projects: [
          { ...proj('p1', 'SOW-B2', 0), descoped: true, clientEstimate: 30000, creditWo: 'WOZZ' },
        ],
        estimateRows: [rowAuto('r1', 'p1', 'A')],
        estimates: [{ rowId: 'r1', monthKey: '2026-07', fte: 1 }],
      }),
    );
    expect(r.descopedEstimateTotal).toBe(30000);
    expect(r.descopedEstimateByQuarter.get('Q3.26')).toBeCloseTo(30000, 6);
    expect(r.sowEffective.find((s) => s.code === 'SOW-B2')?.credit).toBe(0);
  });
});

// --- Slice 1: snapshot memoization -------------------------------------------
// computeCost is pure and the store replaces `data` wholesale on every mutation,
// so the breakdown is cached on the snapshot's identity. These pin the contract
// the cache relies on: same reference in => same reference out; a different
// object (even a structurally identical one) => a freshly computed breakdown.
describe('computeCost — memoized on snapshot identity', () => {
  it('returns the IDENTICAL breakdown for the same snapshot reference', () => {
    const state = costState();
    const first = computeCost(state);
    const second = computeCost(state);
    expect(second).toBe(first);
    // The inner collections are shared too — that referential stability is what
    // keeps downstream useMemos from invalidating.
    expect(second.projectCost).toBe(first.projectCost);
    expect(second.quarters).toBe(first.quarters);
  });

  it('recomputes for a NEW snapshot, even a structurally identical one', () => {
    const a = costState();
    const b = costState();
    const first = computeCost(a);
    const second = computeCost(b);
    expect(second).not.toBe(first);
    // ...and agrees to the last digit.
    expect(second.contractedValue).toBe(first.contractedValue);
    expect(second.pipelineValue).toBe(first.pipelineValue);
    expect(second.baselineValue).toBe(first.baselineValue);
    expect(second.flexValue).toBe(first.flexValue);
    expect([...second.projectCost]).toEqual([...first.projectCost]);
  });

  it('a mutated snapshot gets its own, different breakdown', () => {
    const before = costState();
    const after = costState({
      estimates: [{ rowId: 'rowA', monthKey: '2026-07', fte: 2 }],
    });
    expect(computeCost(after)).not.toBe(computeCost(before));
    expect(computeCost(after).projectMD.get('p1')).not.toBe(
      computeCost(before).projectMD.get('p1'),
    );
  });
});

describe('resolveCellRate — the one rate model', () => {
  const rateConfig = costState().rateConfig;
  const legacy = proj('p1', 'SOW-B2');
  const post = { ...legacy, createdAt: '2026-09-01T00:00:00.000Z' };

  it('a row override bills flat, whatever the tier or skill', () => {
    for (const tier of ['baseline', 'flex'] as const) {
      for (const premiumFlex of [false, true]) {
        expect(
          resolveCellRate({ rateConfig, project: legacy, rateOverride: 777, premiumFlex, tier }),
        ).toBe(777);
      }
    }
  });

  it('baseline tier bills the baseline rate for every skill and vintage', () => {
    for (const project of [legacy, post]) {
      for (const premiumFlex of [false, true]) {
        expect(
          resolveCellRate({
            rateConfig,
            project,
            rateOverride: null,
            premiumFlex,
            tier: 'baseline',
          }),
        ).toBe(rateConfig.baselineRate);
      }
    }
  });

  it('flex tier is skill- AND vintage-aware', () => {
    const flex = (project: Project | undefined, premiumFlex: boolean) =>
      resolveCellRate({ rateConfig, project, rateOverride: null, premiumFlex, tier: 'flex' });
    expect(flex(legacy, false)).toBe(rateConfig.flexSimpleRate);
    expect(flex(legacy, true)).toBe(rateConfig.flexPremiumRate);
    expect(flex(post, false)).toBe(rateConfig.newFlexSimpleRate);
    expect(flex(post, true)).toBe(rateConfig.newFlexPremiumRate);
    // A missing project falls back to the LEGACY rates (the safe default).
    expect(flex(undefined, false)).toBe(rateConfig.flexSimpleRate);
    expect(flex(undefined, true)).toBe(rateConfig.flexPremiumRate);
  });

  it('reproduces the engine’s own per-project total (grid ≡ engine)', () => {
    // The Demand grid prices its cells with resolveCellRate + cellMD; summing
    // that way must land on the engine's projectCost to the last digit.
    const state = costState();
    const cost = computeCost(state);
    const rowById = new Map(state.estimateRows.map((r) => [r.id, r]));
    const skillById = new Map(state.skillProfiles.map((s) => [s.id, s]));
    const project = state.projects[0];
    const tiers = cost.projectTierByQuarter.get(project.id);

    let total = 0;
    for (const est of state.estimates) {
      const row = rowById.get(est.rowId)!;
      if (row.projectId !== project.id) continue;
      total +=
        cellMD(est.fte, est.monthKey, state.businessDayOverrides) *
        resolveCellRate({
          rateConfig: state.rateConfig,
          project,
          rateOverride: row.rateOverride,
          premiumFlex: skillById.get(row.skillProfileId)?.premiumFlex ?? false,
          tier: tiers?.get(quarterKeyOf(est.monthKey)) ?? 'flex',
        });
    }
    expect(total).toBe(cost.projectCost.get(project.id));
  });
});

describe('computeCost — projectMDByQuarter', () => {
  it('splits every seeded project’s man-days by quarter, summing to projectMD', () => {
    const r = computeCost(seedState());
    for (const [id, md] of r.projectMD) {
      let sum = 0;
      for (const v of r.projectMDByQuarter.get(id)!.values()) sum += v;
      expect(sum).toBeCloseTo(md, 9);
    }
  });

  it('puts each cell’s man-days in its own calendar quarter', () => {
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        estimateMonths: ['2026-07', '2026-10'],
        projects: [{ ...proj('p1', 'SOW-B2'), estimateMonths: ['2026-07', '2026-10'] }],
        estimateRows: [rowAuto('r1', 'p1', 'A')],
        estimates: [
          { rowId: 'r1', monthKey: '2026-07', fte: 1 }, // 20 MD
          { rowId: 'r1', monthKey: '2026-10', fte: 0.5 }, // 0.5 × 20 MD
        ],
        businessDayOverrides: [
          { monthKey: '2026-07', businessDays: 20 },
          { monthKey: '2026-10', businessDays: 20 },
        ],
      }),
    );
    const byQ = r.projectMDByQuarter.get('p1')!;
    expect(byQ.get('Q3.26')).toBe(20);
    expect(byQ.get('Q4.26')).toBe(10);
    expect(r.projectMD.get('p1')).toBe(30);
  });

  it('still counts descoped and archived effort, as projectMD does — and no € moves', () => {
    const r = computeCost(
      costState({
        skillProfiles: [{ id: 'A', name: 'Simple', premiumFlex: false, order: 0 }],
        projects: [
          { ...proj('p1', 'SOW-B2', 0), descoped: true },
          { ...proj('p2', 'SOW-B2', 1), archived: true },
        ],
        estimateRows: [rowAuto('r1', 'p1', 'A'), rowAuto('r2', 'p2', 'A')],
        estimates: [
          { rowId: 'r1', monthKey: '2026-07', fte: 1 },
          { rowId: 'r2', monthKey: '2026-07', fte: 0.5 },
        ],
      }),
    );
    expect(r.projectMDByQuarter.get('p1')!.get('Q3.26')).toBe(20);
    expect(r.projectMDByQuarter.get('p2')!.get('Q3.26')).toBe(10);
    expect(r.projectCost.get('p1')).toBe(0);
    expect(r.projectCost.get('p2')).toBe(0);
  });
});
