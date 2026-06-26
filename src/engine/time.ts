import type {
  AppState,
  BusinessDayOverride,
  FiscalConfig,
  MonthKey,
  QuarterKey,
  WeekKey,
} from '../domain/types';

const MS_PER_DAY = 86_400_000;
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
];

interface YM {
  year: number;
  month: number; // 1..12
}

function parseMonth(monthKey: MonthKey): YM {
  const [y, m] = monthKey.split('-').map(Number);
  return { year: y, month: m };
}

function fmtMonth({ year, month }: YM): MonthKey {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function addMonths(ym: YM, delta: number): YM {
  const idx = ym.year * 12 + (ym.month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

function yy(year: number): string {
  return String(((year % 100) + 100) % 100).padStart(2, '0');
}

// --- ISO week primitives (UTC throughout) -------------------------------------

/** ISO-8601 week number and ISO week-numbering year for a UTC date. */
function isoWeekParts(date: Date): { isoYear: number; isoWeek: number } {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const dayNum = d.getUTCDay() || 7; // Mon=1..Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum); // shift to the Thursday of this week
  const isoYear = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const isoWeek = Math.ceil(
    ((d.getTime() - yearStart.getTime()) / MS_PER_DAY + 1) / 7,
  );
  return { isoYear, isoWeek };
}

function weekKeyOfDate(date: Date): WeekKey {
  const { isoYear, isoWeek } = isoWeekParts(date);
  return `${isoYear}-W${String(isoWeek).padStart(2, '0')}`;
}

function parseWeekKey(weekKey: WeekKey): { isoYear: number; isoWeek: number } {
  const [y, w] = weekKey.split('-W');
  return { isoYear: Number(y), isoWeek: Number(w) };
}

/** Monday (UTC) of the given ISO week. */
function isoWeekMonday(isoYear: number, isoWeek: number): Date {
  const jan4 = new Date(Date.UTC(isoYear, 0, 4)); // always in ISO week 1
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(Date.UTC(isoYear, 0, 4 - (jan4Day - 1)));
  const monday = new Date(week1Monday);
  monday.setUTCDate(monday.getUTCDate() + (isoWeek - 1) * 7);
  return monday;
}

/** Calendar month ('YYYY-MM') that owns a week, defined by its Thursday. */
export function monthOfWeek(weekKey: WeekKey): MonthKey {
  const { isoYear, isoWeek } = parseWeekKey(weekKey);
  const thursday = isoWeekMonday(isoYear, isoWeek);
  thursday.setUTCDate(thursday.getUTCDate() + 3);
  return `${thursday.getUTCFullYear()}-${String(thursday.getUTCMonth() + 1).padStart(2, '0')}`;
}

// --- business days ------------------------------------------------------------

/** Mon–Fri count in the month; a matching override wins outright. */
export function businessDaysInMonth(
  monthKey: MonthKey,
  overrides: BusinessDayOverride[],
): number {
  const ov = overrides.find((o) => o.monthKey === monthKey);
  if (ov) return ov.businessDays;
  const { year, month } = parseMonth(monthKey);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let count = 0;
  for (let d = 1; d <= lastDay; d++) {
    const wd = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    if (wd >= 1 && wd <= 5) count++;
  }
  return count;
}

/**
 * ISO weeks that touch the month, each with the count of its Mon–Fri days that
 * fall *within* this month. A week straddling a boundary appears in both months
 * with complementary counts. Order follows the calendar.
 */
export function isoWeeksOverlappingMonth(
  monthKey: MonthKey,
): { weekKey: WeekKey; businessDaysInMonth: number }[] {
  const { year, month } = parseMonth(monthKey);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const tally = new Map<WeekKey, number>();
  const order: WeekKey[] = [];
  for (let d = 1; d <= lastDay; d++) {
    const date = new Date(Date.UTC(year, month - 1, d));
    const wk = weekKeyOfDate(date);
    if (!tally.has(wk)) {
      tally.set(wk, 0);
      order.push(wk);
    }
    const wd = date.getUTCDay();
    if (wd >= 1 && wd <= 5) tally.set(wk, tally.get(wk)! + 1);
  }
  return order.map((wk) => ({ weekKey: wk, businessDaysInMonth: tally.get(wk)! }));
}

// --- fiscal quarters ----------------------------------------------------------

/** Anchor month ('YYYY-MM', the quarter's first month) owning `monthKey`. */
export function quarterKeyOf(monthKey: MonthKey, cfg: FiscalConfig): QuarterKey {
  const ym = parseMonth(monthKey);
  const offset = ((((ym.month - cfg.fyStartMonth) % 12) + 12) % 12);
  return fmtMonth(addMonths(ym, -(offset % 3)));
}

/** The three months of the quarter, in order. */
export function monthsInQuarter(
  quarterKey: QuarterKey,
  _cfg: FiscalConfig,
): MonthKey[] {
  const anchor = parseMonth(quarterKey);
  return [0, 1, 2].map((i) => fmtMonth(addMonths(anchor, i)));
}

/**
 * The ISO weeks of a quarter in order, each tagged with the quarter month it
 * first appears under. A week appears once; a boundary week groups under the
 * earliest quarter month it overlaps. Used to build the weekly supply grid's
 * columns + month bands, so every tag is always one of the quarter's 3 months.
 */
export function weeksInQuarter(
  quarterKey: QuarterKey,
  cfg: FiscalConfig,
): { weekKey: WeekKey; monthKey: MonthKey }[] {
  const seen = new Set<WeekKey>();
  const out: { weekKey: WeekKey; monthKey: MonthKey }[] = [];
  for (const m of monthsInQuarter(quarterKey, cfg)) {
    for (const { weekKey } of isoWeeksOverlappingMonth(m)) {
      if (seen.has(weekKey)) continue;
      seen.add(weekKey);
      out.push({ weekKey, monthKey: m });
    }
  }
  return out;
}

/** e.g. 'FY26'. Honors fyLabelScheme; FY starting in Jan ends the same year. */
export function fiscalYearLabel(monthKey: MonthKey, cfg: FiscalConfig): string {
  const { year, month } = parseMonth(monthKey);
  const startYear = month >= cfg.fyStartMonth ? year : year - 1;
  const endYear = cfg.fyStartMonth === 1 ? startYear : startYear + 1;
  const labelYear = cfg.fyLabelScheme === 'endYear' ? endYear : startYear;
  return `FY${yy(labelYear)}`;
}

/** e.g. 'FY26 Q1 (Sep–Nov 25)'. */
export function quarterLabel(quarterKey: QuarterKey, cfg: FiscalConfig): string {
  const anchor = parseMonth(quarterKey);
  const offset = ((((anchor.month - cfg.fyStartMonth) % 12) + 12) % 12);
  const qNum = Math.floor(offset / 3) + 1;
  const months = monthsInQuarter(quarterKey, cfg).map(parseMonth);
  const first = months[0];
  const last = months[2];
  const range =
    first.year === last.year
      ? `${MONTH_ABBR[first.month - 1]}–${MONTH_ABBR[last.month - 1]} ${yy(last.year)}`
      : `${MONTH_ABBR[first.month - 1]} ${yy(first.year)}–${MONTH_ABBR[last.month - 1]} ${yy(last.year)}`;
  return `${fiscalYearLabel(quarterKey, cfg)} Q${qNum} (${range})`;
}

/** Every quarter touched by any data, chronological. */
export function orderedQuarterKeys(state: AppState): QuarterKey[] {
  const cfg = state.fiscalConfig;
  const set = new Set<QuarterKey>();
  for (const dl of state.demandLines) set.add(quarterKeyOf(dl.monthKey, cfg));
  for (const c of state.quarterCommitments) set.add(c.quarterKey);
  for (const a of state.allocations)
    set.add(quarterKeyOf(monthOfWeek(a.weekKey), cfg));
  for (const p of state.projects) {
    let m = parseMonth(p.startMonth);
    const end = parseMonth(p.endMonth);
    let guard = 0;
    while (
      (m.year < end.year || (m.year === end.year && m.month <= end.month)) &&
      guard < 600
    ) {
      set.add(quarterKeyOf(fmtMonth(m), cfg));
      m = addMonths(m, 1);
      guard++;
    }
  }
  return [...set].sort();
}
