// T1 -> T2 supply roll-up.
// Monthly FTE is the PLAIN AVERAGE of the 4 weekly FTE values (always / 4,
// missing week counts as 0). No business days here — that lives in cost.ts.

import type { Allocation, AppState, ID, MonthKey, Resource, WeekKey } from '@/domain/types';
import { WEEKS_PER_MONTH } from '@/domain/period';
import { weeksOfMonth } from './time';

export interface SkillMonthCell {
  skillProfileId: ID;
  monthKey: MonthKey;
  fte: number;
}

/**
 * The allocation index, keyed on the allocations ARRAY identity. `state.allocations`
 * is immutable (every store mutation replaces the array wholesale), so the index
 * for a given array is a constant — and rebuilding it per caller is pure waste.
 * A WeakMap keeps no array alive past its snapshot.
 */
const allocationIndexCache = new WeakMap<ReadonlyArray<Allocation>, Map<string, number>>();

/** Index sparse allocations by `${resourceId}|${weekKey}` -> fte for O(1) lookup. */
export function indexAllocations(a: Allocation[]): Map<string, number> {
  const cached = allocationIndexCache.get(a);
  if (cached) return cached;
  const idx = new Map<string, number>();
  for (const alloc of a) {
    idx.set(`${alloc.resourceId}|${alloc.weekKey}`, alloc.fte);
  }
  allocationIndexCache.set(a, idx);
  return idx;
}

/** Mean of the month's 4 weekly FTE (missing week = 0, denominator always 4). */
export function resourceMonthlyFTE(
  resourceId: ID,
  month: MonthKey,
  idx: Map<string, number>,
): number {
  return monthlyFTEOverWeeks(resourceId, weeksOfMonth(month), idx);
}

/** {@link resourceMonthlyFTE} against pre-computed week keys (hot-loop form). */
function monthlyFTEOverWeeks(
  resourceId: ID,
  weeks: ReadonlyArray<WeekKey>,
  idx: Map<string, number>,
): number {
  let sum = 0;
  for (const w of weeks) {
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

  // Group resources by skill ONCE (was an O(skills x resources) filter inside the
  // loop). Built by walking state.resources in order, so each skill's bucket keeps
  // the same relative order the filter produced — the FTE summation order, and
  // therefore the floating-point result, is unchanged.
  const resourcesBySkill = new Map<ID, Resource[]>();
  for (const r of state.resources) {
    const bucket = resourcesBySkill.get(r.skillProfileId);
    if (bucket) bucket.push(r);
    else resourcesBySkill.set(r.skillProfileId, [r]);
  }

  // Week keys per month, once per month rather than once per resource-month.
  const weeksByMonth = new Map<MonthKey, WeekKey[]>();
  for (const m of months) {
    if (!weeksByMonth.has(m)) weeksByMonth.set(m, weeksOfMonth(m));
  }

  const cells: SkillMonthCell[] = [];
  for (const skill of state.skillProfiles) {
    const resources = resourcesBySkill.get(skill.id) ?? [];
    for (const monthKey of months) {
      const weeks = weeksByMonth.get(monthKey) ?? weeksOfMonth(monthKey);
      let fte = 0;
      for (const r of resources) {
        fte += monthlyFTEOverWeeks(r.id, weeks, idx);
      }
      cells.push({ skillProfileId: skill.id, monthKey, fte });
    }
  }
  return cells;
}
