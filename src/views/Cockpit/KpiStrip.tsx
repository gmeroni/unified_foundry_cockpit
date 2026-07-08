// Five headline numbers for the SELECTED QUARTER, at a glance. Derived from
// the same month-scoped hooks the heatmap reads, so the strip always agrees
// with it — deliberately NOT useKpis(), which is fixed to the Q3 capacity
// quarter. Contract Value is the one engagement-wide exception (labeled
// "(Total)"): the SOW/rate card isn't scoped per calendar quarter.

import { useMemo } from 'react';
import type { MonthKey } from '../../domain/types';
import { useCost, useDemandBySkillMonth, useGapBySkillMonth, useSupplyBySkillMonth } from '../../state/hooks';
import { gapTone } from '../../engine';
import { formatFte, formatMoney, formatMoneyK } from '../../lib/format';

function signedFte(n: number): string {
  const formatted = formatFte(n);
  return n > 0 ? `+${formatted}` : formatted;
}

interface Tile {
  key: string;
  label: string;
  value: string;
  sub?: string;
  tone?: 'deficit' | 'surplus' | 'neutral';
}

export interface KpiStripProps {
  /** The 3 calendar months of the selected quarter. */
  months: MonthKey[];
}

export function KpiStrip({ months }: KpiStripProps) {
  const supply = useSupplyBySkillMonth(months);
  const demand = useDemandBySkillMonth(months);
  const gapCells = useGapBySkillMonth(months);
  const cost = useCost();

  const tiles = useMemo<Tile[]>(() => {
    const totalSupplyFTE = supply.reduce((sum, c) => sum + c.fte, 0);
    const totalDemandFTE = demand.reduce((sum, c) => sum + c.fte, 0);
    const netGapFTE = totalSupplyFTE - totalDemandFTE;
    const deficitCellCount = gapCells.filter((c) => gapTone(c.gap) === 'deficit').length;
    const netTone = gapTone(netGapFTE);
    return [
      {
        key: 'supply',
        label: 'Total Supply',
        value: `${formatFte(totalSupplyFTE)} FTE`,
      },
      {
        key: 'demand',
        label: 'Total Demand',
        value: `${formatFte(totalDemandFTE)} FTE`,
      },
      {
        key: 'net-gap',
        label: 'Net Gap',
        value: `${signedFte(netGapFTE)} FTE`,
        tone: netTone,
      },
      {
        key: 'contract-value',
        label: 'Contract Value (Total)',
        value: formatMoney(cost.totalContractValue),
        sub: formatMoneyK(cost.totalContractValue),
      },
      {
        key: 'deficit-cells',
        label: 'Deficit Cells',
        value: String(deficitCellCount),
      },
    ];
  }, [supply, demand, gapCells, cost]);

  return (
    <div className="kpi-strip">
      {tiles.map((t) => (
        <div key={t.key} className="kpi-tile glass">
          <span className="kpi-tile__label">{t.label}</span>
          <span
            className={
              'kpi-tile__value num' +
              (t.tone && t.tone !== 'neutral' ? ` kpi-tile__value--${t.tone}` : '')
            }
          >
            {t.value}
          </span>
          {t.sub && <span className="kpi-tile__sub num">{t.sub}</span>}
        </div>
      ))}
    </div>
  );
}

export default KpiStrip;
