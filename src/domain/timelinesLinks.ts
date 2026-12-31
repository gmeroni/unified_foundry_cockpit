// Timelines: which dependency links may exist. ONE rule set for the client's
// picker and drag-to-link (src/features/timelines/engine/deps.ts canDepend) and
// for the server's applier (db/timelinesOps.ts depCreate), so the client never
// offers a link the server then refuses.
//
//   * linkRefusal answers, in this order: a row on itself ('self'), a row that
//     is missing or deleted ('gone'), a row and its own ancestor or descendant
//     ('family': a group's dates come from its items, so the link would chase
//     itself), a pair that is already linked that way ('duplicate'), and a link
//     that closes a loop ('loop'). null means the link may be made. Each side
//     words the code its own way; the codes are the contract.
//   * closesLoop is GROUP-AWARE, which is stricter than a plain edge cycle. It
//     walks forward from the successor: from a row you reach its successors,
//     its ancestors' successors (a group finishes only when its children do)
//     and its children (a row cannot start before its group). Reaching the
//     predecessor means it would wait on itself. So a link that makes a group
//     wait for its own child's successor is a loop too.
//
// PORTABLE UNDER BARE NODE: db/ imports this file, so relative `.ts` imports
// only, no `@/` alias at runtime, no enums (eslint.config.js lists it).

import type { TlDependency, TlRow } from './timelines.ts';

/** The row fields the rule reads. A map may hold deleted rows; they are skipped. */
export type LinkRow = Pick<TlRow, 'id' | 'parentId' | 'deletedAt'>;
type Pair = Pick<TlDependency, 'predId' | 'succId'>;

export type LinkRefusal = 'self' | 'gone' | 'family' | 'duplicate' | 'loop';

const live = (r: LinkRow | undefined): boolean => r !== undefined && r.deletedAt === null;

/** Is `a` an ancestor of `b`? Walks parent ids; a parent loop ends the walk. */
export function isAncestorOf(rows: ReadonlyMap<string, LinkRow>, a: string, b: string): boolean {
  let cur = rows.get(b)?.parentId ?? null;
  const seen = new Set<string>();
  while (cur !== null && !seen.has(cur)) {
    if (cur === a) return true;
    seen.add(cur);
    cur = rows.get(cur)?.parentId ?? null;
  }
  return false;
}

/** Would a link pred -> succ close a loop, counting the paths through groups? */
export function closesLoop(
  rows: ReadonlyMap<string, LinkRow>,
  deps: Iterable<Pair>,
  predId: string,
  succId: string,
): boolean {
  const succs = new Map<string, string[]>();
  for (const d of deps) {
    const list = succs.get(d.predId);
    if (list) list.push(d.succId);
    else succs.set(d.predId, [d.succId]);
  }
  const children = new Map<string, string[]>();
  for (const r of rows.values()) {
    if (r.deletedAt !== null || r.parentId === null) continue;
    const list = children.get(r.parentId);
    if (list) list.push(r.id);
    else children.set(r.parentId, [r.id]);
  }
  const seen = new Set<string>([succId]);
  const queue = [succId];
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i] as string;
    const next: string[] = [...(succs.get(n) ?? []), ...(children.get(n) ?? [])];
    let up = rows.get(n)?.parentId ?? null;
    const guard = new Set<string>();
    while (up !== null && !guard.has(up)) {
      guard.add(up);
      next.push(...(succs.get(up) ?? []));
      up = rows.get(up)?.parentId ?? null;
    }
    for (const m of next) {
      if (m === predId) return true;
      if (!seen.has(m)) {
        seen.add(m);
        queue.push(m);
      }
    }
  }
  return false;
}

/** Why the link pred -> succ may not be made, or null when it may. */
export function linkRefusal(
  rows: ReadonlyMap<string, LinkRow>,
  deps: readonly Pair[],
  predId: string,
  succId: string,
): LinkRefusal | null {
  if (predId === succId) return 'self';
  if (!live(rows.get(predId)) || !live(rows.get(succId))) return 'gone';
  if (isAncestorOf(rows, predId, succId) || isAncestorOf(rows, succId, predId)) return 'family';
  if (deps.some((d) => d.predId === predId && d.succId === succId)) return 'duplicate';
  if (closesLoop(rows, deps, predId, succId)) return 'loop';
  return null;
}
