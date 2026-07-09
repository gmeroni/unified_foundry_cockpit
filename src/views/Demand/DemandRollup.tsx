// DemandRollup — read-only T3 roll-up: demand (FTE) by skill x month, summed
// from every non-Descoped project's T4 estimates (see engine/demand.ts).
//
// Cells are colour-coded by how many resources (FTE) that skill-month needs,
// on a sequential accent ramp relative to the busiest cell. A footer row sums
// each month's column; the Total column sums each skill's row.

import { useMemo, type CSSProperties } from 'react';
import type { SkillProfile } from '../../domain/types';
import { monthLabel, orderedQuarters, quarterKeyOf } from '../../engine/index';
import { formatFte } from '../../lib/format';
import {
  DataGrid,
  type DataGridColumn,
  type DataGridFooterCell,
  type DataGridGroup,
} from '../../components/DataGrid';
import { useData, useDemandBySkillMonth, useOrderedSkills } from '../../state/hooks';

export function DemandRollup({ projectIds }: { projectIds?: ReadonlyArray<string> }) {
  const data = useData();
  const skills = useOrderedSkills();
  // Follow the full estimate horizon (Q3 + any added quarters), not just Q3.
  const months = useMemo(() => [...data.estimateMonths].sort(), [data.estimateMonths]);
  // When scoped (a filter is active in the Demand view) only these projects count.
  const demand = useDemandBySkillMonth(months, projectIds);

  const demandByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const cell of demand) map.set(`${cell.skillProfileId}|${cell.monthKey}`, cell.fte);
    return map;
  }, [demand]);

  // Busiest single skill-month, for the colour scale.
  const maxCell = useMemo(() => demand.reduce((m, c) => (c.fte > m ? c.fte : m), 0), [demand]);

  // Sequential accent tint by resource count (FTE), relative to the busiest cell.
  const cellTint = (fte: number): CSSProperties | undefined => {
    if (fte <= 0 || maxCell <= 0) return undefined;
    const pct = Math.round((fte / maxCell) * 55);
    return { background: `color-mix(in srgb, var(--c-accent) ${pct}%, transparent)` };
  };

  const monthColumns: DataGridColumn<SkillProfile>[] = months.map((month) => ({
    key: month,
    header: monthLabel(month),
    align: 'right',
    cellStyle: (skill) => cellTint(demandByKey.get(`${skill.id}|${month}`) ?? 0),
    render: (skill) => (
      <span className="num">{formatFte(demandByKey.get(`${skill.id}|${month}`) ?? 0)}</span>
    ),
  }));

  const columns: DataGridColumn<SkillProfile>[] = [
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
      // A skill's FTE across months AVERAGES (a monthly headcount doesn't sum).
      header: 'Avg',
      align: 'right',
      className: 'dg-col--summary',
      render: (skill) => {
        const total = months.reduce((sum, m) => sum + (demandByKey.get(`${skill.id}|${m}`) ?? 0), 0);
        return <span className="num">{formatFte(total / (months.length || 1))}</span>;
      },
    },
  ];

  // Footer: per month, SUM across skills (the month's team demand); the last cell
  // AVERAGES those monthly totals across the months (matches the per-skill Avg).
  const footer = useMemo<DataGridFooterCell[]>(() => {
    const cells: DataGridFooterCell[] = [
      { key: 'label', content: 'Total demand', colSpan: 1, sticky: true, align: 'left' },
    ];
    let grand = 0;
    for (const m of months) {
      const sum = skills.reduce((s, sk) => s + (demandByKey.get(`${sk.id}|${m}`) ?? 0), 0);
      grand += sum;
      cells.push({ key: `t-${m}`, content: formatFte(sum), align: 'right' });
    }
    cells.push({
      key: 'grand',
      content: formatFte(grand / (months.length || 1)),
      align: 'right',
      className: 'dg-col--summary',
    });
    return cells;
  }, [months, skills, demandByKey]);

  // Band the month columns by calendar quarter (skill + total columns are span-1).
  const groups = useMemo<DataGridGroup[]>(() => {
    const bands: DataGridGroup[] = [{ label: '', span: 1 }];
    for (const q of orderedQuarters(months)) {
      bands.push({ label: q, span: months.filter((m) => quarterKeyOf(m) === q).length });
    }
    bands.push({ label: '', span: 1 });
    return bands;
  }, [months]);

  return (
    <div className="demand-rollup">
      <DataGrid
        columns={columns}
        groups={groups}
        footer={footer}
        rows={skills}
        rowKey={(skill) => skill.id}
        caption={
          projectIds
            ? 'Demand by skill × month, scoped to the filtered projects. Excludes Descoped projects.'
            : 'Demand by skill × month, across the estimate horizon. Excludes Descoped projects.'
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
