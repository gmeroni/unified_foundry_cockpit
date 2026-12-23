// Plan-side effort and burn: how much of a board's estimated work is done on
// paper. Ported from the planning tool this replaces (effPct / effortOf,
// L904-917). One story point is one man-day; here the unit is the tenth of a
// man-day, so nothing adds floats.
//
//   * effPct: done is 100. An in-progress leaf reporting 0% that has both dates
//     and has started is ESTIMATED from the elapsed time,
//     min(90, round((today - start) / (end - start) * 100)), in CALENDAR days
//     (end = start counts as ratio 1). The 90 cap is deliberate: a leaf past its
//     end date is late and still misses part of the work. Anything else is the
//     reported pct clamped to 0..100. `est` says which path was taken.
//   * effortOf runs over leaves. planned is the sum of their effort; earned is
//     sum(effort * effPct / 100) rounded to a whole tenth ONCE, at the end, so
//     rounding error does not accumulate per leaf. `missing` counts leaves with
//     no effort at all (a 0 is an estimate, so it is not missing).

import type { IsoDate } from '@/domain/timelines';
import { toDay } from './calendar';
import type { TlDerived } from './derive';
import type { TlTree } from './tree';

export const EST_CAP = 90;

export function effPct(d: TlDerived, today: IsoDate): { v: number; est: boolean } {
  if (d.status === 'done') return { v: 100, est: false };
  const v = Math.max(0, Math.min(100, d.pct));
  if (d.status === 'in-progress' && !(v > 0) && d.start !== null && d.end !== null) {
    const t = toDay(today);
    const s = toDay(d.start);
    const e = toDay(d.end);
    if (t >= s) {
      const ratio = e - s > 0 ? (t - s) / (e - s) : 1;
      return { v: Math.min(EST_CAP, Math.max(0, Math.round(ratio * 100))), est: true };
    }
  }
  return { v, est: false };
}

export function effortOf(
  tree: TlTree,
  derived: Map<string, TlDerived>,
  today: IsoDate,
): { plannedTenths: number; earnedTenths: number; missing: number; leafCount: number } {
  let planned = 0;
  let earned = 0;
  let missing = 0;
  let leafCount = 0;
  for (const row of tree.order) {
    if (!tree.isLeaf(row.id)) continue;
    const d = derived.get(row.id);
    if (!d) continue;
    leafCount += 1;
    if (d.effortTenths === null) {
      missing += 1;
      continue;
    }
    planned += d.effortTenths;
    earned += (d.effortTenths * effPct(d, today).v) / 100;
  }
  return { plannedTenths: planned, earnedTenths: Math.round(earned), missing, leafCount };
}
