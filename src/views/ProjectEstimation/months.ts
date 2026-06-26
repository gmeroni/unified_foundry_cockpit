import type { MonthKey } from '../../domain/types';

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

function parse(monthKey: MonthKey): YM {
  const [y, m] = monthKey.split('-').map(Number);
  return { year: y, month: m };
}

function fmt({ year, month }: YM): MonthKey {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function add({ year, month }: YM, delta: number): YM {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

function le(a: YM, b: YM): boolean {
  return a.year < b.year || (a.year === b.year && a.month <= b.month);
}

/**
 * Inclusive 'YYYY-MM' sequence from `start` to `end`.
 * Returns `[]` when `start` is after `end`. Guarded against runaway ranges.
 */
export function monthRange(start: MonthKey, end: MonthKey): MonthKey[] {
  const a = parse(start);
  const b = parse(end);
  const out: MonthKey[] = [];
  let cur = a;
  let guard = 0;
  while (le(cur, b) && guard < 600) {
    out.push(fmt(cur));
    cur = add(cur, 1);
    guard++;
  }
  return out;
}

/** Short month-column label, e.g. '2026-03' -> 'Mar 26'. */
export function monthColumnLabel(monthKey: MonthKey): string {
  const { year, month } = parse(monthKey);
  const yy = String(((year % 100) + 100) % 100).padStart(2, '0');
  return `${MONTH_ABBR[month - 1]} ${yy}`;
}
