// The one-line state of a whole board, for the home list. Ported from the
// planning tool this replaces (projSum, L889). It reads LEAVES only: a group's
// roll-up is a view of its leaves, not a second opinion.
//
//   * STATUS is decided in this order: 'late' when ANY leaf is late, else done
//     when every leaf is, else not-started when every leaf is, else on-hold
//     when every leaf is on hold or done, else in-progress; null for a board
//     with no leaf. A late leaf outranks everything, as in the source.
//   * pct is the plain average of leaf pct (0 for an empty board).
//   * dueIn14Count is leaves not done whose end falls in [today, today + 14]
//     CALENDAR days, both ends included.
//   * effortTenths is the sum of leaf effort in tenths of a man-day, the same
//     rule as effortOf's plannedTenths (effort.ts): leaves only, EVERY status
//     counted (done and on hold included), a container's stored effort never
//     counted, and a 0 is an estimate. null when no leaf has an estimate.
//     missingEffortCount is the leaves with no effort at all.

import type { IsoDate, TlRow, TlStatus } from '@/domain/timelines';
import { MON_TO_FRI } from '@/domain/timelines';
import { fromDay, toDay } from './calendar';
import { deriveAll } from './derive';
import { buildTree } from './tree';

export interface BoardSummary {
  start: IsoDate | null;
  end: IsoDate | null;
  pct: number;
  status: TlStatus | 'late' | null;
  leafCount: number;
  doneCount: number;
  overdueCount: number;
  dueIn14Count: number;
  effortTenths: number | null;
  missingEffortCount: number;
}

export function summarizeBoard(
  rows: readonly TlRow[],
  today: IsoDate,
  mask: number = MON_TO_FRI,
): BoardSummary {
  const tree = buildTree(rows);
  const derived = deriveAll(tree, today, mask);
  const leaves = tree.order.filter((r) => tree.isLeaf(r.id)).map((r) => derived.get(r.id)!);

  const horizon = fromDay(toDay(today) + 14);
  let start: IsoDate | null = null;
  let end: IsoDate | null = null;
  let sum = 0;
  let done = 0;
  let late = 0;
  let notStarted = 0;
  let heldOrDone = 0;
  let due = 0;
  let effort = 0;
  let estimated = 0;
  for (const d of leaves) {
    if (d.start !== null && (start === null || d.start < start)) start = d.start;
    if (d.end !== null && (end === null || d.end > end)) end = d.end;
    sum += d.pct;
    if (d.status === 'done') done += 1;
    if (d.late) late += 1;
    if (d.status === 'not-started') notStarted += 1;
    if (d.status === 'on-hold' || d.status === 'done') heldOrDone += 1;
    if (d.status !== 'done' && d.end !== null && d.end >= today && d.end <= horizon) due += 1;
    if (d.effortTenths !== null) {
      effort += d.effortTenths;
      estimated += 1;
    }
  }

  const n = leaves.length;
  let status: BoardSummary['status'] = null;
  if (n > 0) {
    status =
      late > 0
        ? 'late'
        : done === n
          ? 'done'
          : notStarted === n
            ? 'not-started'
            : heldOrDone === n
              ? 'on-hold'
              : 'in-progress';
  }
  return {
    start,
    end,
    pct: n > 0 ? sum / n : 0,
    status,
    leafCount: n,
    doneCount: done,
    overdueCount: late,
    dueIn14Count: due,
    effortTenths: estimated > 0 ? effort : null,
    missingEffortCount: n - estimated,
  };
}
