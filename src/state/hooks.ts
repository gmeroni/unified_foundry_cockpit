import { useMemo } from 'react';
import type { AppState, QuarterKey } from '../domain/types';
import {
  gapBySkillMonth,
  gapBySkillQuarter,
  orderedQuarterKeys,
  quarterFinancials,
} from '../engine';
import type { GapCell, QuarterFinancials } from '../engine';
import { useStore } from './store';

/** The single source of truth. */
export const useData = (): AppState => useStore((s) => s.data);

/** Chronological quarter keys touched by any data. Memoized on `data`. */
export function useOrderedQuarters(): QuarterKey[] {
  const data = useData();
  return useMemo(() => orderedQuarterKeys(data), [data]);
}

/** Full per-quarter financial roll-up (committed/actual/variance/carry). */
export function useQuarterFinancials(): QuarterFinancials[] {
  const data = useData();
  return useMemo(() => quarterFinancials(data), [data]);
}

/** Supply/demand gap per (skill × horizon month). */
export function useGapBySkillMonth(): GapCell[] {
  const data = useData();
  return useMemo(() => gapBySkillMonth(data), [data]);
}

/** Supply/demand gap per (skill × quarter). */
export function useGapBySkillQuarter(): GapCell[] {
  const data = useData();
  return useMemo(() => gapBySkillQuarter(data), [data]);
}
