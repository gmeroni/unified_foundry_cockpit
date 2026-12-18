// The fiscal sprint a date falls in, for the optional Sprint column. Derived,
// never stored. Ported from the planning tool this replaces (isoWeek,
// sprintOf).
//
//   * The fiscal year is the ISO week-year (so 1 January can belong to the
//     previous year's week 52 or 53).
//   * 13 periods P01..P13 of 4 ISO weeks; P13 absorbs week 53, so it has 5.
//   * Sprints inside a period: weeks 1-2 W1W2, weeks 3-4 W3W4, week 5 W5.
//   The label is "P05.W1W2". The caller picks the date (end, else start).

import type { IsoDate } from '@/domain/timelines';
import { toDay } from './calendar';

function isoWeek(n: number): { y: number; w: number } {
  const wd = (((n + 3) % 7) + 7) % 7; // 0 = Monday
  const thursday = n - wd + 3;
  const y = new Date(thursday * 86_400_000).getUTCFullYear();
  const jan4 = Math.round(Date.UTC(y, 0, 4) / 86_400_000);
  const week1 = jan4 - ((((jan4 + 3) % 7) + 7) % 7);
  return { y, w: Math.floor((n - wd - week1) / 7) + 1 };
}

export function sprintLabel(iso: IsoDate | null): string | null {
  if (!iso) return null;
  const { w } = isoWeek(toDay(iso));
  const period = Math.min(13, Math.floor((w - 1) / 4) + 1);
  const k = w - (period - 1) * 4;
  const sprint = k <= 2 ? 'W1W2' : k <= 4 ? 'W3W4' : 'W5';
  return `P${String(period).padStart(2, '0')}.${sprint}`;
}
