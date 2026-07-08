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

export const APP_NAME = 'Unified Foundry Resource & Contract Cockpit';
