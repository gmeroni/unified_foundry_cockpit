// Period + enum constants. The horizon is fixed at one quarter (3 months × 4 weeks),
// but lives in state so more quarters can be added later without engine rework.

import type { Area, MonthKey, Period, WeekIndex } from './types';

export const WEEKS_PER_MONTH = 4;
export const WEEK_INDICES: WeekIndex[] = [1, 2, 3, 4];

/** Resource areas, in display order. Typed as Area (open string) so a new area is data, not code. */
export const AREAS: Area[] = ['Governance', 'Execution'];

// Re-exported from the generated module so the union, this list and the
// database's funding_source table are one fact rather than three copies.
export { FUNDING_SOURCES } from './generated';

export const Q3_26_MONTHS: MonthKey[] = ['2026-07', '2026-08', '2026-09'];

export const Q3_26: Period = { label: 'Q3.26', months: Q3_26_MONTHS };

/**
 * How many years PAST the current one the quarter selector reaches, so a
 * multi-year plan can be staffed ahead of demand. The window is otherwise
 * DERIVED (see planningQuarters) — never a hardcoded set of years — so it rolls
 * forward automatically as time passes and always covers the data on hand.
 */
export const PLANNING_YEARS_AHEAD = 2;

/**
 * How far (years) the selector will follow the data past its now-relative window,
 * before treating a year as a typo/garbage and ignoring it. Keeps one stray or
 * mistyped month (e.g. '2299-01', or an empty '' that parses to year 0) from
 * ballooning the dropdown into hundreds of quarters.
 */
const MAX_DATA_SPAN_YEARS = 15;

/** True for a well-formed 'YYYY-MM' month key (guards the two-digit-year math). */
function isMonthKey(m: string): boolean {
  return /^\d{4}-\d{2}$/.test(m);
}

/**
 * Every quarter key the Cockpit + Capacity selectors offer, chronological.
 * The year span is dynamic: from the earliest of {this year, any year present
 * in `months`} to the latest of {this year + PLANNING_YEARS_AHEAD, any year in
 * `months`}. So it always includes the current quarter, a couple of years of
 * runway, AND every quarter that actually holds data — with no fixed years to
 * go stale. Malformed months are ignored and data years are clamped to a sane
 * band around `now` (see MAX_DATA_SPAN_YEARS) so bad data can't explode the
 * list. Re-derived on load and whenever the horizon changes; `now` is captured
 * per call (injectable for testing).
 */
export function planningQuarters(months: MonthKey[], now: Date = new Date()): string[] {
  const nowYear = now.getUTCFullYear();
  const dataYears = months
    .filter(isMonthKey)
    .map((m) => Number(m.slice(0, 4)))
    .filter((y) => y >= nowYear - MAX_DATA_SPAN_YEARS && y <= nowYear + MAX_DATA_SPAN_YEARS);
  const startYear = Math.min(nowYear, ...dataYears);
  const endYear = Math.max(nowYear + PLANNING_YEARS_AHEAD, ...dataYears);
  const out: string[] = [];
  for (let year = startYear; year <= endYear; year++) {
    const yy = String(year).slice(2);
    for (let q = 1; q <= 4; q++) out.push(`Q${q}.${yy}`);
  }
  return out;
}

export const APP_NAME = 'Unified Foundry Resource & Contract Cockpit';
