// Synthetic AppState builders for the refactor safety net.
//
// Everything here is INVENTED — no client project names, no real people, no real
// € figures. Round fixture rates (threshold 10 MD, baseline €100, legacy flex
// 50/200, new flex 30/120, July forced to 20 business days) make every expected
// value checkable by hand in the test that asserts it.
//
// These builders exist to reach the paths `seedState()` never touches: descoped
// credits, non-null fundingSplit, WO overrides, per-row rate overrides, both
// rate eras, WOs with no estimate home, and null / zero-Actual client estimates.

import type {
  AppState,
  Estimate,
  EstimateRow,
  MonthKey,
  Project,
  RateConfig,
  Sow,
} from '@/domain/types';

/** Fixture rates — deliberately round so expected values are hand-checkable. */
export const FX_RATES: RateConfig = {
  currency: 'EUR',
  baselineThresholdMD: 10,
  baselineRate: 100,
  flexSimpleRate: 50, // legacy (pre-cutoff)
  flexPremiumRate: 200, // legacy (pre-cutoff)
  newFlexSimpleRate: 30, // post-cutoff
  newFlexPremiumRate: 120, // post-cutoff
};

/** Skill A bills the simple flex rate, skill B the premium one. */
export const FX_SKILLS = [
  { id: 'sk-simple', name: 'Simple', premiumFlex: false, order: 0 },
  { id: 'sk-premium', name: 'Premium', premiumFlex: true, order: 1 },
] as const;

/** A createdAt strictly BEFORE `RATE_CUTOFF_ISO` — legacy flex rates. */
export const PRE_CUTOFF_ISO = '2026-01-15T00:00:00.000Z';
/** A createdAt ON/AFTER `RATE_CUTOFF_ISO` — new flex rates. */
export const POST_CUTOFF_ISO = '2026-09-01T00:00:00.000Z';

/** July = 20 business days, October = 10 — so MD math stays whole. */
export const FX_BUSINESS_DAYS = [
  { monthKey: '2026-07' as MonthKey, businessDays: 20 },
  { monthKey: '2026-10' as MonthKey, businessDays: 10 },
];

/** A live, pre-cutoff project on one month (2026-07 => Q3.26). */
export function fxProject(id: string, over: Partial<Project> = {}): Project {
  return {
    id,
    name: id,
    description: '',
    order: 0,
    createdAt: PRE_CUTOFF_ISO,
    fundingSource: 'D&A',
    fundingSplit: null,
    estimateMonths: ['2026-07'],
    woByQuarter: {},
    descoped: false,
    clientEstimate: null,
    creditWo: null,
    ...over,
  };
}

/** An estimate row; `rateOverride` defaults to null (auto / tiered). */
export function fxRow(
  id: string,
  projectId: string,
  skillProfileId: string = FX_SKILLS[0].id,
  over: Partial<EstimateRow> = {},
): EstimateRow {
  return {
    id,
    projectId,
    roleLabel: skillProfileId,
    skillProfileId,
    order: 0,
    rateOverride: null,
    ...over,
  };
}

export function fxEstimate(rowId: string, monthKey: MonthKey, fte: number): Estimate {
  return { rowId, monthKey, fte };
}

export function fxSow(code: string, order = 0, over: Partial<Sow> = {}): Sow {
  return { code, order, ...over };
}

/** A complete, valid AppState with no projects — compose the rest per test. */
export function fxState(over: Partial<AppState> = {}): AppState {
  return {
    schemaVersion: 9,
    period: { label: 'Q3.26', months: ['2026-07', '2026-08', '2026-09'] },
    estimateMonths: ['2026-07'],
    skillProfiles: FX_SKILLS.map((s) => ({ ...s })),
    resources: [],
    allocations: [],
    resourceQuarters: [],
    projects: [],
    estimateRows: [],
    estimates: [],
    sows: [],
    rateConfig: { ...FX_RATES },
    businessDayOverrides: FX_BUSINESS_DAYS.map((b) => ({ ...b })),
    meta: { appName: 'fixture', createdAt: PRE_CUTOFF_ISO, updatedAt: PRE_CUTOFF_ISO },
    ...over,
  };
}

/** Round float noise off a money figure so a diff reads as € not as 1e-11. */
export function money(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** A Map<string, number> as a key-sorted plain object with money-rounded values. */
export function moneyRecord(m: Map<string, number> | undefined): Record<string, number> {
  if (!m) return {};
  return Object.fromEntries(
    [...m].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, money(v)]),
  );
}
