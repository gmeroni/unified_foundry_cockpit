// DemandRollup — read-only T3 roll-up: demand (FTE) by skill x month, summed
// from every non-Descoped project's T4 estimates (see engine/demand.ts).
//
// SCOPED TO THE SELECTED QUARTER'S THREE MONTHS. It used to follow the whole
// estimate horizon, which put up to twenty month columns under a drawer handle
// that teased one quarter's average ("Avg · Q1.27") and inside a page that
// already hides projects whose effort sits entirely in other quarters. The grid
// now agrees with both. Its Avg was always the selected quarter's, so that
// column needs no separate month list any more.
//
// Cells are colour-coded by how many resources (FTE) that skill-month needs,
// on a sequential accent ramp relative to the busiest cell IN THIS QUARTER. A
// footer row sums each month's column; the Avg column averages the quarter.

import { useMemo } from 'react';
import type { SkillProfile } from '@/domain/types';
import { monthLabel, quarterMonths } from '@/engine';
import { formatFte } from '@/lib/format';
import {
  DataGrid,
  type DataGridColumn,
  type DataGridFooterCell,
  type DataGridGroup,
} from '@/components/DataGrid';
import { useDemandBySkillMonth, useOrderedSkills } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { sequentialTintStyle } from '@/lib/tint';
import { indexFteBySkillMonth, skillMonthKey } from '@/engine/rollup';
import { averageOverMonths } from '@/engine/rollup';
import { bandGroups } from '@/components/bandGroups';

export function DemandRollup({ projectIds }: { projectIds?: ReadonlyArray<string> }) {
  const skills = useOrderedSkills();
  const { selectedQuarter } = useSelectedQuarter();
  // The selected quarter's months — the same one-liner Cockpit, Capacity and
  // the drawer's own teaser open with.
  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);
  // When scoped (a filter is active in the Demand view) only these projects count.
  const demand = useDemandBySkillMonth(months, projectIds);

  const demandByKey = useMemo(() => indexFteBySkillMonth(demand), [demand]);

  // Busiest single skill-month in the quarter, for the colour scale. A scale
  // anchored on a max that is off-screen washes every visible cell pale, so the
  // ramp is normalized per quarter — colour is not comparable across quarters.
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
        // A skill's FTE across the quarter's months AVERAGES (a monthly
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
              averageOverMonths(months, (m) => demandByKey.get(skillMonthKey(skill.id, m)) ?? 0),
            )}
          </span>
        ),
      },
    ],
    [monthColumns, selectedQuarter, months, demandByKey],
  );

  // Footer: per month, SUM across skills (the month's team demand); the last cell
  // AVERAGES the quarter's monthly totals (matches the per-skill Avg).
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
        averageOverMonths(months, (m) =>
          skills.reduce((s, sk) => s + (demandByKey.get(skillMonthKey(sk.id, m)) ?? 0), 0),
        ),
      ),
      align: 'right',
      className: 'dg-col--summary',
    });
    return cells;
  }, [months, skills, demandByKey]);

  // One band over the quarter's month columns; the skill and Avg columns sit
  // outside it (span-1 each). 1 + 3 + 1 = 5 = columns.length, which
  // assertBandGroups enforces in development.
  const groups = useMemo<DataGridGroup[]>(
    () =>
      bandGroups({
        keys: [selectedQuarter],
        span: () => months.length,
        className: () => 'dg__group--focus',
        leading: 1, // the skill column
        trailing: 1, // the Q-avg column
      }),
    [selectedQuarter, months],
  );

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
            ? `Demand by skill × month for ${selectedQuarter}, scoped to the filtered projects. Excludes Descoped projects.`
            : `Demand by skill × month for ${selectedQuarter}, across all projects. Excludes Descoped projects.`) +
          " Avg is the quarter's monthly average."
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
