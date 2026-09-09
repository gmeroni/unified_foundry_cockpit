// The hero roll-up: supply - demand per skill-month.
// supply and demand cells are produced in the same skills x months order, so a
// keyed join keeps them aligned even when either side is all zeros.
//
// The gap cannot be computed without supply AND demand, and the Cockpit needs
// all three at once, so the primitive is skillMonthRollup(): one pass, all three
// series. gapBySkillMonth / supplyBySkillMonth / demandBySkillMonth remain the
// narrow views onto it.

import type { AppState, ID, MonthKey } from '@/domain/types';
import { supplyBySkillMonth, type SkillMonthCell } from './capacity';
import { demandBySkillMonth } from './demand';
import { indexFteBySkillMonth, skillMonthKey } from './rollup';

export interface GapCell {
  skillProfileId: ID;
  monthKey: MonthKey;
  supplyFTE: number;
  demandFTE: number;
  gap: number; // supply - demand
}

/** Supply, demand and their gap over the same skills x months grid. */
export interface SkillMonthRollup {
  /** Skill-month supply FTE, in state.skillProfiles x months order. */
  supply: SkillMonthCell[];
  /** Skill-month demand FTE, same order. */
  demand: SkillMonthCell[];
  /** supply - demand, same order, carrying both sides for display. */
  gap: GapCell[];
}

/**
 * Memoized per (snapshot, months-array) identity. Both are immutable — the store
 * replaces `data` wholesale on every mutation, and month arrays come from
 * `useMemo`/`state.period.months` — so the roll-up for a given pair is constant.
 * Nested WeakMaps mean nothing is retained past its snapshot.
 */
const rollupCache = new WeakMap<AppState, WeakMap<ReadonlyArray<MonthKey>, SkillMonthRollup>>();

export function skillMonthRollup(
  state: AppState,
  months: MonthKey[] = state.period.months,
): SkillMonthRollup {
  let byMonths = rollupCache.get(state);
  if (!byMonths) {
    byMonths = new WeakMap<ReadonlyArray<MonthKey>, SkillMonthRollup>();
    rollupCache.set(state, byMonths);
  }
  const cached = byMonths.get(months);
  if (cached) return cached;

  const supply = supplyBySkillMonth(state, months);
  const demand = demandBySkillMonth(state, months);
  const demandByKey = indexFteBySkillMonth(demand);

  const gap = supply.map((s) => {
    const demandFTE = demandByKey.get(skillMonthKey(s.skillProfileId, s.monthKey)) ?? 0;
    return {
      skillProfileId: s.skillProfileId,
      monthKey: s.monthKey,
      supplyFTE: s.fte,
      demandFTE,
      gap: s.fte - demandFTE,
    };
  });

  const rollup: SkillMonthRollup = { supply, demand, gap };
  byMonths.set(months, rollup);
  return rollup;
}

export function gapBySkillMonth(
  state: AppState,
  months: MonthKey[] = state.period.months,
): GapCell[] {
  return skillMonthRollup(state, months).gap;
}

export function gapTone(gap: number): 'deficit' | 'surplus' | 'neutral' {
  if (Math.abs(gap) < 1e-6) return 'neutral';
  return gap < 0 ? 'deficit' : 'surplus';
}

export function maxAbsGap(cells: GapCell[]): number {
  let max = 0;
  for (const c of cells) {
    const abs = Math.abs(c.gap);
    if (abs > max) max = abs;
  }
  return max;
}

/**
 * The n most severe deficits (gap < 0), most negative first.
 *
 * Moved here from engine/kpis.ts, which is gone: `computeKpis` was reachable
 * only through a hook nothing called, and KpiStrip documents deliberately not
 * using it (it was pinned to the Q3 capacity quarter). This one function was the
 * live part, and it belongs beside the gap cells it ranks.
 */
export function biggestDeficits(cells: GapCell[], n: number): GapCell[] {
  return cells
    .filter((c) => c.gap < 0)
    .sort((a, b) => a.gap - b.gap)
    .slice(0, n);
}
