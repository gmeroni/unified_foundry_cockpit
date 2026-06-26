import { seedState } from '../domain/defaults';
import { businessDaysInMonth, isoWeeksOverlappingMonth } from './time';
import {
  demandFTE,
  gapBySkillMonth,
  gapBySkillQuarter,
  resourceMonthlyFTE,
  supplyFTE,
} from './capacity';
import type { AppState, Allocation, DemandLine, Resource, SkillProfile } from '../domain/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSkill(id: string, name = 'Skill'): SkillProfile {
  return { id, name, premiumFlex: false, order: 0 };
}

function makeResource(
  id: string,
  skillProfileId: string,
  active = true,
): Resource {
  return { id, name: id, skillProfileId, resourceClass: 'Baseline', active };
}

function makeAlloc(resourceId: string, weekKey: string, pct: number): Allocation {
  return { resourceId, weekKey, pct };
}

function makeDemandLine(
  id: string,
  skillProfileId: string,
  monthKey: string,
  fte: number,
): DemandLine {
  return { id, projectId: 'p1', skillProfileId, monthKey, fte, demandClass: 'Baseline' };
}

function baseState(): AppState {
  return {
    ...seedState(),
    skillProfiles: [],
    resources: [],
    allocations: [],
    demandLines: [],
    quarterCommitments: [],
  };
}

// ---------------------------------------------------------------------------
// #1 — Boundary-week weighting
// 2026-W27: Mon 29 Jun – Sun 5 Jul
//   June days in week: 29, 30 (Mon+Tue) => 2 business days in June
//   July days in week: 1, 2, 3 (Wed+Thu+Fri) => 3 business days in July
// ---------------------------------------------------------------------------

describe('resourceMonthlyFTE – boundary-week weighting (#1)', () => {
  const state: AppState = {
    ...baseState(),
    resources: [makeResource('r1', 'sk1')],
    allocations: [makeAlloc('r1', '2026-W27', 100)],
  };

  it('June share: 2 / businessDaysInMonth(2026-06)', () => {
    const bdJune = businessDaysInMonth('2026-06', []);
    expect(resourceMonthlyFTE('r1', '2026-06', state)).toBeCloseTo(
      2 / bdJune,
      5,
    );
  });

  it('July share: 3 / businessDaysInMonth(2026-07)', () => {
    const bdJuly = businessDaysInMonth('2026-07', []);
    expect(resourceMonthlyFTE('r1', '2026-07', state)).toBeCloseTo(
      3 / bdJuly,
      5,
    );
  });
});

// ---------------------------------------------------------------------------
// #2 — Zero allocation weeks produce 0 contribution
// ---------------------------------------------------------------------------

describe('resourceMonthlyFTE – zero allocation', () => {
  it('returns 0 when no allocation entry exists', () => {
    const state: AppState = {
      ...baseState(),
      resources: [makeResource('r1', 'sk1')],
      allocations: [],
    };
    expect(resourceMonthlyFTE('r1', '2026-06', state)).toBe(0);
  });

  it('returns 0 when month has 0 business days (override)', () => {
    const state: AppState = {
      ...baseState(),
      businessDayOverrides: [{ monthKey: '2026-06', businessDays: 0 }],
      resources: [makeResource('r1', 'sk1')],
      allocations: [makeAlloc('r1', '2026-W27', 100)],
    };
    expect(resourceMonthlyFTE('r1', '2026-06', state)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// #3 — 100% allocation for every week of a full-only-weeks month => 1.0 FTE
// We use 2026-06 (June) and assign 100% to each week overlapping it
// ---------------------------------------------------------------------------

describe('resourceMonthlyFTE – full month 100% => 1.0 FTE', () => {
  it('all weeks at 100% => 1.0 FTE', () => {
    const weeks = isoWeeksOverlappingMonth('2026-06').map((w) => w.weekKey);
    const state: AppState = {
      ...baseState(),
      resources: [makeResource('r1', 'sk1')],
      allocations: weeks.map((wk) => makeAlloc('r1', wk, 100)),
    };
    expect(resourceMonthlyFTE('r1', '2026-06', state)).toBeCloseTo(1.0, 5);
  });
});

// ---------------------------------------------------------------------------
// #4 — Override changes weighting
// Override June to 10 days. W27 has 2 days in June => weight = 2/10
// ---------------------------------------------------------------------------

describe('resourceMonthlyFTE – businessDayOverride changes weighting (#4)', () => {
  it('override shifts the FTE proportionally', () => {
    const state: AppState = {
      ...baseState(),
      businessDayOverrides: [{ monthKey: '2026-06', businessDays: 10 }],
      resources: [makeResource('r1', 'sk1')],
      allocations: [makeAlloc('r1', '2026-W27', 100)],
    };
    // W27 has 2 business days in June; with override total=10 => 2/10
    expect(resourceMonthlyFTE('r1', '2026-06', state)).toBeCloseTo(2 / 10, 5);
  });
});

// ---------------------------------------------------------------------------
// #5 — supplyFTE sums across multiple resources of the same skill
// Two resources each at 50% for all weeks of a month => combined 1.0 FTE
// ---------------------------------------------------------------------------

describe('supplyFTE – sums multiple resources (#5)', () => {
  it('two resources at 50% each = 1.0 FTE total', () => {
    const weeks = isoWeeksOverlappingMonth('2026-06').map((w) => w.weekKey);
    const state: AppState = {
      ...baseState(),
      skillProfiles: [makeSkill('sk1')],
      resources: [makeResource('r1', 'sk1'), makeResource('r2', 'sk1')],
      allocations: [
        ...weeks.map((wk) => makeAlloc('r1', wk, 50)),
        ...weeks.map((wk) => makeAlloc('r2', wk, 50)),
      ],
    };
    expect(supplyFTE('sk1', '2026-06', state)).toBeCloseTo(1.0, 5);
  });

  it('does not include resources with different skill', () => {
    const weeks = isoWeeksOverlappingMonth('2026-06').map((w) => w.weekKey);
    const state: AppState = {
      ...baseState(),
      skillProfiles: [makeSkill('sk1'), makeSkill('sk2')],
      resources: [makeResource('r1', 'sk1'), makeResource('r2', 'sk2')],
      allocations: [
        ...weeks.map((wk) => makeAlloc('r1', wk, 100)),
        ...weeks.map((wk) => makeAlloc('r2', wk, 100)),
      ],
    };
    expect(supplyFTE('sk1', '2026-06', state)).toBeCloseTo(1.0, 5);
    expect(supplyFTE('sk2', '2026-06', state)).toBeCloseTo(1.0, 5);
  });
});

// ---------------------------------------------------------------------------
// #6 — Gap sign: surplus (gap > 0) and deficit (gap < 0) (#6)
// ---------------------------------------------------------------------------

describe('gap sign correctness (#6)', () => {
  const weeks = isoWeeksOverlappingMonth('2026-06').map((w) => w.weekKey);

  it('surplus: supply > demand => gap > 0', () => {
    const state: AppState = {
      ...baseState(),
      skillProfiles: [makeSkill('sk1')],
      resources: [makeResource('r1', 'sk1')],
      allocations: weeks.map((wk) => makeAlloc('r1', wk, 100)),
      demandLines: [makeDemandLine('dl1', 'sk1', '2026-06', 0.5)],
    };
    const supply = supplyFTE('sk1', '2026-06', state);
    const demand = demandFTE('sk1', '2026-06', state);
    expect(supply - demand).toBeGreaterThan(0);
  });

  it('deficit: supply < demand => gap < 0', () => {
    const state: AppState = {
      ...baseState(),
      skillProfiles: [makeSkill('sk1')],
      resources: [makeResource('r1', 'sk1')],
      allocations: weeks.map((wk) => makeAlloc('r1', wk, 50)),
      demandLines: [makeDemandLine('dl1', 'sk1', '2026-06', 2.0)],
    };
    const supply = supplyFTE('sk1', '2026-06', state);
    const demand = demandFTE('sk1', '2026-06', state);
    expect(supply - demand).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------
// #7 — demandFTE sums multiple demand lines for same skill+month
// ---------------------------------------------------------------------------

describe('demandFTE – sums multiple lines', () => {
  it('two demand lines for same skill+month are summed', () => {
    const state: AppState = {
      ...baseState(),
      skillProfiles: [makeSkill('sk1')],
      demandLines: [
        makeDemandLine('dl1', 'sk1', '2026-06', 1.0),
        makeDemandLine('dl2', 'sk1', '2026-06', 0.5),
      ],
    };
    expect(demandFTE('sk1', '2026-06', state)).toBeCloseTo(1.5, 5);
  });

  it('lines for different month are excluded', () => {
    const state: AppState = {
      ...baseState(),
      skillProfiles: [makeSkill('sk1')],
      demandLines: [
        makeDemandLine('dl1', 'sk1', '2026-06', 1.0),
        makeDemandLine('dl2', 'sk1', '2026-07', 2.0),
      ],
    };
    expect(demandFTE('sk1', '2026-06', state)).toBeCloseTo(1.0, 5);
    expect(demandFTE('sk1', '2026-07', state)).toBeCloseTo(2.0, 5);
  });
});

// ---------------------------------------------------------------------------
// #16 — Inactive resource excluded from supply
// ---------------------------------------------------------------------------

describe('supplyFTE – inactive resource excluded (#16)', () => {
  it('active:false resource contributes 0 to supplyFTE', () => {
    const weeks = isoWeeksOverlappingMonth('2026-06').map((w) => w.weekKey);
    const state: AppState = {
      ...baseState(),
      skillProfiles: [makeSkill('sk1')],
      resources: [makeResource('r1', 'sk1', false)], // inactive
      allocations: weeks.map((wk) => makeAlloc('r1', wk, 100)),
    };
    expect(supplyFTE('sk1', '2026-06', state)).toBe(0);
  });

  it('only active resources count toward supply', () => {
    const weeks = isoWeeksOverlappingMonth('2026-06').map((w) => w.weekKey);
    const state: AppState = {
      ...baseState(),
      skillProfiles: [makeSkill('sk1')],
      resources: [
        makeResource('r1', 'sk1', true),  // active
        makeResource('r2', 'sk1', false), // inactive
      ],
      allocations: [
        ...weeks.map((wk) => makeAlloc('r1', wk, 100)),
        ...weeks.map((wk) => makeAlloc('r2', wk, 100)),
      ],
    };
    expect(supplyFTE('sk1', '2026-06', state)).toBeCloseTo(1.0, 5);
  });
});

// ---------------------------------------------------------------------------
// gapBySkillMonth — shape and correctness
// ---------------------------------------------------------------------------

describe('gapBySkillMonth – structure', () => {
  it('returns one cell per skill per horizon month, gap = supply - demand', () => {
    // Use weeks fully inside April 2026 (no boundary spill into another quarter)
    // 2026-W14: Mon 30 Mar – Sun 5 Apr  (Q2 2026 contains April)
    // Use only weeks whose Thursday falls in April (monthOfWeek='2026-04'):
    // W14 Thu=2 Apr, W15 Thu=9 Apr, W16 Thu=16 Apr, W17 Thu=23 Apr
    // All of these are in Q2 (2026-04).
    const aprilWeeks = isoWeeksOverlappingMonth('2026-04').map((w) => w.weekKey);
    const state: AppState = {
      ...baseState(),
      fiscalConfig: { fyStartMonth: 1, fyLabelScheme: 'endYear' },
      skillProfiles: [makeSkill('sk1'), makeSkill('sk2')],
      resources: [makeResource('r1', 'sk1')],
      // Only allocations in April weeks; April quarter = 2026-04
      allocations: aprilWeeks.map((wk) => makeAlloc('r1', wk, 100)),
      demandLines: [makeDemandLine('dl1', 'sk1', '2026-04', 0.3)],
      // Drive horizon: exactly one quarter (April quarter = 2026-04..2026-06)
      quarterCommitments: [{ quarterKey: '2026-04', committed: 0 }],
    };
    const cells = gapBySkillMonth(state);
    // April quarter covers 2026-04, 2026-05, 2026-06
    // 2 skills × 3 months = 6 cells
    expect(cells).toHaveLength(6);

    const cell = cells.find(
      (c) => c.skillProfileId === 'sk1' && c.periodKey === '2026-04',
    );
    expect(cell).toBeDefined();
    expect(cell!.gap).toBeCloseTo(cell!.supplyFTE - cell!.demandFTE, 10);
    expect(cell!.demandFTE).toBeCloseTo(0.3, 5);
  });
});

// ---------------------------------------------------------------------------
// gapBySkillQuarter — BD-weighted average (#quarter-weighting)
// A skill staffed only in month 1 of a quarter has supply between 0 and the
// month-1 value (weighted by that month's share of quarter business days).
// ---------------------------------------------------------------------------

describe('gapBySkillQuarter – BD-weighted average', () => {
  it('supply from only month-1 of quarter is weighted down by quarter BD share', () => {
    // Quarter: 2026-01, 2026-02, 2026-03
    const jan = '2026-01';
    const weeksJan = isoWeeksOverlappingMonth(jan).map((w) => w.weekKey);
    const state: AppState = {
      ...baseState(),
      fiscalConfig: { fyStartMonth: 1, fyLabelScheme: 'endYear' },
      skillProfiles: [makeSkill('sk1')],
      resources: [makeResource('r1', 'sk1')],
      // Resource is 100% only in January
      allocations: weeksJan.map((wk) => makeAlloc('r1', wk, 100)),
      demandLines: [],
      quarterCommitments: [{ quarterKey: '2026-01', committed: 0 }],
    };

    const cells = gapBySkillQuarter(state);
    const cell = cells.find(
      (c) => c.skillProfileId === 'sk1' && c.periodKey === '2026-01',
    );
    expect(cell).toBeDefined();

    // Supply in jan only, nothing in Feb/Mar => quarter supply < month-1 supply
    const monthSupply = supplyFTE('sk1', jan, state);
    expect(cell!.supplyFTE).toBeGreaterThan(0);
    expect(cell!.supplyFTE).toBeLessThan(monthSupply);

    // Exact check: supplyQ = (supplyJan * bdJan) / (bdJan + bdFeb + bdMar)
    const bdJan = businessDaysInMonth('2026-01', []);
    const bdFeb = businessDaysInMonth('2026-02', []);
    const bdMar = businessDaysInMonth('2026-03', []);
    const expected = (monthSupply * bdJan) / (bdJan + bdFeb + bdMar);
    expect(cell!.supplyFTE).toBeCloseTo(expected, 5);
  });

  it('demand is also BD-weighted across the quarter', () => {
    const state: AppState = {
      ...baseState(),
      fiscalConfig: { fyStartMonth: 1, fyLabelScheme: 'endYear' },
      skillProfiles: [makeSkill('sk1')],
      resources: [],
      allocations: [],
      demandLines: [
        makeDemandLine('dl1', 'sk1', '2026-01', 2.0), // only January demand
      ],
      quarterCommitments: [{ quarterKey: '2026-01', committed: 0 }],
    };

    const cells = gapBySkillQuarter(state);
    const cell = cells.find(
      (c) => c.skillProfileId === 'sk1' && c.periodKey === '2026-01',
    );
    expect(cell).toBeDefined();

    const bdJan = businessDaysInMonth('2026-01', []);
    const bdFeb = businessDaysInMonth('2026-02', []);
    const bdMar = businessDaysInMonth('2026-03', []);
    const expected = (2.0 * bdJan) / (bdJan + bdFeb + bdMar);
    expect(cell!.demandFTE).toBeCloseTo(expected, 5);
  });

  it('gap = supplyFTE - demandFTE in quarterly cells', () => {
    const weeksJan = isoWeeksOverlappingMonth('2026-01').map((w) => w.weekKey);
    const state: AppState = {
      ...baseState(),
      fiscalConfig: { fyStartMonth: 1, fyLabelScheme: 'endYear' },
      skillProfiles: [makeSkill('sk1')],
      resources: [makeResource('r1', 'sk1')],
      allocations: weeksJan.map((wk) => makeAlloc('r1', wk, 100)),
      demandLines: [makeDemandLine('dl1', 'sk1', '2026-01', 0.5)],
      quarterCommitments: [{ quarterKey: '2026-01', committed: 0 }],
    };

    const cells = gapBySkillQuarter(state);
    const cell = cells.find(
      (c) => c.skillProfileId === 'sk1' && c.periodKey === '2026-01',
    );
    expect(cell).toBeDefined();
    expect(cell!.gap).toBeCloseTo(cell!.supplyFTE - cell!.demandFTE, 10);
  });
});

// ---------------------------------------------------------------------------
// gapBySkillQuarter — GapCell shape check
// ---------------------------------------------------------------------------

describe('GapCell shape', () => {
  it('each cell has skillProfileId, periodKey, supplyFTE, demandFTE, gap', () => {
    const state: AppState = {
      ...baseState(),
      fiscalConfig: { fyStartMonth: 1, fyLabelScheme: 'endYear' },
      skillProfiles: [makeSkill('sk1')],
      demandLines: [makeDemandLine('dl1', 'sk1', '2026-01', 1.0)],
      quarterCommitments: [{ quarterKey: '2026-01', committed: 0 }],
    };
    const cells = gapBySkillQuarter(state);
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(cell).toHaveProperty('skillProfileId');
      expect(cell).toHaveProperty('periodKey');
      expect(cell).toHaveProperty('supplyFTE');
      expect(cell).toHaveProperty('demandFTE');
      expect(cell).toHaveProperty('gap');
      expect(typeof cell.supplyFTE).toBe('number');
      expect(typeof cell.demandFTE).toBe('number');
      expect(typeof cell.gap).toBe('number');
    }
  });
});
