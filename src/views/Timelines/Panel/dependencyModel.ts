// Pure helpers of the item drawer's dependency editor: the links of one row as
// predecessor and successor lists, the "#num name" label, the link's text, and
// which rows may still be added. No React.

import type { TlDependency, TlRow } from '@/domain/timelines';
import { canDepend } from '@/engine/timelines';
import type { TlTree } from '@/engine/timelines';

export const LAG_MAX = 365;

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

/** '#3 FS', '#3 FS +2', '#3 FS −2' (design §11.4). */
export function depText(
  other: Pick<TlRow, 'num'>,
  dep: Pick<TlDependency, 'type' | 'lagDays'>,
): string {
  const base = `#${other.num} ${dep.type}`;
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
