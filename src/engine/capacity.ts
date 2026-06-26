import type { AppState, ID, MonthKey } from '../domain/types';
import {
  businessDaysInMonth,
  isoWeeksOverlappingMonth,
  monthsInQuarter,
  orderedQuarterKeys,
} from './time';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface GapCell {
  skillProfileId: ID;
  /** monthKey for gapBySkillMonth, quarterKey for gapBySkillQuarter */
  periodKey: string;
  supplyFTE: number;
  demandFTE: number;
  /** supplyFTE - demandFTE  (>0 surplus, <0 deficit) */
  gap: number;
}

// ---------------------------------------------------------------------------
// resourceMonthlyFTE
//
// Business-day-weighted average allocation across the month expressed as FTE.
// Each ISO week overlapping the month contributes:
//   (pct / 100) * (businessDaysOfThatWeekInMonth / totalBusinessDaysInMonth)
// ---------------------------------------------------------------------------

export function resourceMonthlyFTE(
  resourceId: ID,
  monthKey: MonthKey,
  state: AppState,
): number {
  const bdMonth = businessDaysInMonth(monthKey, state.businessDayOverrides);
  if (bdMonth === 0) return 0;

  const weeks = isoWeeksOverlappingMonth(monthKey);
  let fte = 0;
  for (const { weekKey, businessDaysInMonth: bdWeekInMonth } of weeks) {
    const alloc = state.allocations.find(
      (a) => a.resourceId === resourceId && a.weekKey === weekKey,
    );
    const pct = alloc?.pct ?? 0;
    fte += (pct / 100) * (bdWeekInMonth / bdMonth);
  }
  return fte;
}

// ---------------------------------------------------------------------------
// supplyFTE
//
// Sum of resourceMonthlyFTE for all *active* resources with the given skill.
// ---------------------------------------------------------------------------

export function supplyFTE(
  skillProfileId: ID,
  monthKey: MonthKey,
  state: AppState,
): number {
  let total = 0;
  for (const resource of state.resources) {
    if (resource.skillProfileId !== skillProfileId) continue;
    if (!resource.active) continue;
    total += resourceMonthlyFTE(resource.id, monthKey, state);
  }
  return total;
}

// ---------------------------------------------------------------------------
// demandFTE
//
// Sum of fte from demand lines matching (skillProfileId, monthKey).
// ---------------------------------------------------------------------------

export function demandFTE(
  skillProfileId: ID,
  monthKey: MonthKey,
  state: AppState,
): number {
  let total = 0;
  for (const line of state.demandLines) {
    if (line.skillProfileId === skillProfileId && line.monthKey === monthKey) {
      total += line.fte;
    }
  }
  return total;
}

// ---------------------------------------------------------------------------
// Horizon months
//
// Union of monthsInQuarter for every quarter in orderedQuarterKeys, deduped
// and kept in chronological (lexicographic) order.
// ---------------------------------------------------------------------------

function horizonMonths(state: AppState): MonthKey[] {
  const seen = new Set<MonthKey>();
  const ordered: MonthKey[] = [];
  for (const qk of orderedQuarterKeys(state)) {
    for (const m of monthsInQuarter(qk, state.fiscalConfig)) {
      if (!seen.has(m)) {
        seen.add(m);
        ordered.push(m);
      }
    }
  }
  // Keep chronological — quarter keys are already sorted so months come out in
  // order, but sort to be safe against edge-cases (e.g. fiscal year spanning
  // calendar boundaries could produce out-of-order insertions).
  return ordered.sort();
}

// ---------------------------------------------------------------------------
// gapBySkillMonth
//
// One GapCell per (skillProfile × horizonMonth).
// skillProfiles are iterated in state.skillProfiles order.
// ---------------------------------------------------------------------------

export function gapBySkillMonth(state: AppState): GapCell[] {
  const months = horizonMonths(state);
  const cells: GapCell[] = [];
  for (const skill of state.skillProfiles) {
    for (const month of months) {
      const s = supplyFTE(skill.id, month, state);
      const d = demandFTE(skill.id, month, state);
      cells.push({
        skillProfileId: skill.id,
        periodKey: month,
        supplyFTE: s,
        demandFTE: d,
        gap: s - d,
      });
    }
  }
  return cells;
}

// ---------------------------------------------------------------------------
// gapBySkillQuarter
//
// One GapCell per (skillProfile × quarterKey).
// supply_q  = (Σ_m supplyFTE(skill, m) * bd_m) / (Σ_m bd_m)
// demand_q  = (Σ_m demandFTE(skill, m) * bd_m) / (Σ_m bd_m)
// When the total business days of the quarter is 0, both are 0.
// ---------------------------------------------------------------------------

export function gapBySkillQuarter(state: AppState): GapCell[] {
  const quarters = orderedQuarterKeys(state);
  const cells: GapCell[] = [];
  for (const skill of state.skillProfiles) {
    for (const qk of quarters) {
      const months = monthsInQuarter(qk, state.fiscalConfig);
      let totalBd = 0;
      let weightedSupply = 0;
      let weightedDemand = 0;
      for (const m of months) {
        const bd = businessDaysInMonth(m, state.businessDayOverrides);
        totalBd += bd;
        weightedSupply += supplyFTE(skill.id, m, state) * bd;
        weightedDemand += demandFTE(skill.id, m, state) * bd;
      }
      const s = totalBd === 0 ? 0 : weightedSupply / totalBd;
      const d = totalBd === 0 ? 0 : weightedDemand / totalBd;
      cells.push({
        skillProfileId: skill.id,
        periodKey: qk,
        supplyFTE: s,
        demandFTE: d,
        gap: s - d,
      });
    }
  }
  return cells;
}
