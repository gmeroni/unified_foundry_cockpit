// React binding layer. Components read derived numbers through these hooks so the
// engine roll-ups run inside a useMemo keyed on the immutable `data` snapshot —
// they recompute only when a mutation replaces `data`, not on unrelated renders.

import { useMemo } from 'react';
import type { AppState, ID, MonthKey, SkillProfile } from '../domain/types';
import {
  computeCost,
  computeKpis,
  demandBySkillMonth,
  gapBySkillMonth,
  supplyBySkillMonth,
  type CostBreakdown,
  type GapCell,
  type Kpis,
  type SkillMonthCell,
} from '../engine/index';
import { useStore } from './store';

export function useData(): AppState {
  return useStore((s) => s.data);
}

// The month-scoped hooks default to the capacity quarter (period.months) but
// accept an explicit month set so a quarter selector can drive them.
export function useSupplyBySkillMonth(months?: MonthKey[]): SkillMonthCell[] {
  const data = useData();
  const ms = months ?? data.period.months;
  return useMemo(() => supplyBySkillMonth(data, ms), [data, ms]);
}

export function useDemandBySkillMonth(
  months?: MonthKey[],
  projectIds?: ReadonlyArray<ID>,
): SkillMonthCell[] {
  const data = useData();
  const ms = months ?? data.period.months;
  return useMemo(() => demandBySkillMonth(data, ms, projectIds), [data, ms, projectIds]);
}

export function useGapBySkillMonth(months?: MonthKey[]): GapCell[] {
  const data = useData();
  const ms = months ?? data.period.months;
  return useMemo(() => gapBySkillMonth(data, ms), [data, ms]);
}

export function useCost(): CostBreakdown {
  const data = useData();
  return useMemo(() => computeCost(data), [data]);
}

export function useKpis(): Kpis {
  const data = useData();
  return useMemo(() => computeKpis(data), [data]);
}

/** Skill profiles sorted by their display order. */
export function useOrderedSkills(): SkillProfile[] {
  const data = useData();
  return useMemo(
    () => [...data.skillProfiles].sort((a, b) => a.order - b.order),
    [data],
  );
}
