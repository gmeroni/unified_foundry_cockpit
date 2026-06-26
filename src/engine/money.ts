import type {
  AppState,
  BusinessDayOverride,
  DemandLine,
  ID,
  QuarterKey,
  RateCard,
  SkillProfile,
} from '../domain/types';
import { businessDaysInMonth, monthsInQuarter, quarterKeyOf } from './time';
import { resolveRatePerDay } from './rates';

// ─── exported interface ────────────────────────────────────────────────────────

export interface QuarterFinancials {
  /** Canonical anchor month key ('YYYY-MM') of the quarter's first month. */
  quarterKey: QuarterKey;
  /** From `state.quarterCommitments`; defaults to 0 when absent. */
  committed: number;
  /** Computed sum of demand-line costs for all projects in this quarter. */
  actual: number;
  /** `committed - actual`. Positive = under-spend credit; negative = overrun. */
  variance: number;
  /** Previous quarter's `carryOut`; 0 for the first quarter. */
  carryIn: number;
  /** `carryIn + variance`. Running balance: + = credit, - = debit. */
  carryOut: number;
}

// ─── demandLineCost ────────────────────────────────────────────────────────────

/**
 * Cost for a single demand line.
 *
 * `cost = line.fte × businessDaysInMonth(line.monthKey, overrides) × resolveRatePerDay(...)`
 *
 * Full precision — no rounding inside the engine.
 */
export function demandLineCost(
  line: DemandLine,
  profile: SkillProfile,
  rateCard: RateCard,
  overrides: BusinessDayOverride[],
): number {
  const days = businessDaysInMonth(line.monthKey, overrides);
  const rate = resolveRatePerDay(line.demandClass, profile, rateCard);
  return line.fte * days * rate;
}

// ─── projectQuarterCost ────────────────────────────────────────────────────────

/**
 * Sum of demand-line costs for a single project within a quarter.
 *
 * Lines referencing a missing `skillProfile` are silently skipped (defensive).
 */
export function projectQuarterCost(
  projectId: ID,
  quarterKey: QuarterKey,
  state: AppState,
): number {
  const quarterMonths = new Set(monthsInQuarter(quarterKey, state.fiscalConfig));
  const profileMap = new Map<ID, SkillProfile>(
    state.skillProfiles.map((p) => [p.id, p]),
  );

  let total = 0;
  for (const line of state.demandLines) {
    if (line.projectId !== projectId) continue;
    if (!quarterMonths.has(line.monthKey)) continue;
    const profile = profileMap.get(line.skillProfileId);
    if (profile === undefined) continue; // defensive skip
    total += demandLineCost(line, profile, state.rateCard, state.businessDayOverrides);
  }
  return total;
}

// ─── quarterActual ─────────────────────────────────────────────────────────────

/**
 * Sum of demand-line costs for ALL projects within a quarter.
 */
export function quarterActual(quarterKey: QuarterKey, state: AppState): number {
  const quarterMonths = new Set(monthsInQuarter(quarterKey, state.fiscalConfig));
  const profileMap = new Map<ID, SkillProfile>(
    state.skillProfiles.map((p) => [p.id, p]),
  );

  let total = 0;
  for (const line of state.demandLines) {
    if (!quarterMonths.has(line.monthKey)) continue;
    const profile = profileMap.get(line.skillProfileId);
    if (profile === undefined) continue;
    total += demandLineCost(line, profile, state.rateCard, state.businessDayOverrides);
  }
  return total;
}

// ─── quarterBreakdownByProject ─────────────────────────────────────────────────

/**
 * Per-project cost breakdown for a quarter.
 *
 * - One entry per project that has ≥1 demand line in the quarter.
 * - Ordered by position in `state.projects`.
 * - Costs are computed independently per project then summed; because
 *   `demandLineCost` is deterministic and uses full precision, the sum of
 *   entries' costs equals `quarterActual` exactly (no penny drift).
 */
export function quarterBreakdownByProject(
  quarterKey: QuarterKey,
  state: AppState,
): { projectId: ID; cost: number }[] {
  // Collect project ids in state.projects order, filtering to those with demand
  const result: { projectId: ID; cost: number }[] = [];

  for (const project of state.projects) {
    const cost = projectQuarterCost(project.id, quarterKey, state);
    // Only include projects that actually have demand lines contributing cost
    // (a project with all lines skipped due to missing profile would have cost 0
    //  but we still only include it if it would have matched lines in the quarter)
    const quarterMonths = new Set(monthsInQuarter(quarterKey, state.fiscalConfig));
    const hasLines = state.demandLines.some(
      (l) => l.projectId === project.id && quarterMonths.has(l.monthKey),
    );
    if (hasLines) {
      result.push({ projectId: project.id, cost });
    }
  }

  return result;
}

// ─── financialQuarterKeys ──────────────────────────────────────────────────────

/**
 * Quarters that carry money: those with a commitment or any demand line.
 * Deliberately excludes capacity-only quarters (e.g. a boundary staffing week
 * whose ISO Thursday tips into an otherwise-empty next quarter) so the financial
 * roll-up never shows phantom €0 rows. Chronological, unique.
 */
export function financialQuarterKeys(state: AppState): QuarterKey[] {
  const set = new Set<QuarterKey>();
  for (const c of state.quarterCommitments) set.add(c.quarterKey);
  for (const line of state.demandLines)
    set.add(quarterKeyOf(line.monthKey, state.fiscalConfig));
  return [...set].sort();
}

// ─── quarterFinancials ─────────────────────────────────────────────────────────

/**
 * Full financial roll-up across the quarters that carry money (see
 * `financialQuarterKeys`). The carry chain starts at 0 for the first quarter and
 * threads through every subsequent quarter. Skipping money-empty quarters does
 * not change the running balance (a 0-variance quarter is a no-op for carry).
 */
export function quarterFinancials(state: AppState): QuarterFinancials[] {
  const keys = financialQuarterKeys(state);
  const commitmentMap = new Map<QuarterKey, number>(
    state.quarterCommitments.map((c) => [c.quarterKey, c.committed]),
  );

  const result: QuarterFinancials[] = [];
  let previousCarryOut = 0;

  for (const quarterKey of keys) {
    const committed = commitmentMap.get(quarterKey) ?? 0;
    const actual = quarterActual(quarterKey, state);
    const variance = committed - actual;
    const carryIn = previousCarryOut;
    const carryOut = carryIn + variance;

    result.push({ quarterKey, committed, actual, variance, carryIn, carryOut });
    previousCarryOut = carryOut;
  }

  return result;
}
