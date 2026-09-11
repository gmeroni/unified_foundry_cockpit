// T1 -> T2 supply roll-up.
// Monthly FTE is the PLAIN AVERAGE of the 4 weekly FTE values (always / 4,
// missing week counts as 0). No business days here — that lives in cost.ts.

import type { Allocation, AppState, ID, MonthKey, Resource, WeekKey } from '@/domain/types';
import { WEEKS_PER_MONTH } from '@/domain/period';
import { quarterKeyOf, weeksOfMonth } from './time';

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
 * Supply per skill-month: sum resourceMonthlyFTE over every resource of a skill
 * WHO IS ON THAT MONTH'S QUARTER'S ROSTER. Iterates skills in
 * state.skillProfiles order x the passed months (defaults to the capacity
 * quarter; pass any quarter's months for multi-quarter roll-ups). Includes zero
 * cells.
 *
 * THE ROSTER FILTER IS NOT AN OPTIMISATION AND IT DOES NOT NORMALLY CHANGE THE
 * ANSWER. `src/state/slices/capacity.ts` enforces the invariant on WRITE --
 * `setAllocation` refuses a cell for a (resource, quarter) with no membership,
 * and `removeResourceFromQuarter` deletes that quarter's cells with it -- so on
 * data the app produced, every allocation already has a membership and this
 * filter removes nothing.
 *
 * It is here for the data the app did NOT produce. This function used to walk
 * `state.resources`, the global list, with no reference to `resourceQuarters` at
 * all, which meant it was the one reader that did not hold the invariant the
 * writers maintain. On 2026-09-11 the production store had 320 allocation cells
 * and an empty `resource_quarter` (see db/snapshot.ts's LockedMeta for how), and
 * the Team Capacity view rendered "Headcount 0" and "Areas staffed 0" -- both
 * roster-scoped -- directly above a "Team FTE - Q avg" of 11.75 and a full
 * supply grid, which were not. Two numbers on one page, disagreeing, each
 * correct about a different question. A page that contradicts itself is worse
 * than a page that is empty, because there is no way to tell which half to
 * believe.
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

  // Membership per quarter, built once. A Set per quarter rather than a scan of
  // `resourceQuarters` per resource-month: the roll-up is skills x months x
  // resources deep and the live store carries a membership row per person per
  // quarter.
  const rosterByQuarter = new Map<string, Set<ID>>();
  for (const m of state.resourceQuarters) {
    const bucket = rosterByQuarter.get(m.quarterKey);
    if (bucket) bucket.add(m.resourceId);
    else rosterByQuarter.set(m.quarterKey, new Set([m.resourceId]));
  }
  const rosterOfMonth = new Map<MonthKey, Set<ID>>();
  for (const m of months) {
    if (!rosterOfMonth.has(m)) {
      rosterOfMonth.set(m, rosterByQuarter.get(quarterKeyOf(m)) ?? new Set());
    }
  }

  const cells: SkillMonthCell[] = [];
  for (const skill of state.skillProfiles) {
    const resources = resourcesBySkill.get(skill.id) ?? [];
    for (const monthKey of months) {
      const weeks = weeksByMonth.get(monthKey) ?? weeksOfMonth(monthKey);
      const roster = rosterOfMonth.get(monthKey)!;
      let fte = 0;
      for (const r of resources) {
        // Summation ORDER is unchanged -- `resources` is still walked in
        // state.resources order -- so a skipped person cannot perturb the
        // floating-point result of the people around them.
        if (!roster.has(r.id)) continue;
        fte += monthlyFTEOverWeeks(r.id, weeks, idx);
      }
      cells.push({ skillProfileId: skill.id, monthKey, fte });
    }
  }
  return cells;
}

/**
 * Allocation cells whose (resource, quarter) holds NO membership row.
 *
 * This exists because of what `supplyBySkillMonth` now does about them. That
 * function used to COUNT an orphan cell, deliberately, and
 * src/engine/capacity.test.ts argued the case in three numbered points. The
 * strongest was: a filter makes a broken payload look fine, and the honest
 * symptom is supply that does not match the roster, which someone can see.
 *
 * Half of that turned out to be right. On 2026-09-11 the mismatch WAS visible
 * -- "Headcount 0" over 11.75 FTE of supply -- and it was not diagnosable by
 * the person looking at it, who reasonably read it as their data having been
 * deleted, twice, across two sessions. But the other half of the warning stands:
 * now that supply is roster-scoped, an orphan cell is INVISIBLE. The page is
 * self-consistent and quietly wrong, which is the trade that comment predicted.
 *
 * So the corruption gets its own name instead of being inferred from two
 * disagreeing numbers. Pure and cheap, so any caller can ask: the Capacity view
 * can warn, a test can assert zero, `npm run check:fidelity` can refuse.
 *
 * NOT the same question as "is the store's guard working". The guard
 * (src/state/slices/capacity.ts) prevents the app from CREATING one of these.
 * Every orphan that has ever existed here arrived another way -- a migration
 * whose backfill was overwritten, a hand-edited file, an import.
 */
export function orphanAllocations(state: AppState): Allocation[] {
  const member = new Set(state.resourceQuarters.map((m) => `${m.resourceId}|${m.quarterKey}`));
  return state.allocations.filter(
    (a) => !member.has(`${a.resourceId}|${quarterKeyOf(a.weekKey.slice(0, 7) as MonthKey)}`),
  );
}
