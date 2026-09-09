// DemandRollup — read-only T3 roll-up: demand (FTE) by skill x month, summed
// from every non-Descoped project's T4 estimates (see engine/demand.ts).
//
// Cells are colour-coded by how many resources (FTE) that skill-month needs,
// on a sequential accent ramp relative to the busiest cell. A footer row sums
// each month's column; the Total column sums each skill's row.

import { useMemo } from 'react';
import type { SkillProfile } from '@/domain/types';
import { monthLabel, orderedQuarters, quarterKeyOf, quarterMonths } from '@/engine';
import { formatFte } from '@/lib/format';
import {
  DataGrid,
  type DataGridColumn,
  type DataGridFooterCell,
  type DataGridGroup,
} from '@/components/DataGrid';
import { useData, useDemandBySkillMonth, useOrderedSkills } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { sequentialTintStyle } from '@/lib/tint';
import { indexFteBySkillMonth, skillMonthKey } from '@/engine/rollup';
import { averageOverMonths } from '@/engine/rollup';
import './DemandRollup.css';
import { bandGroups } from '@/components/bandGroups';

export function DemandRollup({ projectIds }: { projectIds?: ReadonlyArray<string> }) {
  const data = useData();
  const skills = useOrderedSkills();
  const { selectedQuarter } = useSelectedQuarter();
  // Follow the full estimate horizon (Q3 + any added quarters), not just Q3.
  const months = useMemo(() => [...data.estimateMonths].sort(), [data.estimateMonths]);
  // The averages below are scoped to the SELECTED quarter (not the whole
  // horizon), so "Avg" answers "what does this quarter need per month?".
  const avgMonths = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);
  // When scoped (a filter is active in the Demand view) only these projects count.
  const demand = useDemandBySkillMonth(months, projectIds);

  const demandByKey = useMemo(() => indexFteBySkillMonth(demand), [demand]);

  // Busiest single skill-month, for the colour scale.
  const maxCell = useMemo(() => demand.reduce((m, c) => (c.fte > m ? c.fte : m), 0), [demand]);

  // Memoized so the identity is stable across renders that don't touch demand/
  // months/maxCell — DataGrid's own sticky-column memos (and the cell-style
  // cache) only hit when `columns` itself doesn't churn every render.
  const monthColumns = useMemo<DataGridColumn<SkillProfile>[]>(
    () =>
      months.map((month) => ({
        key: month,
        header: monthLabel(month),
        align: 'right',
        cellStyle: (skill) =>
          sequentialTintStyle(demandByKey.get(skillMonthKey(skill.id, month)) ?? 0, maxCell),
        render: (skill) => (
          <span className="num">
            {formatFte(demandByKey.get(skillMonthKey(skill.id, month)) ?? 0)}
          </span>
        ),
      })),
    [months, demandByKey, maxCell],
  );

  const columns = useMemo<DataGridColumn<SkillProfile>[]>(
    () => [
      {
        key: 'skill',
        header: 'Skill',
        sticky: true,
        width: '200px',
        render: (skill) => skill.name,
      },
      ...monthColumns,
      {
        key: 'avg',
        // A skill's FTE across the SELECTED quarter's months AVERAGES (a monthly
        // headcount doesn't sum). Labeled with the quarter so it's unambiguous.
        header: (
          <span className="demand-rollup__avg-head">
            Avg
            <span className="demand-rollup__avg-q num">{selectedQuarter}</span>
          </span>
        ),
        align: 'right',
        className: 'dg-col--summary',
        render: (skill) => (
          <span className="num">
            {formatFte(
              averageOverMonths(avgMonths, (m) => demandByKey.get(skillMonthKey(skill.id, m)) ?? 0),
            )}
          </span>
        ),
      },
    ],
    [monthColumns, selectedQuarter, avgMonths, demandByKey],
  );

  // Footer: per month, SUM across skills (the month's team demand); the last cell
  // AVERAGES the SELECTED quarter's monthly totals (matches the per-skill Avg).
  const footer = useMemo<DataGridFooterCell[]>(() => {
    const cells: DataGridFooterCell[] = [
      { key: 'label', content: 'Total demand', colSpan: 1, sticky: true, align: 'left' },
    ];
    for (const m of months) {
      const sum = skills.reduce((s, sk) => s + (demandByKey.get(skillMonthKey(sk.id, m)) ?? 0), 0);
      cells.push({ key: `t-${m}`, content: formatFte(sum), align: 'right' });
    }
    cells.push({
      key: 'grand',
      content: formatFte(
        averageOverMonths(avgMonths, (m) =>
          skills.reduce((s, sk) => s + (demandByKey.get(skillMonthKey(sk.id, m)) ?? 0), 0),
        ),
      ),
      align: 'right',
      className: 'dg-col--summary',
    });
    return cells;
  }, [months, skills, demandByKey, avgMonths]);

  // Band the month columns by calendar quarter (skill + total columns are span-1);
  // the SELECTED quarter's band is highlighted so the Avg's scope reads clearly.
  const groups = useMemo<DataGridGroup[]>(() => {
    return bandGroups({
      keys: orderedQuarters(months),
      span: (q) => months.filter((m) => quarterKeyOf(m) === q).length,
      className: (q) => (q === selectedQuarter ? 'dg__group--focus' : undefined),
      leading: 1, // the skill column
      trailing: 1, // the Q-avg column
    });
  }, [months, selectedQuarter]);

  return (
    <div className="demand-rollup">
      <DataGrid
        columns={columns}
        groups={groups}
        footer={footer}
        rows={skills}
        rowKey={(skill) => skill.id}
        caption={
          (projectIds
            ? 'Demand by skill × month, scoped to the filtered projects. Excludes Descoped projects.'
            : 'Demand by skill × month, across the estimate horizon. Excludes Descoped projects.') +
          ` Avg is the ${selectedQuarter} monthly average.`
        }
        emptyTitle="No demand yet"
        emptyHint="Add priced estimate rows to projects to populate this roll-up."
      />
      <div className="demand-rollup__legend" aria-hidden="true">
        <span className="demand-rollup__legend-label">Fewer resources</span>
        <span className="demand-rollup__ramp" />
        <span className="demand-rollup__legend-label">More resources</span>
      </div>
    </div>
  );
}

export default DemandRollup;
