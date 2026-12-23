/**
 * Calendar arithmetic for the DateInput popover: pure, on ISO dates, in UTC so a
 * daylight-saving change never shifts a day.
 */

import type { IsoDate } from '@/domain/timelines';

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function isoOf(y: number, m0: number, d: number): IsoDate {
  const t = new Date(Date.UTC(y, m0, d));
  return `${String(t.getUTCFullYear()).padStart(4, '0')}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
}

export function partsOf(iso: IsoDate): { y: number; m0: number; d: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m0: m - 1, d };
}

export function addDays(iso: IsoDate, n: number): IsoDate {
  const { y, m0, d } = partsOf(iso);
  return isoOf(y, m0, d + n);
}

/** Same day of month n months on, clamped to the target month's length. */
export function addMonths(iso: IsoDate, n: number): IsoDate {
  const { y, m0, d } = partsOf(iso);
  const target = new Date(Date.UTC(y, m0 + n, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return isoOf(target.getUTCFullYear(), target.getUTCMonth(), Math.min(d, last));
}

/** 0 = Monday. */
export function weekdayOf(iso: IsoDate): number {
  const { y, m0, d } = partsOf(iso);
  return (new Date(Date.UTC(y, m0, d)).getUTCDay() + 6) % 7;
}

/** The 42 days (6 weeks from a Monday) that show a month. */
export function monthCells(y: number, m0: number): IsoDate[] {
  const first = isoOf(y, m0, 1);
  const start = addDays(first, -weekdayOf(first));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

const MONTHS = [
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

export function monthTitle(y: number, m0: number): string {
  return `${MONTHS[m0]} ${y}`;
}

/**
 * Where the calendar opens (RQ-0014). The stored value, when there is one and it
 * is not below `min`; otherwise `openAt`, then `min`, then today. So an empty End
 * opens on its Start month, and so does an End that old data left before Start.
 */
export function initialFocus(
  value: IsoDate | null,
  min: IsoDate | null,
  openAt: IsoDate | null,
  today: IsoDate,
): IsoDate {
  if (value !== null && (min === null || value >= min)) return value;
  return openAt ?? min ?? today;
}
