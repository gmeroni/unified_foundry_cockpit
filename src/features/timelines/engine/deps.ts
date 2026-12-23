// Dependency rules: when a link is satisfied, which links may exist, and which
// existing ones to drop. Ported from the planning tool this replaces (depLimit,
// depBad, depRelated, reaches, canDepend, cleanDeps, L975-1003), which only
// FLAGGED a broken link; moving rows is schedule.ts.
//
//   * A LINK is pred, succ, a type (FS, SS, FF, SF: first letter is the end of
//     the predecessor it hangs on, second the end of the successor it
//     constrains) and a lag in working days that may be negative.
//   * depLimit is the earliest date the constrained end of the successor may
//     take. The anchor is the predecessor's end for F* types (start if it has
//     no end) and its start for S* types (end if it has no start). FS adds one
//     working day plus the lag; the others add just the lag.
//   * isViolated compares the successor's start (for *S; end if it has no
//     start) or its end (for *F; start if it has no end) with that limit. A
//     missing date on either side is never a violation: an unscheduled row
//     breaks nothing.
//   * canDepend refuses, with one plain sentence each: a row on itself, a row
//     that is gone, a row and its own ancestor or descendant (the group's dates
//     come from its items, so the link would chase itself), and a link that
//     closes a loop. A duplicate pair is NOT refused here; cleanDeps drops it.
//   * cleanDeps keeps links in the order given and drops each one that is a
//     duplicate, a self link, touches a missing row, joins a row to its
//     ancestor or descendant, or would close a loop with the links kept so far.

import type { TlDependency, TlDependencyMode, TlDepStrictness } from '@/domain/timelines';
import { MON_TO_FRI } from '@/domain/timelines';
import { addWork, toDay } from './calendar';
import type { DayNum } from './calendar';
import type { TlDerived } from './derive';
import type { TlTree } from './tree';

type Dates = Pick<TlDerived, 'start' | 'end'>;
type LinkShape = Pick<TlDependency, 'type' | 'lagDays'>;

/**
 * How a link behaves on a board: 'none' on a record-only board, else its own
 * strictness, or the board's default when the link follows it (null).
 */
export function effectiveStrictness(
  dep: Pick<TlDependency, 'strictness'>,
  mode: TlDependencyMode,
): TlDepStrictness | 'none' {
  if (mode === 'none') return 'none';
  return dep.strictness ?? mode;
}

const dayOrNull = (iso: string | null): DayNum | null => (iso === null ? null : toDay(iso));

/** Earliest date the successor's constrained end may take, or null if the predecessor has no date. */
export function depLimit(pred: Dates, dep: LinkShape, mask: number = MON_TO_FRI): DayNum | null {
  const anchor =
    dep.type[0] === 'F' ? dayOrNull(pred.end ?? pred.start) : dayOrNull(pred.start ?? pred.end);
  if (anchor === null) return null;
  return dep.type === 'FS'
    ? addWork(anchor, 1 + dep.lagDays, mask)
    : addWork(anchor, dep.lagDays, mask);
}

/** True when both sides are dated and the successor sits before the limit. */
export function isViolated(
  pred: Dates,
  succ: Dates,
  dep: LinkShape,
  mask: number = MON_TO_FRI,
): boolean {
  const limit = depLimit(pred, dep, mask);
  const compared =
    dep.type[1] === 'S' ? dayOrNull(succ.start ?? succ.end) : dayOrNull(succ.end ?? succ.start);
  return limit !== null && compared !== null && compared < limit;
}

type Pair = Pick<TlDependency, 'predId' | 'succId'>;

function related(tree: TlTree, a: string, b: string): boolean {
  return tree.ancestorsOf(a).some((r) => r.id === b) || tree.ancestorsOf(b).some((r) => r.id === a);
}

/** Successor lists (pred -> succs) of the given links. */
function successorsOf(deps: readonly Pair[]): Map<string, string[]> {
  const next = new Map<string, string[]>();
  for (const d of deps) {
    const list = next.get(d.predId);
    if (list) list.push(d.succId);
    else next.set(d.predId, [d.succId]);
  }
  return next;
}

/** True when `target` can be reached from `from` by following successors. */
function reaches(next: Map<string, string[]>, from: string, target: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(next.get(id) ?? []));
  }
  return false;
}

export function canDepend(
  tree: TlTree,
  deps: readonly Pair[],
  predId: string,
  succId: string,
): { ok: true } | { ok: false; reason: string } {
  if (predId === succId) return { ok: false, reason: 'A row cannot depend on itself.' };
  if (!tree.byId.has(predId) || !tree.byId.has(succId)) {
    return { ok: false, reason: 'One of these rows no longer exists.' };
  }
  if (related(tree, predId, succId)) {
    return {
      ok: false,
      reason: 'A row cannot depend on its own group or on one of its own items.',
    };
  }
  if (reaches(successorsOf(deps), succId, predId)) {
    return { ok: false, reason: 'This link would create a loop of dependencies.' };
  }
  return { ok: true };
}

export function cleanDeps(
  tree: TlTree,
  deps: readonly TlDependency[],
): { kept: TlDependency[]; dropped: TlDependency[] } {
  const kept: TlDependency[] = [];
  const dropped: TlDependency[] = [];
  const seen = new Set<string>();
  const next = new Map<string, string[]>();
  for (const d of deps) {
    const key = `${d.predId}\u0000${d.succId}`;
    const ok =
      !seen.has(key) &&
      d.predId !== d.succId &&
      tree.byId.has(d.predId) &&
      tree.byId.has(d.succId) &&
      !related(tree, d.predId, d.succId) &&
      !reaches(next, d.succId, d.predId);
    if (!ok) {
      dropped.push(d);
      continue;
    }
    seen.add(key);
    kept.push(d);
    const list = next.get(d.predId);
    if (list) list.push(d.succId);
    else next.set(d.predId, [d.succId]);
  }
  return { kept, dropped };
}
