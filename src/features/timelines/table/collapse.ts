/**
 * Levels 1/2/3 for the toolbar: which row ids to collapse so only the first N
 * levels show. Pure; the toolbar writes the result to `prefs.collapsed`.
 *
 * Level 1 shows groups only, 2 shows groups and items, 3 shows everything. A
 * container at level N or deeper is collapsed, so level 3 collapses nothing
 * (level 3 rows are leaves).
 */

import type { TlTree } from '@/features/timelines/engine';

export function collapsedForLevel(tree: TlTree, level: 1 | 2 | 3): string[] {
  const ids: string[] = [];
  for (const row of tree.order) {
    if (row.level >= level && !tree.isLeaf(row.id)) ids.push(row.id);
  }
  return ids;
}

/** Collapse every group, or expand them all when all are collapsed already (Ctrl+G). */
export function toggleAllGroups(tree: TlTree, collapsed: readonly string[]): string[] {
  const groups = tree.order.filter((r) => r.level === 1 && !tree.isLeaf(r.id)).map((r) => r.id);
  const set = new Set(collapsed);
  const allCollapsed = groups.length > 0 && groups.every((g) => set.has(g));
  return allCollapsed
    ? collapsed.filter((id) => !groups.includes(id))
    : [...new Set([...collapsed, ...groups])];
}
