import type {
  AppState,
  DemandLine,
  FiscalConfig,
  RateCard,
  SkillProfile,
} from '../domain/types';
import { businessDaysInMonth } from './time';
import {
  demandLineCost,
  financialQuarterKeys,
  projectQuarterCost,
  quarterActual,
  quarterBreakdownByProject,
  quarterFinancials,
} from './money';

// ─── shared fixtures ───────────────────────────────────────────────────────────

const rateCard: RateCard = {
  baselinePerDay: 835,
  flexStandardPerDay: 520,
  flexPremiumPerDay: 1120,
  currency: 'EUR',
};

const fiscalConfig: FiscalConfig = { fyStartMonth: 1, fyLabelScheme: 'endYear' };

function makeProfile(id: string, premiumFlex: boolean): SkillProfile {
  return { id, name: id, premiumFlex, order: 0 };
}

function makeLine(
  overrides: Partial<DemandLine> & Pick<DemandLine, 'id' | 'projectId' | 'skillProfileId' | 'monthKey' | 'fte' | 'demandClass'>,
): DemandLine {
  return { ...overrides };
}

function baseState(
  overrides: Partial<AppState> = {},
): AppState {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    skillProfiles: [],
    rateCard,
    fiscalConfig,
    businessDayOverrides: [],
    resources: [],
    allocations: [],
    sows: [],
    projects: [],
    demandLines: [],
    quarterCommitments: [],
    meta: { appName: 'test', createdAt: now, updatedAt: now },
    ...overrides,
  };
}

// ─── financialQuarterKeys ──────────────────────────────────────────────────────

describe('financialQuarterKeys', () => {
  it('includes commitment and demand quarters but excludes capacity-only ones', () => {
    const state = baseState({
      skillProfiles: [makeProfile('p1', false)],
      // an allocation in a quarter (Q3 2026) with no demand or commitment
      allocations: [{ resourceId: 'r1', weekKey: '2026-W30', pct: 100 }],
      resources: [
        { id: 'r1', name: 'A', skillProfileId: 'p1', resourceClass: 'Baseline', active: true },
      ],
      demandLines: [
        makeLine({ id: 'l1', projectId: 'proj1', skillProfileId: 'p1', monthKey: '2026-02', fte: 1, demandClass: 'Baseline' }),
      ],
      quarterCommitments: [{ quarterKey: '2026-04', committed: 100000 }],
    });
    // Q1 (from demand 2026-02) and Q2 (from commitment) only; NOT Q3 (alloc-only).
    expect(financialQuarterKeys(state)).toEqual(['2026-01', '2026-04']);
    expect(quarterFinancials(state).map((q) => q.quarterKey)).toEqual([
      '2026-01',
      '2026-04',
    ]);
  });
});

// ─── demandLineCost ────────────────────────────────────────────────────────────

describe('demandLineCost', () => {
  // Use override to make business days deterministic (20 days)
  const overrides = [{ monthKey: '2026-01', businessDays: 20 }];
  const profileBaseline = makeProfile('p-base', false);
  const profileFlexStd = makeProfile('p-flex-std', false);
  const profileFlexPrem = makeProfile('p-flex-prem', true);

  it('fte 2, 20 business days, Baseline 835 -> 2 * 20 * 835 = 33400', () => {
    const line = makeLine({
      id: 'l1', projectId: 'proj1', skillProfileId: 'p-base',
      monthKey: '2026-01', fte: 2, demandClass: 'Baseline',
    });
    expect(demandLineCost(line, profileBaseline, rateCard, overrides)).toBe(33400);
  });

  it('fte 2, 20 business days, Flex standard 520 -> 2 * 20 * 520 = 20800', () => {
    const line = makeLine({
      id: 'l2', projectId: 'proj1', skillProfileId: 'p-flex-std',
      monthKey: '2026-01', fte: 2, demandClass: 'Flex',
    });
    expect(demandLineCost(line, profileFlexStd, rateCard, overrides)).toBe(20800);
  });

  it('fte 2, 20 business days, Flex premium 1120 -> 2 * 20 * 1120 = 44800', () => {
    const line = makeLine({
      id: 'l3', projectId: 'proj1', skillProfileId: 'p-flex-prem',
      monthKey: '2026-01', fte: 2, demandClass: 'Flex',
    });
    expect(demandLineCost(line, profileFlexPrem, rateCard, overrides)).toBe(44800);
  });

  it('fractional FTE 2.5 scales linearly (Baseline, 20 days -> 2.5 * 20 * 835 = 41750)', () => {
    const line = makeLine({
      id: 'l4', projectId: 'proj1', skillProfileId: 'p-base',
      monthKey: '2026-01', fte: 2.5, demandClass: 'Baseline',
    });
    expect(demandLineCost(line, profileBaseline, rateCard, overrides)).toBeCloseTo(41750, 10);
  });

  it('>1 FTE (3) scales linearly (Baseline, 20 days -> 3 * 20 * 835 = 50100)', () => {
    const line = makeLine({
      id: 'l5', projectId: 'proj1', skillProfileId: 'p-base',
      monthKey: '2026-01', fte: 3, demandClass: 'Baseline',
    });
    expect(demandLineCost(line, profileBaseline, rateCard, overrides)).toBe(50100);
  });

  it('premium vs standard vs baseline produce different costs for same fte/days', () => {
    const mkLine = (id: string, demandClass: DemandLine['demandClass']) =>
      makeLine({ id, projectId: 'p', skillProfileId: 'p-base', monthKey: '2026-01', fte: 1, demandClass });
    const costBase = demandLineCost(mkLine('a', 'Baseline'), profileBaseline, rateCard, overrides);
    const costStd = demandLineCost(mkLine('b', 'Flex'), profileFlexStd, rateCard, overrides);
    const costPrem = demandLineCost(mkLine('c', 'Flex'), profileFlexPrem, rateCard, overrides);
    expect(new Set([costBase, costStd, costPrem]).size).toBe(3);
    expect(costBase).toBe(1 * 20 * 835);
    expect(costStd).toBe(1 * 20 * 520);
    expect(costPrem).toBe(1 * 20 * 1120);
  });

  it('uses businessDaysInMonth without override (real calendar)', () => {
    // 2026-03 has 22 business days (verify via businessDaysInMonth)
    const days = businessDaysInMonth('2026-03', []);
    const line = makeLine({
      id: 'l6', projectId: 'p', skillProfileId: 'p-base',
      monthKey: '2026-03', fte: 1, demandClass: 'Baseline',
    });
    expect(demandLineCost(line, profileBaseline, rateCard, [])).toBe(days * 835);
  });
});

// ─── projectQuarterCost ────────────────────────────────────────────────────────

describe('projectQuarterCost', () => {
  // FY starts Jan (default), so Q1-2026 = Jan/Feb/Mar = anchor '2026-01'
  // Q2-2026 = Apr/May/Jun = anchor '2026-04'
  const overrides = [
    { monthKey: '2026-01', businessDays: 20 },
    { monthKey: '2026-02', businessDays: 18 },
    { monthKey: '2026-03', businessDays: 22 },
    { monthKey: '2026-04', businessDays: 21 },
  ];
  const profile = makeProfile('prof1', false);

  it('project spanning two quarters: lines land in correct quarter', () => {
    // Q1: Jan 835*1*20=16700, Feb 835*1*18=15030, Mar 835*1*22=18370 = 50100
    // Q2: Apr 835*1*21=17535
    const state = baseState({
      skillProfiles: [profile],
      businessDayOverrides: overrides,
      projects: [{ id: 'proj1', name: 'Project 1', priced: true, startMonth: '2026-01', endMonth: '2026-04' }],
      demandLines: [
        makeLine({ id: 'l1', projectId: 'proj1', skillProfileId: 'prof1', monthKey: '2026-01', fte: 1, demandClass: 'Baseline' }),
        makeLine({ id: 'l2', projectId: 'proj1', skillProfileId: 'prof1', monthKey: '2026-02', fte: 1, demandClass: 'Baseline' }),
        makeLine({ id: 'l3', projectId: 'proj1', skillProfileId: 'prof1', monthKey: '2026-03', fte: 1, demandClass: 'Baseline' }),
        makeLine({ id: 'l4', projectId: 'proj1', skillProfileId: 'prof1', monthKey: '2026-04', fte: 1, demandClass: 'Baseline' }),
      ],
    });
    const q1Cost = projectQuarterCost('proj1', '2026-01', state);
    const q2Cost = projectQuarterCost('proj1', '2026-04', state);
    expect(q1Cost).toBe(835 * (20 + 18 + 22)); // 50100
    expect(q2Cost).toBe(835 * 21);              // 17535
  });

  it('skips lines where skillProfile is missing (defensive)', () => {
    const state = baseState({
      skillProfiles: [], // no profiles
      businessDayOverrides: overrides,
      projects: [{ id: 'proj1', name: 'Project 1', priced: true, startMonth: '2026-01', endMonth: '2026-01' }],
      demandLines: [
        makeLine({ id: 'l1', projectId: 'proj1', skillProfileId: 'missing-prof', monthKey: '2026-01', fte: 1, demandClass: 'Baseline' }),
      ],
    });
    expect(projectQuarterCost('proj1', '2026-01', state)).toBe(0);
  });
});

// ─── quarterActual ─────────────────────────────────────────────────────────────

describe('quarterActual', () => {
  const overrides = [{ monthKey: '2026-01', businessDays: 20 }];
  const profile = makeProfile('prof1', false);

  it('sums all projects in the quarter', () => {
    const state = baseState({
      skillProfiles: [profile],
      businessDayOverrides: overrides,
      projects: [
        { id: 'p1', name: 'P1', priced: true, startMonth: '2026-01', endMonth: '2026-01' },
        { id: 'p2', name: 'P2', priced: true, startMonth: '2026-01', endMonth: '2026-01' },
      ],
      demandLines: [
        makeLine({ id: 'l1', projectId: 'p1', skillProfileId: 'prof1', monthKey: '2026-01', fte: 1, demandClass: 'Baseline' }),
        makeLine({ id: 'l2', projectId: 'p2', skillProfileId: 'prof1', monthKey: '2026-01', fte: 2, demandClass: 'Baseline' }),
      ],
    });
    // p1: 1*20*835 = 16700; p2: 2*20*835 = 33400; total = 50100
    expect(quarterActual('2026-01', state)).toBe(50100);
  });

  it('empty quarter returns 0', () => {
    const state = baseState({
      skillProfiles: [profile],
      projects: [{ id: 'p1', name: 'P1', priced: true, startMonth: '2026-04', endMonth: '2026-06' }],
    });
    expect(quarterActual('2026-01', state)).toBe(0);
  });
});

// ─── quarterBreakdownByProject ─────────────────────────────────────────────────

describe('quarterBreakdownByProject', () => {
  const overrides = [
    { monthKey: '2026-01', businessDays: 20 },
  ];
  const profile = makeProfile('prof1', false);

  it('returns one entry per project with demand in quarter, ordered by state.projects', () => {
    const state = baseState({
      skillProfiles: [profile],
      businessDayOverrides: overrides,
      projects: [
        { id: 'p1', name: 'P1', priced: true, startMonth: '2026-01', endMonth: '2026-01' },
        { id: 'p2', name: 'P2', priced: true, startMonth: '2026-01', endMonth: '2026-01' },
      ],
      demandLines: [
        makeLine({ id: 'l1', projectId: 'p1', skillProfileId: 'prof1', monthKey: '2026-01', fte: 1, demandClass: 'Baseline' }),
        makeLine({ id: 'l2', projectId: 'p2', skillProfileId: 'prof1', monthKey: '2026-01', fte: 2, demandClass: 'Baseline' }),
      ],
    });
    const breakdown = quarterBreakdownByProject('2026-01', state);
    expect(breakdown).toHaveLength(2);
    expect(breakdown[0].projectId).toBe('p1');
    expect(breakdown[1].projectId).toBe('p2');
    expect(breakdown[0].cost).toBe(835 * 20 * 1);
    expect(breakdown[1].cost).toBe(835 * 20 * 2);
  });

  it('excludes projects with no demand lines in the quarter', () => {
    const state = baseState({
      skillProfiles: [profile],
      businessDayOverrides: overrides,
      projects: [
        { id: 'p1', name: 'P1', priced: true, startMonth: '2026-01', endMonth: '2026-01' },
        { id: 'p2', name: 'P2', priced: true, startMonth: '2026-04', endMonth: '2026-06' }, // no lines in Q1
      ],
      demandLines: [
        makeLine({ id: 'l1', projectId: 'p1', skillProfileId: 'prof1', monthKey: '2026-01', fte: 1, demandClass: 'Baseline' }),
      ],
    });
    const breakdown = quarterBreakdownByProject('2026-01', state);
    expect(breakdown).toHaveLength(1);
    expect(breakdown[0].projectId).toBe('p1');
  });

  // penny-drift test (#13): sum of breakdown costs == quarterActual exactly
  it('(#13) penny-drift: sum of breakdown costs equals quarterActual exactly (multi-project, multi-line)', () => {
    const overrides13 = [
      { monthKey: '2026-01', businessDays: 20 },
      { monthKey: '2026-02', businessDays: 18 },
      { monthKey: '2026-03', businessDays: 22 },
    ];
    const profiles = [
      makeProfile('pBase', false),
      makeProfile('pFlex', true),
    ];
    const state = baseState({
      skillProfiles: profiles,
      businessDayOverrides: overrides13,
      projects: [
        { id: 'pa', name: 'PA', priced: true, startMonth: '2026-01', endMonth: '2026-03' },
        { id: 'pb', name: 'PB', priced: true, startMonth: '2026-01', endMonth: '2026-03' },
        { id: 'pc', name: 'PC', priced: true, startMonth: '2026-01', endMonth: '2026-03' },
      ],
      demandLines: [
        makeLine({ id: 'a1', projectId: 'pa', skillProfileId: 'pBase', monthKey: '2026-01', fte: 1.5, demandClass: 'Baseline' }),
        makeLine({ id: 'a2', projectId: 'pa', skillProfileId: 'pFlex', monthKey: '2026-02', fte: 0.75, demandClass: 'Flex' }),
        makeLine({ id: 'b1', projectId: 'pb', skillProfileId: 'pBase', monthKey: '2026-01', fte: 2, demandClass: 'Baseline' }),
        makeLine({ id: 'b2', projectId: 'pb', skillProfileId: 'pFlex', monthKey: '2026-03', fte: 1.25, demandClass: 'Flex' }),
        makeLine({ id: 'c1', projectId: 'pc', skillProfileId: 'pBase', monthKey: '2026-02', fte: 3, demandClass: 'Baseline' }),
        makeLine({ id: 'c2', projectId: 'pc', skillProfileId: 'pFlex', monthKey: '2026-03', fte: 0.5, demandClass: 'Flex' }),
      ],
    });
    const actual = quarterActual('2026-01', state);
    const breakdown = quarterBreakdownByProject('2026-01', state);
    const breakdownSum = breakdown.reduce((sum, e) => sum + e.cost, 0);
    expect(Math.abs(breakdownSum - actual)).toBeLessThan(0.001);
  });
});

// ─── quarterFinancials ─────────────────────────────────────────────────────────

describe('quarterFinancials', () => {
  it('empty state returns empty array', () => {
    const state = baseState();
    expect(quarterFinancials(state)).toEqual([]);
  });

  it('empty quarter: commitment present, no demand -> actual 0, variance == committed', () => {
    const state = baseState({
      quarterCommitments: [{ quarterKey: '2026-01', committed: 100000 }],
    });
    const result = quarterFinancials(state);
    expect(result).toHaveLength(1);
    expect(result[0].quarterKey).toBe('2026-01');
    expect(result[0].committed).toBe(100000);
    expect(result[0].actual).toBe(0);
    expect(result[0].variance).toBe(100000); // committed - actual
    expect(result[0].carryIn).toBe(0);
    expect(result[0].carryOut).toBe(100000); // carryIn + variance
  });

  it('missing commitment defaults to 0', () => {
    const overrides = [{ monthKey: '2026-01', businessDays: 20 }];
    const profile = makeProfile('prof1', false);
    const state = baseState({
      skillProfiles: [profile],
      businessDayOverrides: overrides,
      projects: [{ id: 'p1', name: 'P1', priced: true, startMonth: '2026-01', endMonth: '2026-01' }],
      demandLines: [
        makeLine({ id: 'l1', projectId: 'p1', skillProfileId: 'prof1', monthKey: '2026-01', fte: 1, demandClass: 'Baseline' }),
      ],
      // no quarterCommitments
    });
    const result = quarterFinancials(state);
    expect(result[0].committed).toBe(0);
    expect(result[0].variance).toBe(-result[0].actual); // 0 - actual = -actual
  });

  // carryover chain (#10): 3 quarters, committed 500000 each, actuals 480000, 540000, 500000
  // Q1: carryIn=0, variance=20000, carryOut=20000
  // Q2: carryIn=20000, variance=-40000, carryOut=-20000
  // Q3: carryIn=-20000, variance=0, carryOut=-20000
  it('(#10) carryover chain across 3 quarters: credit then debit', () => {
    // Deterministic actuals via per-month business-day overrides (Baseline 835/day,
    // fte 1): Q1=16700, Q2=17535, Q3=19205. Commitments chosen to produce a
    // credit then a debit so the running carry exercises a sign flip.
    const overrides = [
      { monthKey: '2026-01', businessDays: 20 },
      { monthKey: '2026-04', businessDays: 21 },
      { monthKey: '2026-07', businessDays: 23 },
    ];
    const actual1 = 1 * 20 * 835; // 16700
    const actual2 = 1 * 21 * 835; // 17535
    const actual3 = 1 * 23 * 835; // 19205

    const profile = makeProfile('prof1', false);
    const state = baseState({
      skillProfiles: [profile],
      businessDayOverrides: overrides,
      projects: [
        { id: 'p1', name: 'P1', priced: true, startMonth: '2026-01', endMonth: '2026-09' },
      ],
      demandLines: [
        makeLine({ id: 'l1', projectId: 'p1', skillProfileId: 'prof1', monthKey: '2026-01', fte: 1, demandClass: 'Baseline' }),
        makeLine({ id: 'l2', projectId: 'p1', skillProfileId: 'prof1', monthKey: '2026-04', fte: 1, demandClass: 'Baseline' }),
        makeLine({ id: 'l3', projectId: 'p1', skillProfileId: 'prof1', monthKey: '2026-07', fte: 1, demandClass: 'Baseline' }),
      ],
      quarterCommitments: [
        { quarterKey: '2026-01', committed: 20000 },
        { quarterKey: '2026-04', committed: 15000 },
        { quarterKey: '2026-07', committed: 18000 },
      ],
    });

    const result = quarterFinancials(state);
    // Find the 3 quarters of interest (there may be more from projects spanning)
    const q1 = result.find(q => q.quarterKey === '2026-01')!;
    const q2 = result.find(q => q.quarterKey === '2026-04')!;
    const q3 = result.find(q => q.quarterKey === '2026-07')!;

    expect(q1.actual).toBe(actual1);
    expect(q1.committed).toBe(20000);
    expect(q1.carryIn).toBe(0);
    expect(q1.variance).toBe(20000 - actual1);     // 3300
    expect(q1.carryOut).toBe(3300);

    expect(q2.actual).toBe(actual2);
    expect(q2.committed).toBe(15000);
    expect(q2.carryIn).toBe(q1.carryOut);           // 3300
    expect(q2.variance).toBe(15000 - actual2);      // -2535
    expect(q2.carryOut).toBe(q2.carryIn + q2.variance); // 765

    expect(q3.actual).toBe(actual3);
    expect(q3.committed).toBe(18000);
    expect(q3.carryIn).toBe(q2.carryOut);           // 765
    expect(q3.variance).toBe(18000 - actual3);      // -1205
    expect(q3.carryOut).toBe(q3.carryIn + q3.variance); // -440
  });

  it('first quarter carryIn is always 0', () => {
    const state = baseState({
      quarterCommitments: [{ quarterKey: '2026-01', committed: 50000 }],
    });
    const result = quarterFinancials(state);
    expect(result[0].carryIn).toBe(0);
  });

  it('quarters are returned in chronological order', () => {
    const state = baseState({
      quarterCommitments: [
        { quarterKey: '2026-04', committed: 10000 },
        { quarterKey: '2026-01', committed: 20000 },
        { quarterKey: '2026-07', committed: 30000 },
      ],
    });
    const result = quarterFinancials(state);
    const keys = result.map(q => q.quarterKey);
    const sorted = [...keys].sort();
    expect(keys).toEqual(sorted);
  });
});
