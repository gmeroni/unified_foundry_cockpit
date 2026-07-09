// Period + enum constants. The horizon is fixed at one quarter (3 months × 4 weeks),
// but lives in state so more quarters can be added later without engine rework.

import type { Area, FundingSource, MonthKey, Period, WeekIndex } from './types';

export const WEEKS_PER_MONTH = 4;
export const WEEK_INDICES: WeekIndex[] = [1, 2, 3, 4];

/** Resource areas, in display order. Typed as Area (open string) so a new area is data, not code. */
export const AREAS: Area[] = ['Governance', 'Execution'];

export const FUNDING_SOURCES: FundingSource[] = ['EOS Core', 'EOS Growth', 'EOS Value', 'D&A'];

export const Q3_26_MONTHS: MonthKey[] = ['2026-07', '2026-08', '2026-09'];

export const Q3_26: Period = { label: 'Q3.26', months: Q3_26_MONTHS };

/**
 * Years the quarter selector spans. The Cockpit + Capacity quarter dropdowns
 * offer every quarter of these years, regardless of where estimates are
 * booked — so a multi-year plan can be staffed and reviewed ahead of demand.
 * Extend by adding a year here (year-generic; nothing else changes).
 */
export const PLANNING_YEARS: number[] = [2026, 2027, 2028];

/** Every quarter key across PLANNING_YEARS, chronological: 'Q1.26' … 'Q4.28'. */
export function allPlanningQuarters(): string[] {
  const out: string[] = [];
  for (const year of PLANNING_YEARS) {
    const yy = String(year).slice(2);
    for (let q = 1; q <= 4; q++) out.push(`Q${q}.${yy}`);
  }
  return out;
}

export const APP_NAME = 'Unified Foundry Resource & Contract Cockpit';
