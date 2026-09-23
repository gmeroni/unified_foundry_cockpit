// Time & calendar helpers. Week keys are month-relative (W1..W4), NOT ISO weeks.
// Business-day math is computed in UTC to stay timezone-agnostic.

import type { BusinessDayOverride, MonthKey, Period, WeekIndex, WeekKey } from '@/domain/types';
import { WEEK_INDICES } from '@/domain/period';

const MONTH_ABBR = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** `${month}-W${i}` — e.g. weekKey('2026-07', 3) => '2026-07-W3'. */
export function weekKey(month: MonthKey, i: WeekIndex): WeekKey {
  return `${month}-W${i}`;
}

/** Inverse of weekKey. Splits on the trailing '-W' so the 'YYYY-MM' month is preserved. */
export function parseWeekKey(w: WeekKey): { monthKey: MonthKey; index: WeekIndex } {
  const at = w.lastIndexOf('-W');
  const monthKey = w.slice(0, at);
  const index = Number(w.slice(at + 2)) as WeekIndex;
  return { monthKey, index };
}

/** The 4 week keys of a month, in order (W1..W4). */
export function weeksOfMonth(month: MonthKey): WeekKey[] {
  return WEEK_INDICES.map((i) => weekKey(month, i));
}

/** All 12 week keys of the quarter (3 months x 4 weeks), in order. */
export function quarterWeeks(period: Period): WeekKey[] {
  return period.months.flatMap((m) => weeksOfMonth(m));
}

/** '2026-07' => 'Jul 26'. */
export function monthLabel(month: MonthKey): string {
  const [year, mm] = month.split('-');
  const monthIndex = Number(mm) - 1;
  return `${MONTH_ABBR[monthIndex]} ${year.slice(2)}`;
}

/** '2026-07-W3' => 'W3'. */
export function weekLabel(w: WeekKey): string {
  return `W${parseWeekKey(w).index}`;
}

/** The calendar-quarter key for `now` (defaults to today), e.g. Jul 2026 => 'Q3.26'. */
export function currentQuarterKey(now: Date = new Date()): string {
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  return quarterKeyOf(month);
}

/**
 * The quarter to select by default. Prefers the current calendar quarter when it
 * carries data; otherwise the data-bearing quarter nearest to (on or before)
 * today, so a view never opens on an empty runway quarter while real data sits
 * elsewhere; otherwise the first offered quarter. `dataQuarters` are the quarters
 * that actually hold data (orderedQuarters over the horizon), chronological.
 *
 * DEMAND ALONE IS NOT ENOUGH, which is what `staffedQuarters` is for. A quarter
 * can hold real project demand and zero roster rows — capacity is per-quarter
 * now (`AppState.resourceQuarters`), so the two sets genuinely differ — and the
 * Cockpit renders straight onto its gap heatmap: every skill × month cell reads
 * 0 supply against real demand, an all-red hero on first paint for a quarter
 * nobody has staffed yet. Nothing is wrong with the data and the page looks like
 * a catastrophe.
 *
 * So the preference is applied to the INTERSECTION first: of the quarters that
 * carry demand, the ones that also carry a roster. The existing rule then runs
 * unchanged inside that narrower set. When nothing is staffed anywhere — a fresh
 * engagement whose projects are estimated before anyone is assigned — it falls
 * back to demand alone rather than refusing to pick, because an all-red heatmap
 * is the honest answer when there is genuinely no roster to show.
 *
 * `staffedQuarters` need not be sorted or unique; only membership is read.
 */
export function defaultQuarter(
  available: string[],
  dataQuarters: string[],
  staffedQuarters: string[] = [],
  now: Date = new Date(),
): string {
  const staffed = new Set(staffedQuarters);
  const withRoster = dataQuarters.filter((q) => staffed.has(q));
  return nearestDataQuarter(available, withRoster.length > 0 ? withRoster : dataQuarters, now);
}

/** `defaultQuarter`'s rule, over whichever candidate set it decided to use. */
function nearestDataQuarter(available: string[], dataQuarters: string[], now: Date): string {
  const current = currentQuarterKey(now);
  if (dataQuarters.includes(current)) return current;
  if (dataQuarters.length > 0) {
    const curStart = quarterMonths(current)[0];
    // Months are 'YYYY-MM' (lexically sortable); dataQuarters is chronological.
    const onOrBefore = dataQuarters.filter((q) => quarterMonths(q)[0] <= curStart);
    return onOrBefore.length > 0 ? onOrBefore[onOrBefore.length - 1] : dataQuarters[0];
  }
  return available.includes(current) ? current : (available[0] ?? current);
}

/** Calendar-quarter key for a month, e.g. '2026-07' => 'Q3.26', '2026-11' => 'Q4.26'. */
export function quarterKeyOf(month: MonthKey): string {
  const [year, mm] = month.split('-').map(Number);
  const q = Math.floor((mm - 1) / 3) + 1;
  return `Q${q}.${String(year).slice(2)}`;
}

/** Exactly three months — a TUPLE, so `quarterMonths(q)[0]` is provably defined. */
export type QuarterMonths = [MonthKey, MonthKey, MonthKey];

/**
 * The 3 calendar months of a quarter key, in order.
 *   'Q3.26' => ['2026-07','2026-08','2026-09'], 'Q4.26' => ['2026-10','2026-11','2026-12'].
 * Parses `Q([1-4])\.(\d{2})` (year = 2000 + yy, startMonth = (q-1)*3+1).
 *
 * The tuple return is what lets `estimateSplit`'s `quarterMonths(q)[0]` stand
 * undefended: it was correct only by luck of the operator, and would be an
 * `undefined` comparison under noUncheckedIndexedAccess. Now the type carries
 * the guarantee the implementation already provided.
 */
export function quarterMonths(quarterKey: string): QuarterMonths {
  const match = /^Q([1-4])\.(\d{2})$/.exec(quarterKey);
  if (!match) throw new Error(`invalid quarter key: ${quarterKey}`);
  const q = Number(match[1]);
  const year = 2000 + Number(match[2]);
  const start = (q - 1) * 3 + 1;
  const month = (offset: number): MonthKey => `${year}-${String(start + offset).padStart(2, '0')}`;
  return [month(0), month(1), month(2)];
}

/** Absolute month index for 'YYYY-MM' math (year*12 + month-1); inverse below. */
function monthIndex(mk: MonthKey): number {
  const [year, mm] = mk.split('-').map(Number);
  return year * 12 + (mm - 1);
}
function monthFromIndex(i: number): MonthKey {
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

/**
 * Shift a month by a whole number of months, either direction, across year
 * boundaries: shiftMonth('2026-09', 4) => '2027-01', shiftMonth('2026-01', -1)
 * => '2025-12'. A delta of 0 is the identity.
 *
 * The plain-arithmetic sibling of {@link monthShiftToQuarter}, which can only
 * express an offset that lands on a quarter boundary. Slipping a project from
 * September to January is +4, and no quarter alignment says that.
 */
export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  return monthFromIndex(monthIndex(month) + delta);
}

/**
 * Whole months from `from` to `to`, signed: monthsBetween('2026-09', '2027-01')
 * is 4, and the reverse is -4. The inverse of {@link shiftMonth}, so
 * `shiftMonth(a, monthsBetween(a, b)) === b`.
 */
export function monthsBetween(from: MonthKey, to: MonthKey): number {
  return monthIndex(to) - monthIndex(from);
}

/**
 * A function that shifts any month by the offset which aligns `sourceMonths`'
 * FIRST calendar quarter onto `targetQuarterKey`, preserving each month's
 * intra-quarter position and the overall span. Used to duplicate a project's
 * horizon (and its estimate cells) into another quarter. Empty source => the
 * shift anchors on the target itself (identity offset).
 */
export function monthShiftToQuarter(
  sourceMonths: MonthKey[],
  targetQuarterKey: string,
): (mk: MonthKey) => MonthKey {
  const sorted = [...sourceMonths].sort();
  const anchorQuarter = sorted.length > 0 ? quarterKeyOf(sorted[0]) : targetQuarterKey;
  const shift =
    monthIndex(quarterMonths(targetQuarterKey)[0]) - monthIndex(quarterMonths(anchorQuarter)[0]);
  return (mk) => monthFromIndex(monthIndex(mk) + shift);
}

/** Next calendar month, e.g. '2026-09' => '2026-10', '2026-12' => '2027-01'. */
export function nextMonth(month: MonthKey): MonthKey {
  const [year, mm] = month.split('-').map(Number);
  // new Date month arg is 0-based, so `mm` (1-based this month) IS next month.
  const d = new Date(Date.UTC(year, mm, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Previous calendar month, e.g. '2026-07' => '2026-06', '2026-01' => '2025-12'. */
export function prevMonth(month: MonthKey): MonthKey {
  const [year, mm] = month.split('-').map(Number);
  // `mm - 1` is this month 0-based; one less (`mm - 2`) is the previous month.
  const d = new Date(Date.UTC(year, mm - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Fiscal year for a quarter key. The app has no separate fiscal calendar, so
 * FY == the calendar year of the quarter: 'Q3.26' => 2026, 'Q1.27' => 2027.
 */
export function fiscalYearOf(quarterKey: string): number {
  const match = /^Q([1-4])\.(\d{2})$/.exec(quarterKey);
  if (!match) throw new Error(`invalid quarter key: ${quarterKey}`);
  return 2000 + Number(match[2]);
}

/** Short label for a fiscal year, e.g. 2026 => 'FY26'. */
export function fiscalYearLabel(fy: number): string {
  return `FY${String(fy).slice(2)}`;
}

/** Distinct fiscal years spanned by the quarter keys, ascending. */
export function orderedFiscalYears(quarterKeys: string[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const q of quarterKeys) {
    const fy = fiscalYearOf(q);
    if (!seen.has(fy)) {
      seen.add(fy);
      out.push(fy);
    }
  }
  return out.sort((a, b) => a - b);
}

/** Distinct calendar-quarter keys spanned by the months, in chronological order. */
export function orderedQuarters(months: MonthKey[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of [...months].sort()) {
    const q = quarterKeyOf(m);
    if (!seen.has(q)) {
      seen.add(q);
      out.push(q);
    }
  }
  return out;
}

/**
 * A calendar month's Mon–Fri count is a mathematical constant, and the raw
 * computation allocates up to 31 Dates. It is called once per estimate cell
 * (hundreds of times per cost pass), so memoize it for the process lifetime.
 */
const calendarBusinessDays = new Map<MonthKey, number>();

/** Real Mon–Fri count for the calendar month, ignoring overrides. Memoized. */
function countBusinessDays(month: MonthKey): number {
  const cached = calendarBusinessDays.get(month);
  if (cached !== undefined) return cached;

  const [year, mm] = month.split('-').map(Number);
  // Day 0 of the next (1-based) month index = the last day of THIS month.
  const daysInMonth = new Date(Date.UTC(year, mm, 0)).getUTCDate();
  let count = 0;
  for (let day = 1; day <= daysInMonth; day++) {
    const dow = new Date(Date.UTC(year, mm - 1, day)).getUTCDay();
    if (dow !== 0 && dow !== 6) count++;
  }
  calendarBusinessDays.set(month, count);
  return count;
}

/**
 * monthKey -> overridden business days, for O(1) lookup in hot loops. FIRST
 * entry wins on a duplicated monthKey, matching the `overrides.find()` the
 * single-shot {@link businessDaysInMonth} does.
 */
export function indexBusinessDayOverrides(
  overrides: ReadonlyArray<BusinessDayOverride>,
): Map<MonthKey, number> {
  const idx = new Map<MonthKey, number>();
  for (const o of overrides) {
    if (!idx.has(o.monthKey)) idx.set(o.monthKey, o.businessDays);
  }
  return idx;
}

/**
 * Real Mon–Fri count for the calendar month against a PRE-BUILT override index
 * (see {@link indexBusinessDayOverrides}) — the form to use when resolving many
 * months against the same overrides.
 */
export function businessDaysInMonthIndexed(
  month: MonthKey,
  overrideIndex: ReadonlyMap<MonthKey, number>,
): number {
  const override = overrideIndex.get(month);
  return override !== undefined ? override : countBusinessDays(month);
}

/**
 * Real Mon–Fri count for the calendar month. If an override exists for that
 * monthKey it wins. All Date math is done in UTC to avoid local-timezone drift.
 */
export function businessDaysInMonth(
  month: MonthKey,
  overrides: ReadonlyArray<BusinessDayOverride>,
): number {
  const override = overrides.find((o) => o.monthKey === month);
  if (override) return override.businessDays;
  return countBusinessDays(month);
}
