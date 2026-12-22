// Which rows to collapse so the board shows levels 1, 2 or 3 (design.md §3.3), and
// the Ctrl+G collapse-all, as pure functions over the tree.
//
// OWN COPY, NOT THE TABLE'S. The table pane has the same helpers; the toolbar
// needs them whether or not that pane's file layout changes, and they are eight
// lines. Level N shows rows down to depth N: every container at level N or deeper
// is collapsed, so level 3 collapses nothing.
//
// TYPED ON A STRUCTURAL `LevelTree`, not `TlTree`: these functions read only each
// row's id and depth and whether it is a leaf. A board's `TlTree` satisfies it
// unchanged, and Portfolio (design.md §3.2) passes its own virtual tree, boards at
// depth 1, groups at 2 and items at 3 (`portfolioLevelTree` in
// Portfolio/portfolioModel.ts), so both surfaces share one set of level semantics.

/** The part of a tree the level helpers read: rows in display order, with depth, and leafness. */
export interface LevelTree {
  readonly order: readonly { readonly id: string; readonly level: number }[];
  isLeaf(id: string): boolean;
}

export type ShownLevel = 1 | 2 | 3;

export function collapsedForLevel(tree: LevelTree, level: ShownLevel): string[] {
  const ids: string[] = [];
  for (const row of tree.order) {
    if (row.level >= level && !tree.isLeaf(row.id)) ids.push(row.id);
  }
  return ids;
}

/** The level currently shown when it is uniform, else null (no pressed button). */
export function shownLevel(tree: LevelTree, collapsed: readonly string[]): ShownLevel | null {
  const set = new Set(collapsed);
  for (const level of [3, 2, 1] as const) {
    const want = collapsedForLevel(tree, level);
    if (want.length === set.size && want.every((id) => set.has(id))) return level;
  }
  return null;
}

/** Collapse every group, or expand them all when all are collapsed already. */
export function toggleAllGroups(tree: LevelTree, collapsed: readonly string[]): string[] {
  const groups = tree.order.filter((r) => r.level === 1 && !tree.isLeaf(r.id)).map((r) => r.id);
  const set = new Set(collapsed);
  const allCollapsed = groups.length > 0 && groups.every((g) => set.has(g));
  return allCollapsed
    ? collapsed.filter((id) => !groups.includes(id))
    : [...new Set([...collapsed, ...groups])];
}
