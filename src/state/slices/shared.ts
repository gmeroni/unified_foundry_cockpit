// Shared plumbing for the store slices.
//
// Every mutator produces a fresh immutable `AppState` with `meta.updatedAt`
// bumped, so React selectors and the autosave subscription see a new reference
// on any real change -- and the SAME reference when nothing changed, which is
// what keeps a no-op edit from costing a 124 KB save.

import type { AppState, MonthKey, Period, Project } from '@/domain/types';

/** Produce a new immutable data snapshot with `changes` applied and updatedAt bumped. */
export function touch(data: AppState, changes: Partial<AppState>): AppState {
  return {
    ...data,
    ...changes,
    meta: { ...data.meta, updatedAt: new Date().toISOString() },
  };
}

export const nextOrder = (items: ReadonlyArray<{ order: number }>): number =>
  items.reduce((max, item) => Math.max(max, item.order), -1) + 1;

/**
 * Locates the entry matching `hit`, reporting HOW MANY matched. The sparse-cell
 * mutators use the count to prove a no-op: with at most one match, the rebuilt
 * array is guaranteed to hold the same content, so the mutator can hand back the
 * untouched state instead of a fresh snapshot. (Duplicate keys aren't validated
 * against, so `count > 1` always takes the rebuild path.)
 */
export function findUnique<T>(
  items: ReadonlyArray<T>,
  hit: (item: T) => boolean,
): { match: T | undefined; index: number; count: number } {
  let match: T | undefined;
  let index = -1;
  let count = 0;
  items.forEach((item, i) => {
    if (!hit(item)) return;
    count += 1;
    if (count === 1) {
      match = item;
      index = i;
    }
  });
  return { match, index, count };
}

/** True when every own key of `patch` already holds that exact value on `target`. */
export function isNoopPatch<T extends object>(target: T, patch: Partial<T>): boolean {
  for (const key of Object.keys(patch) as Array<keyof T>) {
    if (!Object.is(target[key], patch[key])) return false;
  }
  return true;
}

/**
 * Apply `patch` to the one entry `hit` matches.
 *
 * Returns the SAME array when nothing matched or the patch is a no-op, so the
 * caller can hand back the untouched state. Replaces the eight hand-written
 * find-then-map pairs the store used to carry, each with its own idea of
 * whether to guard.
 */
export function patchById<T extends object>(
  items: ReadonlyArray<T>,
  hit: (item: T) => boolean,
  // NoInfer so `T` is fixed by `items`. Without it a narrow patch type (say
  // Partial<Pick<Resource, 'name'>>) wins the inference and the result is typed
  // as an array of that narrower shape.
  patch: Partial<NoInfer<T>>,
): T[] | null {
  const { match, index } = findUnique(items, hit);
  if (!match || isNoopPatch(match, patch)) return null;
  const next = items.slice();
  next[index] = { ...match, ...patch };
  return next;
}

/**
 * Insert, replace or delete one cell of a sparse collection.
 *
 * Replaces IN PLACE. The three copies this consolidates each rebuilt the array
 * as `[...others, cell]`, which moved every edited cell to the end: the array
 * order churned, the JSON diff was never local, and the `seq` the database
 * stores changed for rows that had not been touched.
 *
 * `null` return means "nothing would change" -- caller hands back the same state.
 */
export function upsertCell<T>(
  items: ReadonlyArray<T>,
  hit: (item: T) => boolean,
  next: T | null,
  same: (existing: T) => boolean,
): T[] | null {
  const { match, index, count } = findUnique(items, hit);

  if (count <= 1) {
    if (next === null && count === 0) return null; // clearing an absent cell
    if (next !== null && match !== undefined && same(match)) return null; // unchanged value
  }

  if (next === null) return items.filter((item) => !hit(item));
  if (count > 1) return [...items.filter((item) => !hit(item)), next]; // duplicates: rebuild
  if (match === undefined) return [...items, next];

  const out = items.slice();
  out[index] = next;
  return out;
}

/**
 * The global estimate horizon = the sorted, de-duplicated union of every LIVE
 * project's own `estimateMonths`. Falls back to the capacity quarter's months
 * when there are no live projects (so `estimateMonths` is never empty --
 * validation requires it, and the roll-ups need at least the base quarter).
 *
 * ARCHIVED PROJECTS ARE SKIPPED, and that is the horizon half of "archived
 * reaches no figure". This cache drives the cross-project roll-ups AND
 * `planningQuarters`, which is the quarter picker -- so a shelved project left
 * in the union would keep offering a quarter whose every view is empty, and
 * archiving the last thing in Q1.27 would visibly not remove Q1.27. The card
 * still renders its own `project.estimateMonths`, which archiving never
 * touches, so un-archiving puts the months back exactly.
 *
 * "All projects archived" lands on the period fallback rather than on an empty
 * array, which is the same answer as "no projects at all" -- correct, because
 * both mean there is nothing planned.
 */
export function unionEstimateMonths(projects: ReadonlyArray<Project>, period: Period): MonthKey[] {
  const set = new Set<MonthKey>();
  for (const p of projects) {
    if (p.archived) continue;
    for (const m of p.estimateMonths) set.add(m);
  }
  const union = [...set].sort();
  return union.length > 0 ? union : [...period.months];
}

/**
 * Commit a new project list, ALWAYS re-deriving the cached global horizon.
 *
 * `AppState.estimateMonths` is a cache of a derivable value, and seven mutators
 * had to remember to recompute it by hand -- `replaceAll` and `resetToSeed` did
 * not, so an imported file with a stale union stayed stale. Routing every
 * project change through here makes forgetting impossible.
 *
 * IT ALSO PRUNES `planLinks` TO THE PROJECTS THAT REMAIN, for the same reason
 * and by the same route. A link whose project is gone is dangling, and the
 * database's `ON DELETE CASCADE` does not help the client: its next snapshot
 * would carry the link and `plan_link.project_id`'s foreign key would answer
 * the whole save 400 (db/migrations/0008_plans.sql). Every path that removes a
 * project -- `removeProject`, `replaceAll` (Data -> Import), `resetToSeed` --
 * already goes through here, so none of them can forget. The links array keeps
 * its identity when nothing is pruned, so an unrelated edit does not look like
 * a links change.
 */
export function withProjects(
  data: AppState,
  projects: Project[],
  changes: Partial<AppState> = {},
): AppState {
  const links = changes.planLinks ?? data.planLinks;
  const live = new Set(projects.map((p) => p.id));
  const kept = links.filter((l) => live.has(l.projectId));
  return touch(data, {
    ...changes,
    projects,
    planLinks: kept.length === links.length ? links : kept,
    estimateMonths: unionEstimateMonths(projects, data.period),
  });
}
