// Finding a project in a list, and choosing what order that list is in.
//
// SEARCH IS NOT QUARTER-SCOPED, and that is the entire point of it. The Demand
// page hides every project whose priced effort lies outside the selected
// quarter, so the estimate you wrote two quarters ago is not merely far down the
// page -- it is not on the page at all, under any filter. A search that only
// looked at what was already rendered would have nothing to add. The view
// therefore runs this predicate over BOTH the in-quarter list and the
// out-of-quarter one.
//
// WHAT IT MATCHES: the name, the free-text description, and the Work Order codes
// the project is contracted to. The description is in because it is the only
// field that records why an estimate exists and who asked for it -- there is no
// `requestedBy` -- so it is where that context lives when it lives anywhere.

import type { Project } from '@/domain/types';

export type SortKey = 'newest' | 'estimate' | 'name' | 'manual';

export const SORT_OPTIONS: ReadonlyArray<{ value: SortKey; label: string; title: string }> = [
  { value: 'newest', label: 'Newest', title: 'Most recently created first' },
  { value: 'estimate', label: 'Estimate', title: 'Largest client estimate first; unpriced last' },
  { value: 'name', label: 'Name', title: 'Alphabetical' },
  {
    value: 'manual',
    label: 'Manual',
    title: 'The order the cards were dragged into, shared with everyone; new projects first',
  },
];

/**
 * The sort the page opens on: Manual once anybody has placed a project by hand,
 * Newest until then. "Has anybody reordered?" is a fact about the STORE, not
 * about this tab, so a colleague's reorder changes what everyone opens on.
 */
export function defaultSortKey(projects: ReadonlyArray<Pick<Project, 'manualRank'>>): SortKey {
  return projects.some((p) => p.manualRank !== null) ? 'manual' : 'newest';
}

type Searchable = Pick<Project, 'name' | 'description' | 'woByQuarter'>;
type Sortable = Pick<Project, 'name' | 'createdAt' | 'order' | 'clientEstimate' | 'manualRank'>;

/** Normalise once in the caller, so a list scan does not redo it per project. */
export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase();
}

/**
 * True when `project` matches `query` (already normalised). An empty query
 * matches everything, so the caller can apply this unconditionally.
 */
export function matchesQuery(project: Searchable, query: string): boolean {
  if (query === '') return true;
  if (project.name.toLowerCase().includes(query)) return true;
  if (project.description.toLowerCase().includes(query)) return true;
  for (const code of Object.values(project.woByQuarter)) {
    if (code.toLowerCase().includes(query)) return true;
  }
  return false;
}

/**
 * Newest first: creation date descending, ties broken on `order` descending.
 *
 * This is the page's historical order and stays the default, so the list a user
 * knows is unchanged until they ask for something else.
 */
function byNewest(a: Sortable, b: Sortable): number {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.order - a.order;
}

/**
 * A comparator for `sortKey`. Every one falls back to `byNewest`, so the order
 * is total and re-renders cannot reshuffle equal rows.
 *
 * DISPLAY ONLY. `project.order` drives the cost engine's baseline-threshold walk
 * -- `computeCost` sorts by it and bills every project after the cutoff at flex
 * -- so an order the USER picked for reading must never be written back to it.
 * One project crossing that threshold reprices others by five figures; e2e/
 * estimate-edit.spec.ts demonstrates it. Sorting a view array cannot reach the
 * engine, which re-derives its own order from the store snapshot, and it must
 * stay that way. The Manual sort is the one order that IS persisted, and it is
 * persisted in `manualRank` for exactly this reason (manualOrder.ts).
 */
export function comparatorFor(sortKey: SortKey): (a: Sortable, b: Sortable) => number {
  if (sortKey === 'name') {
    return (a, b) => a.name.localeCompare(b.name) || byNewest(a, b);
  }
  if (sortKey === 'estimate') {
    // Largest first, and a project with no client estimate sorts LAST rather
    // than as zero: "not priced yet" is a different statement from "worth €0",
    // and the collapsed card already renders it as an em dash for that reason.
    return (a, b) => {
      const av = a.clientEstimate;
      const bv = b.clientEstimate;
      if (av == null && bv == null) return byNewest(a, b);
      if (av == null) return 1;
      if (bv == null) return -1;
      return bv - av || byNewest(a, b);
    };
  }
  if (sortKey === 'manual') {
    // UNRANKED FIRST, newest first among them, then ranked ascending. A project
    // nobody has placed is one added since the last reorder, and the top is
    // where a new card appears under every other sort -- handleAddProject
    // scrolls to it either way, but it should not have to scroll far.
    return (a, b) => {
      const ar = a.manualRank;
      const br = b.manualRank;
      if (ar === null && br === null) return byNewest(a, b);
      if (ar === null) return -1;
      if (br === null) return 1;
      return ar - br || byNewest(a, b);
    };
  }
  return byNewest;
}
