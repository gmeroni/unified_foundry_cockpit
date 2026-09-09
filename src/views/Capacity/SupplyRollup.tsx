// T2 read-only roll-up: supply (Σ resource monthly FTE) per skill × month,
// plus a quarter average. Pure presentation over useSupplyBySkillMonth.

import { useMemo } from 'react';
import type { MonthKey, SkillProfile } from '@/domain/types';
import { monthLabel } from '@/engine';
import { formatFte } from '@/lib/format';
import { useOrderedSkills, useSupplyBySkillMonth } from '@/state/hooks';
import { DataGrid, type DataGridColumn, type DataGridFooterCell } from '@/components/DataGrid';
import { averageOverMonths } from '@/engine/rollup';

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
      render: (s) =>
        formatFte(averageOverMonths(months, (m) => bySkillMonth.get(s.id)?.get(m) ?? 0)),
    });

    return cols;
  }, [months, bySkillMonth]);

  // Per month: SUM across skills (the month's team supply). Last cell: AVERAGE
  // those monthly totals (FTE averages over months, it doesn't sum).
  const footer = useMemo<DataGridFooterCell[]>(() => {
    const cells: DataGridFooterCell[] = [
      { key: 'label', content: 'Total supply', sticky: true, align: 'left' },
    ];
    const monthTotal = (m: string) =>
      skills.reduce((s, sk) => s + (bySkillMonth.get(sk.id)?.get(m) ?? 0), 0);
    for (const m of months) {
      cells.push({ key: `t-${m}`, content: formatFte(monthTotal(m)), align: 'right' });
    }
    cells.push({
      key: 'grand',
      content: formatFte(averageOverMonths(months, monthTotal)),
      align: 'right',
      className: 'dg-col--summary',
    });
    return cells;
  }, [months, skills, bySkillMonth]);

  return (
    <DataGrid<SkillProfile>
      columns={columns}
      footer={footer}
      rows={skills}
      rowKey={(s) => s.id}
      fit
    />
  );
}

export default SupplyRollup;
