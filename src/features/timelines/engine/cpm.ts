// Critical path: which dated leaves have no slack between the plan's dates and
// the board's finish. A Gantt highlights these.
//
//   * NODES are the dated LEAVES (both dates set). A link that touches a
//     container is expanded: a container predecessor constrains from each of its
//     leaves, a container successor is constrained at each of its leaves.
//     Undated rows are not nodes.
//   * TIME is the working-day index (the n-th working day of the board's mask),
//     so weekends take no room and a row's length is workdayCount.
//   * FORWARD PASS: a node's earliest start is its own planned start, pushed
//     later by any link that demands it (FS: pred finish + 1 + lag; SS: pred
//     start + lag; FF: finish no earlier than pred finish + lag; SF: finish no
//     earlier than pred start + lag). So the plan's own dates count as
//     commitments, and a gap a person left between two linked rows is slack,
//     not criticality.
//   * BACKWARD PASS from the latest earliest-finish on the board, with the
//     mirror-image constraints. Total float = latest start - earliest start;
//     critical means float 0.
//   * A node with no link at all is never reported: a lone bar is not a path,
//     even when it happens to finish last.
//   * LOOPS: nodes on a cycle (or downstream of one) are left out; the UI
//     refuses to make a loop, an import may carry one.

import type { TlDependency } from '@/domain/timelines';
import { MON_TO_FRI } from '@/domain/timelines';
import { snapBack, snapForward, toDay, workdays } from './calendar';
import type { TlTree } from './tree';

interface Edge {
  pred: string;
  succ: string;
  type: TlDependency['type'];
  lag: number;
}

export function criticalPath(
  tree: TlTree,
  deps: readonly TlDependency[],
  mask: number = MON_TO_FRI,
): Set<string> {
  const idx = (day: number): number => workdays(0, day, mask);
  const es = new Map<string, number>();
  const dur = new Map<string, number>();
  for (const row of tree.order) {
    if (!tree.isLeaf(row.id) || row.start === null || row.end === null) continue;
    const s = idx(snapForward(toDay(row.start), mask));
    const f = idx(snapBack(toDay(row.end), mask));
    es.set(row.id, s);
    dur.set(row.id, Math.max(0, f - s + 1));
  }

  const edges: Edge[] = [];
  const seen = new Set<string>();
  for (const d of deps) {
    for (const p of tree.leavesOf(d.predId)) {
      if (!es.has(p.id)) continue;
      for (const s of tree.leavesOf(d.succId)) {
        if (!es.has(s.id) || s.id === p.id) continue;
        const key = `${p.id}|${s.id}|${d.type}|${d.lagDays}`;
        if (seen.has(key)) continue;
        seen.add(key);
        edges.push({ pred: p.id, succ: s.id, type: d.type, lag: d.lagDays });
      }
    }
  }
  if (edges.length === 0) return new Set();

  const inEdges = new Map<string, Edge[]>();
  const outEdges = new Map<string, Edge[]>();
  const indeg = new Map<string, number>();
  for (const id of es.keys()) indeg.set(id, 0);
  for (const e of edges) {
    (inEdges.get(e.succ) ?? inEdges.set(e.succ, []).get(e.succ)!).push(e);
    (outEdges.get(e.pred) ?? outEdges.set(e.pred, []).get(e.pred)!).push(e);
    indeg.set(e.succ, (indeg.get(e.succ) ?? 0) + 1);
  }

  const order: string[] = [];
  const queue = [...indeg.entries()].filter(([, n]) => n === 0).map(([id]) => id);
  while (queue.length > 0) {
    const id = queue.shift() as string;
    order.push(id);
    for (const e of outEdges.get(id) ?? []) {
      const n = (indeg.get(e.succ) ?? 0) - 1;
      indeg.set(e.succ, n);
      if (n === 0) queue.push(e.succ);
    }
  }
  const placed = new Set(order);

  const early = new Map<string, number>();
  for (const id of order) {
    const d = dur.get(id) as number;
    let s = es.get(id) as number;
    for (const e of inEdges.get(id) ?? []) {
      const ps = early.get(e.pred) as number;
      const pf = ps + (dur.get(e.pred) as number) - 1;
      const need =
        e.type === 'FS'
          ? pf + 1 + e.lag
          : e.type === 'SS'
            ? ps + e.lag
            : e.type === 'FF'
              ? pf + e.lag - d + 1
              : ps + e.lag - d + 1;
      if (need > s) s = need;
    }
    early.set(id, s);
  }

  let end = -Infinity;
  for (const id of order)
    end = Math.max(end, (early.get(id) as number) + (dur.get(id) as number) - 1);

  const lateStart = new Map<string, number>();
  const lateFinish = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const d = dur.get(id) as number;
    let f = end;
    for (const e of outEdges.get(id) ?? []) {
      if (!placed.has(e.succ)) continue;
      const ls = lateStart.get(e.succ) as number;
      const lf = lateFinish.get(e.succ) as number;
      const limit =
        e.type === 'FS'
          ? ls - 1 - e.lag
          : e.type === 'SS'
            ? ls - e.lag + d - 1
            : e.type === 'FF'
              ? lf - e.lag
              : lf - e.lag + d - 1;
      if (limit < f) f = limit;
    }
    lateFinish.set(id, f);
    lateStart.set(id, f - d + 1);
  }

  const linked = new Set<string>();
  for (const e of edges) {
    linked.add(e.pred);
    linked.add(e.succ);
  }
  const critical = new Set<string>();
  for (const id of order) {
    if (!linked.has(id)) continue;
    if ((lateStart.get(id) as number) - (early.get(id) as number) <= 0) critical.add(id);
  }
  return critical;
}
