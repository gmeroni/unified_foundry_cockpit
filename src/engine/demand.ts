// T4 -> T3 demand roll-up.
// Sum Estimate cells by their row's skillProfileId x month, EXCLUDING estimate
// rows whose project is `descoped` or `archived`. Contracted + pipeline projects
// both count (pipeline is a prospective staffing need); an archived one does
// not, because a project nobody expects to happen is not a staffing need, and
// leaving it in would keep it red on the Cockpit's gap heatmap for ever. Iterates skills x the passed months
// (defaults to the capacity quarter; zero cells included).

import type { AppState, Estimate, EstimateRow, ID, MonthKey } from '@/domain/types';
import type { SkillMonthCell } from './capacity';
import { quarterKeyOf } from './time';

export function demandBySkillMonth(
  state: AppState,
  months: MonthKey[] = state.period.months,
  projectIds?: ReadonlyArray<ID>,
): SkillMonthCell[] {
  const monthSet = new Set(months);
  const idFilter = projectIds ? new Set(projectIds) : null;
  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const rowById = new Map(state.estimateRows.map((r) => [r.id, r]));

  const acc = new Map<string, number>();
  for (const est of state.estimates) {
    if (!monthSet.has(est.monthKey)) continue;
    const row = rowById.get(est.rowId);
    if (!row) continue;
    const project = projectById.get(row.projectId);
    if (!project || project.descoped || project.archived) continue;
    if (idFilter && !idFilter.has(project.id)) continue;
    const key = `${row.skillProfileId}|${est.monthKey}`;
    acc.set(key, (acc.get(key) ?? 0) + est.fte);
  }

  const cells: SkillMonthCell[] = [];
  for (const skill of state.skillProfiles) {
    for (const monthKey of months) {
      const fte = acc.get(`${skill.id}|${monthKey}`) ?? 0;
      cells.push({ skillProfileId: skill.id, monthKey, fte });
    }
  }
  return cells;
}

/**
 * projectId -> set of calendar-quarter keys where the project has a priced
 * (fte > 0) estimate cell. Drives the "pipeline" test (an estimated quarter with
 * no Work Order) shared by the Demand filter and the Pipeline panel.
 */
export function estimatedQuartersByProject(
  estimates: ReadonlyArray<Estimate>,
  estimateRows: ReadonlyArray<EstimateRow>,
): Map<ID, Set<string>> {
  const rowProject = new Map(estimateRows.map((r) => [r.id, r.projectId]));
  const map = new Map<ID, Set<string>>();
  for (const e of estimates) {
    if (e.fte <= 0) continue;
    const projectId = rowProject.get(e.rowId);
    if (!projectId) continue;
    const q = quarterKeyOf(e.monthKey);
    let set = map.get(projectId);
    if (!set) {
      set = new Set();
      map.set(projectId, set);
    }
    set.add(q);
  }
  return map;
}
