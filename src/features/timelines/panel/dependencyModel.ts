// Pure helpers of the item drawer's dependency editor: the links of one row as
// two lists ("Waits for" = the row is the successor, "Blocks" = it is the
// predecessor), the "#num name" label, the link's text in plain type names, the
// one-line help for a link's strictness, and which rows may still be added. No
// React. The data keeps pred/succ and FS/SS/FF/SF; only the words are plain.

import type { TlDependency, TlDepStrictness, TlDepType, TlRow } from '@/domain/timelines';
import { canDepend } from '@/features/timelines/engine';
import type { TlTree } from '@/features/timelines/engine';

export const LAG_MAX = 365;

export const DEP_TYPE_NAME: Record<TlDepType, string> = {
  FS: 'Finish to start',
  SS: 'Start to start',
  FF: 'Finish to finish',
  SF: 'Start to finish',
};

export const rowLabel = (r: Pick<TlRow, 'num' | 'name'>): string => `#${r.num} ${r.name}`;

export interface LinkLine {
  dep: TlDependency;
  /** The row on the other end. */
  other: TlRow;
}

export interface RowLinks {
  preds: LinkLine[];
  succs: LinkLine[];
}

/** The row's links, each list by the other row's number. Links to a missing row are dropped. */
export function linksOf(
  rowId: string,
  deps: Iterable<TlDependency>,
  rows: ReadonlyMap<string, TlRow>,
): RowLinks {
  const preds: LinkLine[] = [];
  const succs: LinkLine[] = [];
  for (const dep of deps) {
    if (dep.succId === rowId) {
      const other = rows.get(dep.predId);
      if (other) preds.push({ dep, other });
    } else if (dep.predId === rowId) {
      const other = rows.get(dep.succId);
      if (other) succs.push({ dep, other });
    }
  }
  const byNum = (a: LinkLine, b: LinkLine): number => a.other.num - b.other.num;
  return { preds: preds.sort(byNum), succs: succs.sort(byNum) };
}

export function clampLag(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(-LAG_MAX, Math.min(LAG_MAX, Math.trunc(n)));
}

/** '#3 Finish to start', '#3 Finish to start +2', '... −2' (design §11.4). */
export function depText(
  other: Pick<TlRow, 'num'>,
  dep: Pick<TlDependency, 'type' | 'lagDays'>,
): string {
  const base = `#${other.num} ${DEP_TYPE_NAME[dep.type]}`;
  if (dep.lagDays === 0) return base;
  return dep.lagDays > 0 ? `${base} +${dep.lagDays}` : `${base} −${Math.abs(dep.lagDays)}`;
}

/**
 * Rows that can still become a predecessor (`role` 'pred') or a successor
 * ('succ') of `rowId`: not itself, not already linked that way, and allowed by
 * the engine (no ancestor or descendant link, no cycle).
 */
export function candidates(
  tree: TlTree,
  deps: readonly TlDependency[],
  rowId: string,
  role: 'pred' | 'succ',
): TlRow[] {
  const taken = new Set(
    deps
      .filter((d) => (role === 'pred' ? d.succId === rowId : d.predId === rowId))
      .map((d) => (role === 'pred' ? d.predId : d.succId)),
  );
  const out: TlRow[] = [];
  for (const r of tree.order) {
    if (r.id === rowId || taken.has(r.id)) continue;
    const ok =
      role === 'pred' ? canDepend(tree, deps, r.id, rowId) : canDepend(tree, deps, rowId, r.id);
    if (ok.ok) out.push(r);
  }
  return out.sort((a, b) => a.num - b.num);
}

export const STRICTNESS_LABEL: Record<TlDepStrictness, string> = {
  flexible: 'Flexible',
  strict: 'Strict',
};

/** The help line under a link: what the chosen strictness does, from this row's side. */
export function strictnessHelp(
  side: 'waits' | 'blocks',
  value: TlDepStrictness,
  other: Pick<TlRow, 'num'>,
): string {
  const who = side === 'waits' ? 'this' : `#${other.num}`;
  const mover = side === 'waits' ? `#${other.num}` : 'this';
  return value === 'flexible'
    ? `Moves ${who} only when the link breaks.`
    : `Keeps the gap: moves ${who} whenever ${mover} moves.`;
}

export const RECORD_ONLY_NOTE = 'Record only: nothing moves automatically (Board settings)';
