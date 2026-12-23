// What a row shows once the hierarchy is applied: the dates, %, effort and
// status a container takes from its leaves, and the computed "late" and "days
// left". Ported from the planning tool this replaces (derive, L856). The stored
// values of a container are ignored; only `statusOverride` is its own.
//
//   * A CONTAINER ITERATES LEAF DESCENDANTS ONLY, however deep the nesting. So a
//     nested container's override never reaches its parent: only leaf statuses
//     are read.
//   * start = min and end = max of the dated leaves. pct is the plain average
//     over ALL leaves, dated or not, so an undated leaf drags the average
//     down. effort is the sum of the POSITIVE leaf values, null when that sum
//     is 0 (a leaf's own 0 is an estimate of nothing, kept on the leaf).
//   * AUTO STATUS: every leaf the same, then that; else On hold when some leaf
//     is on hold and none is in progress; else In progress. status is the
//     override when there is one, else auto. A leaf has no auto (null).
//   * LATE is end < today and status not done; it holds for containers too.
//     daysLeft is workdays(today, end), negative once late, null for a done row
//     or one with no end.
//   * FILTERED ROLL-UPS. With `visible`, a container aggregates only the leaves
//     it accepts, so an owner or status filter shows the numbers of what is on
//     screen. A leaf always reports its own values. A container left with no
//     visible leaf reads as an empty, not-started row; it is not shown anyway.

import type { IsoDate, TlRow, TlStatus } from '@/domain/timelines';
import { MON_TO_FRI } from '@/domain/timelines';
import { toDay, workdayCount, workdays } from './calendar';
import type { TlTree } from './tree';

export interface TlDerived {
  id: string;
  leaf: boolean;
  start: IsoDate | null;
  end: IsoDate | null;
  pct: number;
  effortTenths: number | null;
  status: TlStatus;
  /** Status computed from the leaves; null on a leaf. */
  auto: TlStatus | null;
  late: boolean;
  daysLeft: number | null;
  durationDays: number | null;
}

function autoStatus(statuses: ReadonlySet<TlStatus>): TlStatus {
  if (statuses.size === 0) return 'not-started';
  if (statuses.size === 1) return [...statuses][0];
  if (statuses.has('on-hold') && !statuses.has('in-progress')) return 'on-hold';
  return 'in-progress';
}

export function deriveAll(
  tree: TlTree,
  today: IsoDate,
  mask: number = MON_TO_FRI,
  visible?: (row: TlRow) => boolean,
): Map<string, TlDerived> {
  const out = new Map<string, TlDerived>();
  const todayN = toDay(today);

  for (const row of tree.order) {
    const leaf = tree.isLeaf(row.id);
    let start: IsoDate | null;
    let end: IsoDate | null;
    let pct: number;
    let effortTenths: number | null;
    let status: TlStatus;
    let auto: TlStatus | null = null;

    if (leaf) {
      start = row.start;
      end = row.end;
      pct = row.pct;
      effortTenths = row.effortTenths;
      status = row.status;
    } else {
      const leaves = visible ? tree.leavesOf(row.id).filter(visible) : tree.leavesOf(row.id);
      start = null;
      end = null;
      let sum = 0;
      let effort = 0;
      const statuses = new Set<TlStatus>();
      for (const l of leaves) {
        if (l.start !== null && (start === null || l.start < start)) start = l.start;
        if (l.end !== null && (end === null || l.end > end)) end = l.end;
        sum += l.pct;
        statuses.add(l.status);
        if (l.effortTenths !== null && l.effortTenths > 0) effort += l.effortTenths;
      }
      pct = leaves.length > 0 ? sum / leaves.length : 0;
      effortTenths = effort > 0 ? effort : null;
      auto = autoStatus(statuses);
      status = row.statusOverride ?? auto;
    }

    const late = end !== null && end < today && status !== 'done';
    out.set(row.id, {
      id: row.id,
      leaf,
      start,
      end,
      pct,
      effortTenths,
      status,
      auto,
      late,
      daysLeft: end === null || status === 'done' ? null : workdays(todayN, toDay(end), mask),
      durationDays:
        start !== null && end !== null ? workdayCount(toDay(start), toDay(end), mask) : null,
    });
  }
  return out;
}
