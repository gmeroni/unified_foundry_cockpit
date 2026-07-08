// T4 -> T3 demand roll-up.
// Sum Estimate cells by their row's skillProfileId x month, EXCLUDING estimate
// rows whose project is `descoped`. Contracted + pipeline projects both count
// (pipeline is a prospective staffing need). Iterates skills x the passed months
// (defaults to the capacity quarter; zero cells included).

import type { AppState, MonthKey } from '../domain/types';
import type { SkillMonthCell } from './capacity';

export function demandBySkillMonth(
  state: AppState,
  months: MonthKey[] = state.period.months,
): SkillMonthCell[] {
  const monthSet = new Set(months);
  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const rowById = new Map(state.estimateRows.map((r) => [r.id, r]));

  const acc = new Map<string, number>();
  for (const est of state.estimates) {
    if (!monthSet.has(est.monthKey)) continue;
    const row = rowById.get(est.rowId);
    if (!row) continue;
    const project = projectById.get(row.projectId);
    if (!project || project.descoped) continue;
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
