// T2 read-only roll-up: supply (Σ resource monthly FTE) per skill × month,
// plus a quarter average. Pure presentation over useSupplyBySkillMonth.

import { useMemo } from 'react';
import type { MonthKey, SkillProfile } from '../../domain/types';
import { monthLabel } from '../../engine/index';
import { formatFte } from '../../lib/format';
import { useOrderedSkills, useSupplyBySkillMonth } from '../../state/hooks';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';

export interface SupplyRollupProps {
  /** The 3 calendar months of the selected quarter. */
  months: MonthKey[];
}

export function SupplyRollup({ months }: SupplyRollupProps) {
  const skills = useOrderedSkills();
  const supply = useSupplyBySkillMonth(months);

  const bySkillMonth = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    for (const cell of supply) {
      let byMonth = map.get(cell.skillProfileId);
      if (!byMonth) {
        byMonth = new Map();
        map.set(cell.skillProfileId, byMonth);
      }
      byMonth.set(cell.monthKey, cell.fte);
    }
    return map;
  }, [supply]);

  const columns = useMemo<DataGridColumn<SkillProfile>[]>(() => {
    const cols: DataGridColumn<SkillProfile>[] = [
      { key: 'skill', header: 'Skill', sticky: true, width: '180px', render: (s) => s.name },
    ];

    for (const month of months) {
      cols.push({
        key: month,
        header: monthLabel(month).slice(0, 3),
        align: 'right',
        className: 'num',
        render: (s) => formatFte(bySkillMonth.get(s.id)?.get(month) ?? 0),
      });
    }

    cols.push({
      key: 'q-avg',
      header: 'Q avg',
      align: 'right',
      className: 'num dg-col--summary',
      render: (s) => {
        const total = months.reduce((sum, m) => sum + (bySkillMonth.get(s.id)?.get(m) ?? 0), 0);
        return formatFte(total / (months.length || 1));
      },
    });

    return cols;
  }, [months, bySkillMonth]);

  return (
    <DataGrid<SkillProfile>
      columns={columns}
      rows={skills}
      rowKey={(s) => s.id}
      caption="Supply by skill × month (T2)"
      fit
    />
  );
}

export default SupplyRollup;
