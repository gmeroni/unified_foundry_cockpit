// DemandRollup — read-only T3 roll-up: demand (FTE) by skill x month, summed
// from every non-Descoped project's T4 estimates (see engine/demand.ts).
//
// IT IS THE CLOSING INSTRUMENT OF THE ESTIMATES PAGE NOW, AND IT USED TO BE A
// CLOSED DRAWER. features/team/gap/index.tsx dropped that screen's gap/demand
// toggle on the stated grounds that "the sequential demand heatmap still lives
// in Demand where it answers that screen's question" — and it did not, in any
// useful sense: it lived inside a `SummaryDrawer` whose body starts `inert`
// behind a handle teasing one average. It is a section with a head, a caption
// and nothing in front of it.
//
// SCOPED TO THE SELECTED QUARTER'S THREE MONTHS. It used to follow the whole
// estimate horizon, which put up to twenty month columns inside a page that
// already hides projects whose effort sits entirely in other quarters. Its Avg
// was always the selected quarter's, so that column needs no separate month
// list.
//
// IT TAKES THE CELLS RATHER THAN FETCHING THEM. The rail ranks the same
// series, the hero's lede quotes its average, and `useDemandBySkillMonth`
// memoizes per component instance — so three callers were three chances for
// the three to disagree about what "in view" meant, plus two extra passes over
// every estimate cell on every keystroke. index.tsx holds the one pass.
//
// Cells are colour-coded by how many resources (FTE) that skill-month needs,
// on a sequential accent ramp relative to the busiest cell IN THIS QUARTER. A
// footer row sums each month's column; the Avg column averages the quarter.

import { useMemo } from 'react';
import type { SkillProfile } from '@/domain/types';
import type { SkillMonthCell } from '@/engine';
import { monthLabel, quarterMonths } from '@/engine';
import { formatFte } from '@/lib/format';
import {
  DataGrid,
  type DataGridColumn,
  type DataGridFooterCell,
  type DataGridGroup,
} from '@/components/DataGrid';
import { useOrderedSkills } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { sequentialTintStyle } from '@/features/demand/tint';
import { indexFteBySkillMonth, skillMonthKey } from '@/engine/rollup';
import { averageOverMonths } from '@/engine/rollup';
import { bandGroups } from '@/components/bandGroups';

export interface DemandRollupProps {
  /** The quarter's skill × month demand, already scoped by the caller. */
  demand: ReadonlyArray<SkillMonthCell>;
  /** The table's accessible name. A NAME, not the method — that is the caption
   *  under the instrument, where a reader checks it after looking. */
  tableName: string;
}

export function DemandRollup({ demand, tableName }: DemandRollupProps) {
  const skills = useOrderedSkills();
  const { selectedQuarter } = useSelectedQuarter();
  // The selected quarter's months — the same one-liner Cockpit and Capacity
  // open with.
  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);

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
        caption={tableName}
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
