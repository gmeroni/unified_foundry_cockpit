// React binding layer. Components read derived numbers through these hooks so the
// engine roll-ups run inside a useMemo keyed on the immutable `data` snapshot —
// they recompute only when a mutation replaces `data`, not on unrelated renders.

import { useMemo } from 'react';
import type { AppState, ID, MonthKey, SkillProfile } from '@/domain/types';
import {
  computeCost,
  demandBySkillMonth,
  skillMonthRollup,
  supplyBySkillMonth,
  type CostBreakdown,
  type GapCell,
  type SkillMonthCell,
  type SkillMonthRollup,
} from '@/engine';
import { useStore } from './store';

export function useData(): AppState {
  return useStore((s) => s.data);
}

// The month-scoped hooks default to the capacity quarter (period.months) but
// accept an explicit month set so a quarter selector can drive them.

/**
 * Supply, demand and gap over one skills x months grid, in a single engine pass.
 * The engine memoizes on (snapshot, months) identity, so several components
 * asking for the same quarter share one computation.
 */
export function useSkillMonthRollup(months?: MonthKey[]): SkillMonthRollup {
  const data = useData();
  const ms = months ?? data.period.months;
  return useMemo(() => skillMonthRollup(data, ms), [data, ms]);
}

/** Supply only — for views that never ask for demand (Capacity). */
export function useSupplyBySkillMonth(months?: MonthKey[]): SkillMonthCell[] {
  const data = useData();
  const ms = months ?? data.period.months;
  return useMemo(() => supplyBySkillMonth(data, ms), [data, ms]);
}

/** Demand only. The unfiltered case reuses the shared roll-up's demand series. */
export function useDemandBySkillMonth(
  months?: MonthKey[],
  projectIds?: ReadonlyArray<ID>,
): SkillMonthCell[] {
  const data = useData();
  const ms = months ?? data.period.months;
  return useMemo(
    () =>
      projectIds ? demandBySkillMonth(data, ms, projectIds) : skillMonthRollup(data, ms).demand,
    [data, ms, projectIds],
  );
}

export function useGapBySkillMonth(months?: MonthKey[]): GapCell[] {
  return useSkillMonthRollup(months).gap;
}

export function useCost(): CostBreakdown {
  const data = useData();
  return useMemo(() => computeCost(data), [data]);
}

/**
 * Skill profiles sorted by their display order. Keyed on `data.skillProfiles`,
 * NOT `data` — otherwise every unrelated mutation returns a new array identity
 * and invalidates the downstream memos in all eight consumers.
 */
export function useOrderedSkills(): SkillProfile[] {
  const skillProfiles = useStore((s) => s.data.skillProfiles);
  return useMemo(() => [...skillProfiles].sort((a, b) => a.order - b.order), [skillProfiles]);
}

/**
 * The set of Work Order codes that exist. Four views built this by hand.
 *
 * Used to tell a "credited to a WO" descoped project from an uncredited one —
 * `resolveCreditWo` only treats `creditWo` as a credit when the WO is real.
 * Keyed on `data.sows` so an unrelated mutation doesn't invalidate it.
 */
export function useKnownWoCodes(): ReadonlySet<string> {
  const sows = useStore((s) => s.data.sows);
  return useMemo(() => new Set(sows.map((s) => s.code)), [sows]);
}
