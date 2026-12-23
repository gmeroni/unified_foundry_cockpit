/**
 * Bar editing arithmetic: what dates a pointer drag or a keyboard nudge
 * produces, and how a bar's width shares its hit zones (design.md §4.7–4.8).
 * Pure, so the snapping is tested without a pointer.
 *
 * SNAPPING FOLLOWS THE EDGE BEING MOVED. A start edge lands on the next working
 * day (snapForward), an end edge on the previous one (snapBack): dragging an end
 * across a weekend keeps Friday until the pointer reaches Monday, so the bar
 * never shows a weekend end it could not save. A move snaps the start in the
 * direction of travel.
 *
 * A MOVE KEEPS THE WORKING-DAY DURATION. A five-working-day task moved by one
 * day over a weekend is still five working days. Imported rows that start or
 * end on a non-working day keep their calendar length instead, because their
 * working-day count is not what the person drew.
 *
 * NULLS SURVIVE A MOVE. A row with only a start moves its start; a resize gives
 * it the missing date (the one-date row is a one-day bar, geometry.ts), which
 * is what a person dragging its edge means.
 */

import type { IsoDate } from '@/domain/timelines';
import { addWork, fromDay, isWorkingDay, toDay, workdayCount } from '@/features/timelines/engine';
import type { DayNum } from '@/features/timelines/engine';
import { snapDay } from './axis';

export type DragMode = 'move' | 'start' | 'end';

export interface Dates {
  start: IsoDate | null;
  end: IsoDate | null;
}

/** Whole days a pointer offset represents; never -0. */
export function dayDelta(dx: number, ppd: number): number {
  const n = Math.round(dx / ppd);
  return n === 0 ? 0 : n;
}

/** Both dates moved so the start (or the only date) lands on `to`. */
function moveTo(
  origin: Dates,
  s: DayNum | null,
  e: DayNum | null,
  to: DayNum,
  mask: number,
): Dates {
  if (s !== null && e !== null) {
    const keepWork = isWorkingDay(s, mask) && isWorkingDay(e, mask) && e >= s;
    const end = keepWork ? addWork(to, workdayCount(s, e, mask) - 1, mask) : to + (e - s);
    return { start: fromDay(to), end: fromDay(end) };
  }
  return s !== null
    ? { start: fromDay(to), end: origin.end }
    : { start: origin.start, end: fromDay(to) };
}

const dayOf = (iso: IsoDate | null): DayNum | null => (iso === null ? null : toDay(iso));

/** The dates a drag of `delta` calendar days produces, snapped to working days. */
export function dragDates(mode: DragMode, origin: Dates, delta: number, mask: number): Dates {
  const s = dayOf(origin.start);
  const e = dayOf(origin.end);
  if ((s === null && e === null) || delta === 0) return origin;
  const S = (s ?? e) as DayNum;
  const E = (e ?? s) as DayNum;

  if (mode === 'move') {
    const ref = s ?? (e as DayNum);
    return moveTo(origin, s, e, snapDay(ref + delta, mask, delta > 0 ? 1 : -1), mask);
  }
  if (mode === 'end') {
    const end = Math.max(S, snapDay(E + delta, mask, -1));
    return { start: origin.start ?? fromDay(S), end: fromDay(end) };
  }
  const start = Math.min(E, snapDay(S + delta, mask, 1));
  return { start: fromDay(start), end: origin.end ?? fromDay(E) };
}

/**
 * A keyboard nudge: ←/→ move one working day, Shift+←/→ move the end one
 * working day. Null when the nudge is refused (an end before the start) or the
 * row has no date.
 */
export function nudgeDates(
  mode: 'move' | 'end',
  origin: Dates,
  k: 1 | -1,
  mask: number,
): Dates | null {
  const s = dayOf(origin.start);
  const e = dayOf(origin.end);
  if (s === null && e === null) return null;
  if (mode === 'move') {
    const ref = s ?? (e as DayNum);
    return moveTo(origin, s, e, addWork(ref, k, mask), mask);
  }
  const S = (s ?? e) as DayNum;
  const E = (e ?? s) as DayNum;
  const end = addWork(E, k, mask);
  if (end < S) return null;
  return { start: origin.start ?? fromDay(S), end: fromDay(end) };
}

export function sameDates(a: Dates, b: Dates): boolean {
  return a.start === b.start && a.end === b.end;
}

/**
 * How a bar `w` px wide divides into hit zones. Each end gets 12px outside the
 * edge plus `inner` px inside; under 36px the inner part shrinks so a 12px move
 * zone remains in the middle; under 12px there is no resize and no link handle
 * (keyboard and the drawer still resize).
 */
export function hitZones(w: number): { inner: number; resize: boolean; link: boolean } {
  if (w < 12) return { inner: 0, resize: false, link: false };
  return { inner: Math.max(0, Math.min(12, (w - 12) / 2)), resize: true, link: true };
}

/** The 4px a pointer must travel before a press becomes a drag. */
export const DRAG_THRESHOLD = 4;
/** Auto-scroll starts this close to the visible pane's left or right edge. */
export const EDGE_ZONE = 24;

/** The most an edge auto-scroll moves in one frame, however far out the pointer is. */
export const EDGE_MAX_STEP = 24;

/**
 * Pixels to auto-scroll this frame for a pointer at `x` in a view [left, right]:
 * up to 12px at the edge, up to EDGE_MAX_STEP past it. A view with no room for
 * two edge zones (a sliver of Gantt beside a wide table, or an unlaid DOM)
 * never auto-scrolls: every point in it would be an edge.
 */
export function edgeScroll(x: number, left: number, right: number): number {
  if (right - left < EDGE_ZONE * 3) return 0;
  const step = (depth: number): number =>
    Math.min(EDGE_MAX_STEP, Math.ceil((depth / EDGE_ZONE) * 12));
  if (x < left + EDGE_ZONE) return -step(left + EDGE_ZONE - x);
  if (x > right - EDGE_ZONE) return step(x - (right - EDGE_ZONE));
  return 0;
}
