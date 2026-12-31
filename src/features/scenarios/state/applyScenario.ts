/**
 * Applying a scenario to the live plan. docs/design/2026-12-scenarios.md,
 * "Apply", is the design.
 *
 * PLAN, THEN COMMIT, AND THE COMMIT IS AN ORDINARY EDIT. `planApply` is pure:
 * the three-way diff, the merged plan, what stops it (a merge the database
 * would refuse, a page the person may not edit) and its euro effect, all for
 * the dialog to show before anything happens. `commitApply` is one store
 * action inside `withHistory`, so it is one undo step, and the store's write
 * scope measures it like any other edit. Autosave then sends the usual
 * `PUT /api/state`: the server's write scope, the revision 409 and the
 * stale-schema 409 decide it exactly as they decide a cell typed by hand.
 *
 * THE PAGE CHECK IS THE SERVER'S OWN RULE. `changeUnits` is the function
 * db/api.ts runs on every save; the dialog reads it so it can say, before the
 * click, which page an apply needs and which of them the person lacks.
 */

import type { AppState } from '@/domain/types';
import { pageAtLeast, type PageGrants, type PageId } from '@/domain/pages';
import { withHistory } from '@/state/history';
import { changeUnits } from '@/state/pageOwnership';
import { useStore } from '@/state/store';
import { compareScenario, type ScenarioComparison } from '../engine/compare';
import {
  mergeProblems,
  mergeScenario,
  threeWayDiff,
  type ItemChange,
  type Resolutions,
  type ScenarioDiff,
} from '../engine/diff';

export interface ApplyPlan {
  readonly diff: ScenarioDiff;
  /** The live plan with the scenario on top, under the chosen resolutions. */
  readonly merged: AppState;
  /** True when the merge changes nothing in the live plan. */
  readonly noop: boolean;
  /** Why the merged plan cannot be stored (item keys, never values). Empty when it can. */
  readonly problems: readonly string[];
  /** Every page the change touches, in the order the server names them. */
  readonly pages: readonly PageId[];
  /** The touched pages this person may not edit. Non-empty means Apply is disabled. */
  readonly refusedPages: readonly PageId[];
  /** The euro, FTE and per-project effect: the live plan against the merged one. */
  readonly effect: ScenarioComparison;
}

/** The changes grouped for the dialog: one group per project, then Team, then Settings. */
export interface ChangeGroup {
  readonly key: string;
  /** The project id, or null for the Team and Settings groups. */
  readonly projectId: string | null;
  readonly area: 'project' | 'team' | 'settings';
  readonly changes: readonly ItemChange[];
}

const TEAM_KINDS = new Set(['resource', 'allocation', 'roster']);

export function groupChanges(changes: readonly ItemChange[]): ChangeGroup[] {
  const groups = new Map<
    string,
    { projectId: string | null; area: ChangeGroup['area']; changes: ItemChange[] }
  >();
  for (const c of changes) {
    if (c.status === 'same') continue;
    const area: ChangeGroup['area'] =
      c.projectId !== null ? 'project' : TEAM_KINDS.has(c.kind) ? 'team' : 'settings';
    const key = area === 'project' ? `project:${c.projectId}` : area;
    let g = groups.get(key);
    if (g === undefined) groups.set(key, (g = { projectId: c.projectId, area, changes: [] }));
    g.changes.push(c);
  }
  const rank = { project: 0, team: 1, settings: 2 } as const;
  return [...groups.entries()]
    .map(([key, g]) => ({ key, ...g }))
    .sort((a, b) => rank[a.area] - rank[b.area]);
}

/** Everything the apply dialog shows, for this choice of resolutions. Pure. */
export function planApply(
  base: AppState,
  scenario: AppState,
  live: AppState,
  useScenario: Resolutions,
  grants: PageGrants,
  diff: ScenarioDiff = threeWayDiff(base, scenario, live),
): ApplyPlan {
  const merged = mergeScenario(base, scenario, live, useScenario, diff);
  const noop = merged === live;
  const pages = noop
    ? []
    : [...new Set(changeUnits(live, merged).flatMap((u) => u.pages.slice(0, 1)))];
  // Edit on ANY page a unit names permits it (pageOwnership's rule); a unit is
  // refused only when the person holds none of them.
  const refusedPages = noop
    ? []
    : [
        ...new Set(
          changeUnits(live, merged)
            .filter((u) => !u.pages.some((p) => pageAtLeast(grants[p], 'edit')))
            .map((u) => u.pages[0]!),
        ),
      ];
  return {
    diff,
    merged,
    noop,
    problems: noop ? [] : mergeProblems(merged),
    pages,
    refusedPages,
    effect: compareScenario(live, merged),
  };
}

/**
 * Put the merged plan into the store as ONE undo step. False when the store's
 * write scope refused it (the store is then unchanged), or when the live plan
 * moved since the dialog computed `plan` (the caller recomputes and asks again).
 */
export function commitApply(name: string, expectedLive: AppState, merged: AppState): boolean {
  const store = useStore.getState();
  if (store.data !== expectedLive) return false;
  withHistory(`Apply scenario · ${name}`, () => useStore.getState().replaceAll(merged));
  return useStore.getState().data !== expectedLive;
}
