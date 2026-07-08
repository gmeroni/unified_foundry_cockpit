// T1 -> T2 supply roll-up.
// Monthly FTE is the PLAIN AVERAGE of the 4 weekly FTE values (always / 4,
// missing week counts as 0). No business days here — that lives in cost.ts.

import type { Allocation, AppState, ID, MonthKey } from '../domain/types';
import { WEEKS_PER_MONTH } from '../domain/period';
import { weeksOfMonth } from './time';

export interface SkillMonthCell {
  skillProfileId: ID;
  monthKey: MonthKey;
  fte: number;
}

/** Index sparse allocations by `${resourceId}|${weekKey}` -> fte for O(1) lookup. */
export function indexAllocations(a: Allocation[]): Map<string, number> {
  const idx = new Map<string, number>();
  for (const alloc of a) {
    idx.set(`${alloc.resourceId}|${alloc.weekKey}`, alloc.fte);
  }
  return idx;
}

/** Mean of the month's 4 weekly FTE (missing week = 0, denominator always 4). */
export function resourceMonthlyFTE(
  resourceId: ID,
  month: MonthKey,
  idx: Map<string, number>,
): number {
  let sum = 0;
  for (const w of weeksOfMonth(month)) {
    sum += idx.get(`${resourceId}|${w}`) ?? 0;
  }
  return sum / WEEKS_PER_MONTH;
}

/**
 * Supply per skill-month: sum resourceMonthlyFTE over every resource of a skill.
 * Iterates skills in state.skillProfiles order x the passed months (defaults to
 * the capacity quarter; pass any quarter's months for multi-quarter roll-ups).
 * Includes zero cells.
 */
export function supplyBySkillMonth(
  state: AppState,
  months: MonthKey[] = state.period.months,
): SkillMonthCell[] {
  const idx = indexAllocations(state.allocations);
  const cells: SkillMonthCell[] = [];
  for (const skill of state.skillProfiles) {
    const resources = state.resources.filter((r) => r.skillProfileId === skill.id);
    for (const monthKey of months) {
      let fte = 0;
      for (const r of resources) {
        fte += resourceMonthlyFTE(r.id, monthKey, idx);
      }
      cells.push({ skillProfileId: skill.id, monthKey, fte });
    }
  }
  return cells;
}
