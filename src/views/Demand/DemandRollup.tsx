// DemandRollup — read-only T3 roll-up: demand (FTE) by skill x month, summed
// from every non-Descoped project's T4 estimates (see engine/demand.ts).

import { useMemo } from 'react';
import type { SkillProfile } from '../../domain/types';
import { monthLabel, orderedQuarters, quarterKeyOf } from '../../engine/index';
import { formatFte } from '../../lib/format';
import { DataGrid, type DataGridColumn, type DataGridGroup } from '../../components/DataGrid';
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

  const monthColumns: DataGridColumn<SkillProfile>[] = months.map((month) => ({
    key: month,
    header: monthLabel(month),
    align: 'right',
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
      key: 'total',
      header: 'Total',
      align: 'right',
      render: (skill) => {
        const total = months.reduce((sum, m) => sum + (demandByKey.get(`${skill.id}|${m}`) ?? 0), 0);
        return <span className="num">{formatFte(total)}</span>;
      },
    },
  ];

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
    <DataGrid
      columns={columns}
      groups={groups}
      rows={skills}
      rowKey={(skill) => skill.id}
      caption={
        projectIds
          ? 'Demand by skill × month (T3), scoped to the filtered projects. Excludes Descoped projects.'
          : 'Demand by skill × month (T3), across the estimate horizon. Excludes Descoped projects.'
      }
    />
  );
}

export default DemandRollup;
