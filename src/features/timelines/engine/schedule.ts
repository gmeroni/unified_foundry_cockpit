// The scheduling engine: what happens to the rest of a board when one row's
// dates change. cascade() returns the dates to write; it moves nothing itself
// and is pure, so the client applies the patches as ordinary row.update ops in
// the same batch as the edit (one undo step) and the server only validates.
//
//   * MODES. The board mode is 'none' (record only: no patches) or the default
//     strictness of its links; each link may override it (TlDependency.
//     strictness, see effectiveStrictness). flexible link: the successor moves
//     only when the edit leaves it violated, by just enough to satisfy it.
//     strict link: the successor moves by the SAME working-day delta its
//     predecessor moved, so spacing survives.
//   * PER SUCCESSOR, in topological order: (1) shift by the delta imposed by
//     its moved strict predecessors (may be negative); (2) then, if any link
//     (strict or flexible) is violated at those dates, push later by the
//     minimum that satisfies them all. Its final shift feeds its own
//     successors; a zero shift contributes nothing. With every link flexible
//     this is the former flexible mode exactly. With every link strict it is the
//     former strict mode with one deliberate difference: a successor the delta
//     leaves violating a link (a second predecessor that did not move, or a
//     link already broken before the edit) is now also pushed to satisfy it,
//     where strict mode used to leave it broken. A strict link is still a
//     constraint; keeping the gap never licenses breaking another one.
//   * THE WHOLE BAR MOVES, never a single end: its working-day length is kept
//     (flexible: the compared date lands on the limit, the other end follows;
//     strict: both ends shift by the delta). A limit that lands on a
//     non-working day is moved to the next working day, which still satisfies
//     the link.
//   * NEVER PATCHED: a row in `changed` (the person set it), a container (its
//     dates are derived from its leaves) and a row with a missing date (a
//     cascade never fills blanks). A link touching a container reads the
//     container's derived dates (min start, max end of its leaves, as they
//     stand mid-cascade) but only leaf successors move.
//   * ORDER. One pass over the rows in topological order, so every predecessor
//     has settled before its successor is looked at; a leaf is placed before
//     the containers above it, because a container's dates depend on it. Rows
//     on a loop (the UI refuses to make one, an import may carry one) are
//     visited once in best-effort order, so a cascade always terminates.
//   * STRICT LINKS WITH SEVERAL MOVED PREDECESSORS: the largest forward delta wins;
//     with only backward deltas, the smallest one. That is the choice least
//     likely to break a link the cascade did not touch.
//   * `changed` carries the NEW dates; the old ones are read from `tree`.

import type { IsoDate, TlDependency, TlDependencyMode } from '@/domain/timelines';
import { MON_TO_FRI } from '@/domain/timelines';
import { addWork, fromDay, snapForward, toDay, workdayCount, workdays } from './calendar';
import { depLimit, effectiveStrictness, isViolated } from './deps';
import type { TlTree } from './tree';

interface Span {
  start: IsoDate | null;
  end: IsoDate | null;
}

type DateState = Map<string, Span>;

function spanOf(tree: TlTree, id: string, state: DateState): Span {
  if (tree.isLeaf(id)) return state.get(id) ?? { start: null, end: null };
  let start: IsoDate | null = null;
  let end: IsoDate | null = null;
  for (const l of tree.leavesOf(id)) {
    const s = state.get(l.id);
    if (!s) continue;
    if (s.start !== null && (start === null || s.start < start)) start = s.start;
    if (s.end !== null && (end === null || s.end > end)) end = s.end;
  }
  return { start, end };
}

/** Row ids so that every predecessor (and every leaf under a container) comes first. */
function topoOrder(tree: TlTree, deps: readonly TlDependency[]): string[] {
  const before = new Map<string, string[]>();
  const add = (id: string, pred: string): void => {
    const list = before.get(id);
    if (list) list.push(pred);
    else before.set(id, [pred]);
  };
  for (const d of deps) add(d.succId, d.predId);
  for (const row of tree.order) {
    if (tree.isLeaf(row.id)) continue;
    for (const leaf of tree.leavesOf(row.id)) add(row.id, leaf.id);
  }

  const out: string[] = [];
  const mark = new Map<string, 1 | 2>();
  for (const root of tree.order) {
    if (mark.has(root.id)) continue;
    const stack: { id: string; i: number }[] = [{ id: root.id, i: 0 }];
    mark.set(root.id, 1);
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const preds = before.get(top.id) ?? [];
      if (top.i < preds.length) {
        const p = preds[top.i];
        top.i += 1;
        if (!mark.has(p)) {
          mark.set(p, 1);
          stack.push({ id: p, i: 0 });
        }
      } else {
        mark.set(top.id, 2);
        out.push(top.id);
        stack.pop();
      }
    }
  }
  return out;
}

export function cascade(input: {
  tree: TlTree;
  deps: readonly TlDependency[];
  mode: TlDependencyMode;
  mask?: number;
  changed: { id: string; start: IsoDate | null; end: IsoDate | null }[];
}): { patches: { id: string; start: IsoDate; end: IsoDate }[] } {
  const { tree, mode, changed } = input;
  const mask = input.mask ?? MON_TO_FRI;
  if (mode === 'none' || changed.length === 0) return { patches: [] };

  const deps = input.deps.filter((d) => tree.byId.has(d.predId) && tree.byId.has(d.succId));
  const incoming = new Map<string, TlDependency[]>();
  for (const d of deps) {
    const list = incoming.get(d.succId);
    if (list) list.push(d);
    else incoming.set(d.succId, [d]);
  }

  const before: DateState = new Map();
  for (const row of tree.order) {
    if (tree.isLeaf(row.id)) before.set(row.id, { start: row.start, end: row.end });
  }
  const cur: DateState = new Map(before);
  const changedIds = new Set<string>();
  for (const c of changed) {
    if (!tree.isLeaf(c.id)) continue; // a container's dates are derived, not set
    changedIds.add(c.id);
    cur.set(c.id, { start: c.start, end: c.end });
  }

  const moved = new Set<string>();
  for (const id of topoOrder(tree, deps)) {
    if (!tree.isLeaf(id) || changedIds.has(id)) continue;
    const links = incoming.get(id);
    if (!links) continue;
    const own = cur.get(id);
    if (!own || own.start === null || own.end === null) continue;

    // 1. strict links: the whole bar shifts by the delta its moved predecessors
    //    impose (the largest forward one; else the smallest backward one).
    let up: number | null = null;
    let down: number | null = null;
    for (const dep of links) {
      if (effectiveStrictness(dep, mode) !== 'strict') continue;
      const was = spanOf(tree, dep.predId, before);
      const now = spanOf(tree, dep.predId, cur);
      const a = dep.type[0] === 'S' ? (was.start ?? was.end) : (was.end ?? was.start);
      const b = dep.type[0] === 'S' ? (now.start ?? now.end) : (now.end ?? now.start);
      if (a === null || b === null) continue;
      const delta = workdays(toDay(a), toDay(b), mask);
      if (delta > 0 && (up === null || delta > up)) up = delta;
      if (delta < 0 && (down === null || delta > down)) down = delta;
    }
    const shift = up ?? down ?? 0;
    let start = own.start;
    let end = own.end;
    if (shift !== 0) {
      start = fromDay(addWork(toDay(start), shift, mask));
      end = fromDay(addWork(toDay(end), shift, mask));
    }

    // 2. any link (strict or flexible) still violated at those dates: push the
    //    bar later by just enough, keeping its length.
    for (const dep of links) {
      const pred = spanOf(tree, dep.predId, cur);
      if (!isViolated(pred, { start, end }, dep, mask)) continue;
      const limit = depLimit(pred, dep, mask);
      if (limit === null) continue;
      const target = snapForward(limit, mask);
      const len = Math.max(1, workdayCount(toDay(start), toDay(end), mask));
      if (dep.type[1] === 'S') {
        start = fromDay(target);
        end = fromDay(addWork(target, len - 1, mask));
      } else {
        end = fromDay(target);
        start = fromDay(addWork(target, -(len - 1), mask));
      }
    }
    if (start !== own.start || end !== own.end) {
      cur.set(id, { start, end });
      moved.add(id);
    }
  }

  const patches: { id: string; start: IsoDate; end: IsoDate }[] = [];
  for (const row of tree.order) {
    if (!moved.has(row.id)) continue;
    const s = cur.get(row.id);
    if (!s || s.start === null || s.end === null) continue;
    if (s.start === row.start && s.end === row.end) continue;
    patches.push({ id: row.id, start: s.start, end: s.end });
  }
  return { patches };
}
