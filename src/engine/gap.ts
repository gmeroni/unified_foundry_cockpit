// The hero roll-up: supply - demand per skill-month.
// supply and demand cells are produced in the same skills x months order, so a
// keyed join keeps them aligned even when either side is all zeros.

import type { AppState, ID, MonthKey } from '../domain/types';
import { supplyBySkillMonth } from './capacity';
import { demandBySkillMonth } from './demand';

export interface GapCell {
  skillProfileId: ID;
  monthKey: MonthKey;
  supplyFTE: number;
  demandFTE: number;
  gap: number; // supply - demand
}

export function gapBySkillMonth(
  state: AppState,
  months: MonthKey[] = state.period.months,
): GapCell[] {
  const supply = supplyBySkillMonth(state, months);
  const demand = demandBySkillMonth(state, months);
  const demandByKey = new Map(demand.map((c) => [`${c.skillProfileId}|${c.monthKey}`, c.fte]));

  return supply.map((s) => {
    const demandFTE = demandByKey.get(`${s.skillProfileId}|${s.monthKey}`) ?? 0;
    return {
      skillProfileId: s.skillProfileId,
      monthKey: s.monthKey,
      supplyFTE: s.fte,
      demandFTE,
      gap: s.fte - demandFTE,
    };
  });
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

/** 0..1 tint strength for heatmap shading. 0 when there is no gap to scale against. */
export function tintIntensity(gap: number, maxAbs: number): number {
  if (maxAbs <= 0) return 0;
  return Math.min(1, Math.abs(gap) / maxAbs);
}
