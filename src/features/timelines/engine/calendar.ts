// Working-day calendar for Timelines: day numbers, the per-board working week
// and the arithmetic every other file in this folder builds on. Ported from the
// planning tool this module replaces (UF_Projects isWE / workdays / addWork /
// snapFwd / snapBack / wdCount), generalised from "weekend = Sat+Sun" to a
// bitmask so a board can work Sunday to Thursday.
//
//   * A DAY NUMBER is whole days since 1970-01-01 UTC. All arithmetic is UTC,
//     never local time, so a date means the same thing on every machine.
//   * THE MASK is bit 0 = Monday ... bit 6 = Sunday; 31 is Monday to Friday.
//     A mask with no working day at all would make addWork and the snaps loop
//     forever, so it is read as Monday to Friday instead.
//   * workdays(a, b) counts the working days in (a, b]: the day you start on
//     does not count, the day you arrive on does. It is signed and 0 when
//     a = b. workdayCount(a, b) is the inclusive [a, b] count a duration column
//     shows; it is 0 when b < a.
//   * addWork(n, k) steps one calendar day at a time in the sign of k and uses
//     up one of k only on a working day, so a non-working start with k > 0
//     first moves forward without spending anything. k = 0 returns n as it is,
//     even when n is not a working day: callers snap when they mean to.
//   * The counts are closed-form (whole weeks plus a prefix of the week), not
//     loops, so a three-year board costs the same as a three-day one.

import { MON_TO_FRI } from '@/domain/timelines';
import type { IsoDate, WorkingDaysMask } from '@/domain/timelines';

/** Whole days since 1970-01-01 UTC. */
export type DayNum = number;

const MS_PER_DAY = 86_400_000;

/** 'YYYY-MM-DD' to a day number. Callers pass dates the schema already vouches for. */
export function toDay(iso: IsoDate): DayNum {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / MS_PER_DAY);
}

/** A day number back to 'YYYY-MM-DD'. */
export function fromDay(n: DayNum): IsoDate {
  return new Date(n * MS_PER_DAY).toISOString().slice(0, 10);
}

function normalise(mask: WorkingDaysMask): number {
  const m = mask & 127;
  return m === 0 ? MON_TO_FRI : m;
}

/** 0 = Monday ... 6 = Sunday. 1970-01-01 was a Thursday. */
function weekdayOf(n: DayNum): number {
  return (((n + 3) % 7) + 7) % 7;
}

/** True when `n` falls on a day the working-week mask marks as working. */
export function isWorkingDay(n: DayNum, mask: WorkingDaysMask = MON_TO_FRI): boolean {
  return ((normalise(mask) >> weekdayOf(n)) & 1) === 1;
}

/** Working days among all days up to and including `n`, counted from a fixed origin. */
function workingUpTo(n: DayNum, m: number): number {
  const idx = n + 3 + 1; // days from a Monday origin, inclusive of n
  const weeks = Math.floor(idx / 7);
  const rest = idx - weeks * 7;
  let perWeek = 0;
  let prefix = 0;
  for (let i = 0; i < 7; i += 1) {
    if ((m >> i) & 1) {
      perWeek += 1;
      if (i < rest) prefix += 1;
    }
  }
  return weeks * perWeek + prefix;
}

/** Signed count of working days in (a, b]. */
export function workdays(a: DayNum, b: DayNum, mask: WorkingDaysMask = MON_TO_FRI): number {
  const m = normalise(mask);
  return workingUpTo(b, m) - workingUpTo(a, m);
}

/** Inclusive count of working days in [a, b]; 0 when b is before a. */
export function workdayCount(a: DayNum, b: DayNum, mask: WorkingDaysMask = MON_TO_FRI): number {
  if (b < a) return 0;
  return workdays(a - 1, b, mask);
}

/** `k` working days after `n` (before it when k is negative). */
export function addWork(n: DayNum, k: number, mask: WorkingDaysMask = MON_TO_FRI): DayNum {
  const m = normalise(mask);
  const step = k < 0 ? -1 : 1;
  let left = k;
  let day = n;
  while (left !== 0) {
    day += step;
    if (isWorkingDay(day, m)) left -= step;
  }
  return day;
}

/** `n` itself when it is a working day, else the next one. */
export function snapForward(n: DayNum, mask: WorkingDaysMask = MON_TO_FRI): DayNum {
  const m = normalise(mask);
  let day = n;
  while (!isWorkingDay(day, m)) day += 1;
  return day;
}

/** `n` itself when it is a working day, else the previous one. */
export function snapBack(n: DayNum, mask: WorkingDaysMask = MON_TO_FRI): DayNum {
  const m = normalise(mask);
  let day = n;
  while (!isWorkingDay(day, m)) day -= 1;
  return day;
}

/**
 * Today's calendar date in `timeZone` (the workspace setting, Rome by default),
 * not the machine's: a server in UTC and a laptop in Rome must agree on "late".
 */
export function todayIso(timeZone = 'Europe/Rome', now: Date = new Date()): IsoDate {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}
