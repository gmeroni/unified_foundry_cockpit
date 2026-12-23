/**
 * The Gantt's time axis: five scales, pixels per day under zoom, the span,
 * date <-> x, working-day snapping, the two-row header bands, the calendar
 * marks and auto-fit. Pure: no React and no DOM, so every number the pane draws
 * is tested here. The structure is copied from the Delivery page's former timelineModel.ts, removed in W2b
 * (buildAxis, weekIndex, todayPosition) and extended with zoom and scales; it is
 * copied, never imported (design.md §12, D23).
 *
 * THE SPAN IS THE WHOLE BOARD, NEVER THE VISIBLE ROWS. `spanOf` is fed every
 * dated row the store holds, so collapsing a group or filtering by owner never
 * moves a bar (DESIGN.md "The Gantt"); it is padded by 14 days each side and
 * always contains today. A board with no dates gets eight weeks either side of
 * today (design.md §7).
 *
 * DAY NUMBERS, NOT DATES. Everything runs on the engine's UTC day numbers
 * (src/features/timelines/engine/calendar.ts), so a date means the same x on every
 * machine and across a DST change; header labels read the UTC calendar.
 *
 * THE AXIS STARTS ON A MONDAY. The week ticks then fall on whole multiples of
 * seven days, and the weekend shading is one repeating gradient whose period
 * starts at x = 0 with no offset arithmetic to get wrong.
 *
 * FIT CLAMPS ARE UF'S (day 14–64, month 1.5–32, year 0.3–12 px/day). Week and
 * quarter sit between their neighbours on a log ladder, so their clamps are the
 * GEOMETRIC means of the neighbours' bounds; a linear mean would give week a
 * floor closer to month's than to day's on a scale that is itself geometric.
 */

import type { IsoDate } from '@/domain/timelines';
import { isWorkingDay, snapBack, snapForward, toDay } from '@/features/timelines/engine';
import type { DayNum } from '@/features/timelines/engine';
import type { TimeScale, ViewMode } from '@/features/timelines/state';

export const SCALES: readonly TimeScale[] = ['day', 'week', 'month', 'quarter', 'year'];

/** Pixels per day at zoom 1 (design.md §4.1). */
export const SCALE_BASE: Readonly<Record<TimeScale, number>> = {
  day: 28,
  week: 10,
  month: 4.2,
  quarter: 1.6,
  year: 1.1,
};

export const SCALE_LABEL: Readonly<Record<TimeScale, string>> = {
  day: 'Day',
  week: 'Week',
  month: 'Month',
  quarter: 'Quarter',
  year: 'Year',
};

export const ZOOM_MIN = 0.4;
export const ZOOM_MAX = 8;
export const ZOOM_FACTOR = 1.4;
export const PAD_DAYS = 14;
export const EMPTY_PAD_DAYS = 56;
export const MIN_BAR_PX = 6;
/** Where "today" and Go to date land in the visible pane (design.md §4.1). */
export const LAND_FRACTION = 0.3;

const FIT_CLAMP: Readonly<Record<TimeScale, readonly [number, number]>> = {
  day: [14, 64],
  week: [Math.sqrt(14 * 1.5), Math.sqrt(64 * 32)],
  month: [1.5, 32],
  quarter: [Math.sqrt(1.5 * 0.3), Math.sqrt(32 * 12)],
  year: [0.3, 12],
};

const MS_DAY = 86_400_000;
const MONTH_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTH_SHORT = MONTH_FULL.map((m) => m.slice(0, 3));
const WEEKDAY_LETTER = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
/** 1970-01-05, a Monday: the reference for the weekly pattern. */
const A_MONDAY: DayNum = 4;

// ---------------------------------------------------------------------------
// Zoom
// ---------------------------------------------------------------------------

/** Zoom held to 0.4–8 and to three decimals, so it can key the scroll memory. */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)) * 1000) / 1000;
}

/** One ×1.4 step in (`dir` 1) or out (-1). */
export function stepZoom(zoom: number, dir: 1 | -1): number {
  return clampZoom(dir > 0 ? zoom * ZOOM_FACTOR : zoom / ZOOM_FACTOR);
}

export function pxPerDay(scale: TimeScale, zoom: number): number {
  return SCALE_BASE[scale] * clampZoom(zoom);
}

/** The ViewPrefs.scroll key for one view, scale and zoom (types.ts). */
export function scrollKey(view: ViewMode, scale: TimeScale, zoom: number): string {
  return `${view}:${scale}:${clampZoom(zoom)}`;
}

// ---------------------------------------------------------------------------
// Span and axis
// ---------------------------------------------------------------------------

export interface DateSpan {
  min: DayNum;
  max: DayNum;
}

/** Earliest and latest date over every pair; a one-date row counts its one date. */
export function spanOf(
  pairs: Iterable<readonly [IsoDate | null, IsoDate | null]>,
): DateSpan | null {
  let min: DayNum | null = null;
  let max: DayNum | null = null;
  for (const [s, e] of pairs) {
    for (const iso of [s, e]) {
      if (iso === null) continue;
      const d = toDay(iso);
      if (min === null || d < min) min = d;
      if (max === null || d > max) max = d;
    }
  }
  return min === null || max === null ? null : { min, max };
}

export interface Axis {
  /** First day drawn, always a Monday. */
  start: DayNum;
  /** Last day drawn, inclusive. */
  end: DayNum;
  days: number;
  /** Days up to the padded data end, without the run-on that fills the pane (print fits these). */
  dataDays: number;
  ppd: number;
  /** Total pixel width of the time area. */
  width: number;
  scale: TimeScale;
  zoom: number;
  today: DayNum;
  /** The board's own dated span, unpadded; null when nothing has a date. */
  span: DateSpan | null;
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayOf(day: DayNum): number {
  return (((day + 3) % 7) + 7) % 7;
}

export function mondayOf(day: DayNum): DayNum {
  return day - weekdayOf(day);
}

export function buildAxis(input: {
  span: DateSpan | null;
  today: IsoDate;
  scale: TimeScale;
  zoom: number;
  /** The pane's visible width: the axis runs on past the data to fill it. */
  minWidth?: number;
}): Axis {
  const today = toDay(input.today);
  const { span } = input;
  const lo = span ? Math.min(span.min, today) - PAD_DAYS : today - EMPTY_PAD_DAYS;
  const zoom = clampZoom(input.zoom);
  const ppd = pxPerDay(input.scale, zoom);
  const start = mondayOf(lo);
  // FILL THE PANE. A short board at a wide zoom ended the grid two thirds of the
  // way across, leaving a blank band with no gridlines. The extra days only extend
  // the right edge; the start (and so every bar's x) is unchanged.
  const dataHi = span ? Math.max(span.max, today) + PAD_DAYS : today + EMPTY_PAD_DAYS;
  const fillHi = start + Math.ceil((input.minWidth ?? 0) / ppd) - 1;
  const hi = Math.max(dataHi, fillHi);
  const days = hi - start + 1;
  return {
    start,
    end: hi,
    days,
    dataDays: dataHi - start + 1,
    ppd,
    width: Math.ceil(days * ppd),
    scale: input.scale,
    zoom,
    today,
    span,
  };
}

/** Left edge of `day` in px. */
export function dayToX(axis: Pick<Axis, 'start' | 'ppd'>, day: number): number {
  return (day - axis.start) * axis.ppd;
}

/** The day whose column holds `x`. */
export function xToDay(axis: Pick<Axis, 'start' | 'ppd'>, x: number): DayNum {
  return axis.start + Math.floor(x / axis.ppd);
}

/** The fractional day at `x`, for keeping a point fixed across a zoom. */
export function xToDayExact(axis: Pick<Axis, 'start' | 'ppd'>, x: number): number {
  return axis.start + x / axis.ppd;
}

/** Bar x and width for inclusive calendar days; never narrower than 6px, never backwards. */
export function barSpan(
  axis: Pick<Axis, 'start' | 'ppd'>,
  start: DayNum,
  end: DayNum,
): { x: number; w: number } {
  const e = end < start ? start : end;
  return { x: dayToX(axis, start), w: Math.max(MIN_BAR_PX, (e + 1 - start) * axis.ppd) };
}

/** A non-working day moved to the next (dir 1) or previous (dir -1) working day. */
export function snapDay(day: DayNum, mask: number, dir: 1 | -1): DayNum {
  return dir > 0 ? snapForward(day, mask) : snapBack(day, mask);
}

// ---------------------------------------------------------------------------
// Periods and header bands
// ---------------------------------------------------------------------------

const dayOfUtc = (y: number, m: number, d: number): DayNum =>
  Math.round(Date.UTC(y, m, d) / MS_DAY);

function ymd(day: DayNum): { y: number; m: number; d: number } {
  const t = new Date(day * MS_DAY);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
}

interface Period {
  /** The whole period, unclipped. */
  from: DayNum;
  to: DayNum;
  y: number;
  /** Month 0–11, or quarter 0–3, or 0 for a year or day. */
  i: number;
}

function monthsOf(axis: Axis): Period[] {
  const out: Period[] = [];
  let { y, m } = ymd(axis.start);
  for (;;) {
    const from = dayOfUtc(y, m, 1);
    if (from > axis.end) break;
    out.push({ from, to: dayOfUtc(y, m + 1, 1) - 1, y, i: m });
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  return out;
}

function quartersOf(axis: Axis): Period[] {
  const out: Period[] = [];
  const first = ymd(axis.start);
  let y = first.y;
  let q = Math.floor(first.m / 3);
  for (;;) {
    const from = dayOfUtc(y, q * 3, 1);
    if (from > axis.end) break;
    out.push({ from, to: dayOfUtc(y, q * 3 + 3, 1) - 1, y, i: q });
    q += 1;
    if (q === 4) {
      q = 0;
      y += 1;
    }
  }
  return out;
}

function yearsOf(axis: Axis): Period[] {
  const out: Period[] = [];
  for (let y = ymd(axis.start).y; dayOfUtc(y, 0, 1) <= axis.end; y += 1) {
    out.push({ from: dayOfUtc(y, 0, 1), to: dayOfUtc(y + 1, 0, 1) - 1, y, i: 0 });
  }
  return out;
}

export interface ZoomTarget {
  scale: TimeScale;
  from: DayNum;
  to: DayNum;
  /** "December 2026" or "2026", for "Zoom to {name}". */
  name: string;
}

export interface HeaderCell {
  key: string;
  x: number;
  w: number;
  /** The text that fits the band; '' when nothing does. */
  label: string;
  /** The full text, for title and accessible text. */
  full: string;
  /** Weekday letter under the day number (day scale). */
  sub?: string;
  /** Present on year and month labels: clicking zooms in (design.md §4.2). */
  zoom?: ZoomTarget;
  /** A year boundary: the heavier rule. */
  strong?: boolean;
}

/** Rough px width of a 12px label plus its padding, for choosing what fits. */
export function labelWidth(text: string): number {
  return text.length * 7 + 8;
}

function fitText(candidates: readonly string[], w: number): string {
  for (const c of candidates) if (labelWidth(c) <= w) return c;
  return '';
}

function cellOf(axis: Axis, p: { from: DayNum; to: DayNum }): { x: number; w: number } {
  const from = Math.max(p.from, axis.start);
  const to = Math.min(p.to, axis.end);
  return { x: dayToX(axis, from), w: (to - from + 1) * axis.ppd };
}

function monthCell(
  axis: Axis,
  p: Period,
  candidates: (full: string, short: string, y: number) => string[],
  zoomScale: TimeScale,
): HeaderCell {
  const { x, w } = cellOf(axis, p);
  const full = `${MONTH_FULL[p.i]} ${p.y}`;
  return {
    key: `m${p.y}-${p.i}`,
    x,
    w,
    label: fitText(candidates(MONTH_FULL[p.i], MONTH_SHORT[p.i], p.y), w),
    full,
    zoom: { scale: zoomScale, from: p.from, to: p.to, name: full },
    strong: p.i === 0,
  };
}

function yearCell(axis: Axis, p: Period): HeaderCell {
  const { x, w } = cellOf(axis, p);
  const full = String(p.y);
  return {
    key: `y${p.y}`,
    x,
    w,
    label: fitText([full], w),
    full,
    zoom: { scale: 'month', from: p.from, to: p.to, name: full },
    strong: true,
  };
}

/** The two header rows for the axis's scale (design.md §4.2). */
export function headerRows(axis: Axis): { upper: HeaderCell[]; lower: HeaderCell[] } {
  const months = monthsOf(axis);
  const monthUpper = (): HeaderCell[] =>
    months.map((p) => monthCell(axis, p, (f, s, y) => [`${f} ${y}`, `${s} ${y}`, s], 'day'));
  const yearUpper = (): HeaderCell[] => yearsOf(axis).map((p) => yearCell(axis, p));

  switch (axis.scale) {
    case 'day': {
      const lower: HeaderCell[] = [];
      const dense = axis.ppd >= 16;
      for (let day = axis.start; day <= axis.end; day += 1) {
        const { y, m, d } = ymd(day);
        const wd = weekdayOf(day);
        lower.push({
          key: `d${day}`,
          x: dayToX(axis, day),
          w: axis.ppd,
          label: dense || wd === 0 ? String(d) : '',
          full: `${d} ${MONTH_FULL[m]} ${y}`,
          sub: axis.ppd >= 18 ? WEEKDAY_LETTER[wd] : undefined,
        });
      }
      return { upper: monthUpper(), lower };
    }
    case 'week': {
      const lower: HeaderCell[] = [];
      for (let mon = axis.start; mon <= axis.end; mon += 7) {
        const { d, m } = ymd(mon);
        const { x, w } = cellOf(axis, { from: mon, to: mon + 6 });
        lower.push({
          key: `w${mon}`,
          x,
          w,
          label: fitText([String(d)], w),
          full: `Week of ${d} ${MONTH_FULL[m]}`,
        });
      }
      return { upper: monthUpper(), lower };
    }
    case 'month':
      return {
        upper: yearUpper(),
        lower: months.map((p) => monthCell(axis, p, (f, s) => [f, s, s[0]], 'day')),
      };
    case 'quarter':
      return {
        upper: yearUpper(),
        lower: quartersOf(axis).map((p) => {
          const { x, w } = cellOf(axis, p);
          const q = `Q${p.i + 1}`;
          return { key: `q${p.y}-${p.i}`, x, w, label: fitText([q], w), full: `${q} ${p.y}` };
        }),
      };
    case 'year':
      return {
        upper: yearUpper(),
        lower: months.map((p) => monthCell(axis, p, (_f, s) => [s[0]], 'day')),
      };
  }
}

// ---------------------------------------------------------------------------
// Calendar marks
// ---------------------------------------------------------------------------

/** One gridline per month start inside the axis; January's is the year boundary. */
export function monthLines(axis: Axis): { x: number; strong: boolean; key: string }[] {
  return monthsOf(axis)
    .filter((p) => p.from > axis.start)
    .map((p) => ({ x: dayToX(axis, p.from), strong: p.i === 0, key: `${p.y}-${p.i}` }));
}

const px = (n: number): string => `${Math.round(n * 100) / 100}px`;

/**
 * The CSS background for non-working days (day and week scales) and, on the
 * day scale, the weekly rule: one repeating gradient with a 7-day period,
 * starting on the axis's Monday. Null on scales that draw neither.
 */
export function calendarBackground(axis: Axis, mask: number): string | null {
  if (axis.scale !== 'day' && axis.scale !== 'week') return null;
  const period = 7 * axis.ppd;
  const segs: { color: string; a: number; b: number }[] = [];
  for (let i = 0; i < 7; i += 1) {
    const color = isWorkingDay(A_MONDAY + i, mask) ? 'transparent' : 'var(--tl-weekend)';
    const last = segs[segs.length - 1];
    if (last && last.color === color) last.b = (i + 1) * axis.ppd;
    else segs.push({ color, a: i * axis.ppd, b: (i + 1) * axis.ppd });
  }
  const layers: string[] = [];
  if (axis.scale === 'day') {
    layers.push(
      `repeating-linear-gradient(to right, var(--tl-grid-week) 0 1px, transparent 1px ${px(period)})`,
    );
  }
  if (segs.some((s) => s.color !== 'transparent')) {
    layers.push(
      `repeating-linear-gradient(to right, ${segs.map((s) => `${s.color} ${px(s.a)} ${px(s.b)}`).join(', ')})`,
    );
  }
  return layers.length > 0 ? layers.join(', ') : null;
}

// ---------------------------------------------------------------------------
// Fit and scroll arithmetic
// ---------------------------------------------------------------------------

/**
 * The scale and zoom that fit `spanDays` into `width` px: the scale whose base
 * is nearest the target on a log ladder, then the zoom, inside the scale's UF
 * clamp and the 0.4–8 zoom range. Rounded down so the span never overflows.
 */
export function fitScale(spanDays: number, width: number): { scale: TimeScale; zoom: number } {
  const target = Math.max(1, width) / Math.max(1, spanDays);
  let scale: TimeScale = 'week';
  let best = Infinity;
  for (const s of SCALES) {
    const score = Math.abs(Math.log(target / SCALE_BASE[s]));
    if (score < best) {
      best = score;
      scale = s;
    }
  }
  const [lo, hi] = FIT_CLAMP[scale];
  const ppd = Math.min(hi, Math.max(lo, target));
  return { scale, zoom: floorZoom(ppd / SCALE_BASE[scale]) };
}

/** The zoom at which [from, to] fills `width` px on `scale` (header click). */
export function zoomForSpan(scale: TimeScale, from: DayNum, to: DayNum, width: number): number {
  return floorZoom(Math.max(1, width) / Math.max(1, to - from + 1) / SCALE_BASE[scale]);
}

function floorZoom(z: number): number {
  if (!Number.isFinite(z)) return 1;
  return Math.floor(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)) * 1000) / 1000;
}

export interface ScrollFrame {
  /** The pane's left edge in the scroller's content coordinates. */
  paneStart: number;
  /** The sticky table gutter covering the scroller's left edge. */
  tableWidth: number;
  /** Visible width of the time area: scroller width minus the gutter. */
  viewWidth: number;
}

/** scrollLeft that puts axis x at `frac` of the visible time area. */
export function scrollLeftFor(frame: ScrollFrame, x: number, frac: number): number {
  return Math.max(0, Math.round(frame.paneStart + x - frame.tableWidth - frac * frame.viewWidth));
}

/** The axis x shown at `frac` of the visible time area for a scrollLeft. */
export function xAtFraction(frame: ScrollFrame, scrollLeft: number, frac: number): number {
  return scrollLeft + frame.tableWidth + frac * frame.viewWidth - frame.paneStart;
}
