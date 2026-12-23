// The row hierarchy of one board as a read-only index. A board is a flat list
// of TlRow; every other file in this folder asks the tree rather than walking
// parentId itself.
//
//   * LIVE ROWS ONLY. A row with a deletedAt is not in the tree, and neither is
//     anything under it (a delete soft-deletes the subtree, but a stray child of
//     a deleted parent is treated as an orphan and promoted to a root, so it
//     never silently disappears from a count).
//   * SIBLINGS sort by position, then by the stable row number, then by id, so
//     the order is total and the same on every machine.
//   * A LEAF is a row with no live children. leavesOf(leaf) is [leaf]; that is
//     what lets a caller treat "the leaves under this row" uniformly.
//   * Everything is computed once, up front, and the lookups are memoised: the
//     tree is built per render and asked thousands of times.

import type { TlRow } from '@/domain/timelines';

export interface TlTree {
  /** Live rows only (deletedAt === null). */
  byId: Map<string, TlRow>;
  /** Children by parent id (null = roots), each list sorted by position. */
  children: Map<string | null, TlRow[]>;
  /** Depth-first display order. */
  order: TlRow[];
  isLeaf(id: string): boolean;
  /** Leaf descendants; a leaf returns itself; an unknown id returns []. */
  leavesOf(id: string): TlRow[];
  /** Nearest first. */
  ancestorsOf(id: string): TlRow[];
  descendantsOf(id: string): TlRow[];
}

function bySiblingOrder(a: TlRow, b: TlRow): number {
  return a.position - b.position || a.num - b.num || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function buildTree(rows: readonly TlRow[]): TlTree {
  const byId = new Map<string, TlRow>();
  for (const r of rows) if (r.deletedAt === null) byId.set(r.id, r);

  const children = new Map<string | null, TlRow[]>();
  const parentOf = new Map<string, string | null>();
  for (const r of byId.values()) {
    const parent = r.parentId !== null && byId.has(r.parentId) ? r.parentId : null;
    parentOf.set(r.id, parent);
    const list = children.get(parent);
    if (list) list.push(r);
    else children.set(parent, [r]);
  }
  for (const list of children.values()) list.sort(bySiblingOrder);

  const order: TlRow[] = [];
  const visit = (parent: string | null): void => {
    for (const r of children.get(parent) ?? []) {
      order.push(r);
      visit(r.id);
    }
  };
  visit(null);

  const leafCache = new Map<string, TlRow[]>();
  const descCache = new Map<string, TlRow[]>();

  const descendantsOf = (id: string): TlRow[] => {
    const hit = descCache.get(id);
    if (hit) return hit;
    const out: TlRow[] = [];
    for (const c of children.get(id) ?? []) {
      out.push(c);
      out.push(...descendantsOf(c.id));
    }
    descCache.set(id, out);
    return out;
  };

  const leavesOf = (id: string): TlRow[] => {
    const row = byId.get(id);
    if (!row) return [];
    const hit = leafCache.get(id);
    if (hit) return hit;
    const kids = children.get(id);
    const out: TlRow[] = [];
    if (!kids || kids.length === 0) out.push(row);
    else for (const c of kids) out.push(...leavesOf(c.id));
    leafCache.set(id, out);
    return out;
  };

  return {
    byId,
    children,
    order,
    isLeaf: (id) => byId.has(id) && (children.get(id)?.length ?? 0) === 0,
    leavesOf,
    ancestorsOf: (id) => {
      const out: TlRow[] = [];
      let p = parentOf.get(id) ?? null;
      while (p !== null) {
        const row = byId.get(p);
        if (!row) break;
        out.push(row);
        p = parentOf.get(p) ?? null;
      }
      return out;
    },
    descendantsOf,
  };
}
