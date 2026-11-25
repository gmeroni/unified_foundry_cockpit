// A Work Order's term, read for display. DISPLAY-ONLY — never feeds the cost
// engine: a closed WO's projects are still its projects, and its value still
// counts (src/derive/contractOfficial.ts).
//
// PURE, AND TOLD WHAT DAY IT IS. `isClosed` takes `today` as an argument rather
// than reading the clock, so a page calls `todayIso()` once per render and every
// row on it agrees, and a test can pin the boundary. Every date here is an ISO
// 'YYYY-MM-DD' string and is compared as one — chronological for the
// four-digit-year dates src/domain/sowFields.ts admits — and parsed by its
// parts, never by `new Date(text)`, which reads a date-only string as UTC
// midnight and would show 1 Jan as 31 Dec west of Greenwich.

import { isIsoDate } from '@/domain/sowFields';
import type { Sow } from '@/domain/types';

/** The slice of a Sow the term helpers read. */
export type SowTerm = Pick<Sow, 'startDate' | 'endDate'>;

/**
 * True once the WO's end date is in the PAST. The end date itself is the last
 * day of the term, so a WO ending today is still open and closes tomorrow. No
 * end date, an empty one or an unreadable one = OPEN: "not stated" never closes
 * anything. `today` must be 'YYYY-MM-DD' (see `todayIso`); an invalid `today`
 * closes nothing either, rather than guessing.
 */
export function isClosed(sow: SowTerm, today: string): boolean {
  const end = sow.endDate;
  if (!isIsoDate(end) || !isIsoDate(today)) return false;
  return end < today;
}

/** The LOCAL calendar date for `now`, as 'YYYY-MM-DD' — not the UTC one. */
export function todayIso(now: Date = new Date()): string {
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const MONTHS = [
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

/** 'YYYY-MM-DD' -> 'Mar 2027', or null for anything not a calendar date. */
export function formatMonthYear(iso: string | null | undefined): string | null {
  if (!isIsoDate(iso)) return null;
  const month = MONTHS[Number(iso.slice(5, 7)) - 1];
  return `${month} ${iso.slice(0, 4)}`;
}

/**
 * The term as a short display string, month precision, en-GB month names:
 *
 *   both dates   'Jan 2026 – Mar 2027'   (en dash, spaced)
 *   start only   'from Jan 2026'
 *   end only     'until Mar 2027'
 *   neither      null — the caller decides how to say "no term"
 *
 * An unreadable date counts as absent. Same month both ends reads 'Jan 2026 –
 * Jan 2026' deliberately: collapsing it would hide that a term was stated.
 */
export function formatTerm(sow: SowTerm): string | null {
  const start = formatMonthYear(sow.startDate);
  const end = formatMonthYear(sow.endDate);
  if (start && end) return `${start} – ${end}`;
  if (start) return `from ${start}`;
  if (end) return `until ${end}`;
  return null;
}
