// Headline KPIs for the cockpit. Reuses the supply/demand/gap/cost roll-ups so
// the numbers on the dashboard always agree with the underlying grids.

import type { AppState, MonthKey } from '../domain/types';
import { supplyBySkillMonth } from './capacity';
import { demandBySkillMonth } from './demand';
import { gapBySkillMonth, gapTone, type GapCell } from './gap';
import { computeCost } from './cost';

export interface MonthFTE {
  monthKey: MonthKey;
  fte: number;
}

export interface Kpis {
  totalSupplyFTE: number;
  totalDemandFTE: number;
  netGapFTE: number; // totalSupply - totalDemand
  supplyByMonth: MonthFTE[];
  demandByMonth: MonthFTE[];
  deficitCellCount: number;
  totalContractValue: number;
}

export function computeKpis(state: AppState): Kpis {
  const supply = supplyBySkillMonth(state);
  const demand = demandBySkillMonth(state);
  const gaps = gapBySkillMonth(state);

  const supplyByMonthMap = new Map<MonthKey, number>();
  const demandByMonthMap = new Map<MonthKey, number>();
  let totalSupplyFTE = 0;
  let totalDemandFTE = 0;

  for (const c of supply) {
    totalSupplyFTE += c.fte;
    supplyByMonthMap.set(c.monthKey, (supplyByMonthMap.get(c.monthKey) ?? 0) + c.fte);
  }
  for (const c of demand) {
    totalDemandFTE += c.fte;
    demandByMonthMap.set(c.monthKey, (demandByMonthMap.get(c.monthKey) ?? 0) + c.fte);
  }

  const supplyByMonth = state.period.months.map((monthKey) => ({
    monthKey,
    fte: supplyByMonthMap.get(monthKey) ?? 0,
  }));
  const demandByMonth = state.period.months.map((monthKey) => ({
    monthKey,
    fte: demandByMonthMap.get(monthKey) ?? 0,
  }));

  const deficitCellCount = gaps.filter((c) => gapTone(c.gap) === 'deficit').length;
  const totalContractValue = computeCost(state).totalContractValue;

  return {
    totalSupplyFTE,
    totalDemandFTE,
    netGapFTE: totalSupplyFTE - totalDemandFTE,
    supplyByMonth,
    demandByMonth,
    deficitCellCount,
    totalContractValue,
  };
}

/** The n most severe deficits (gap < 0), most negative first. */
export function biggestDeficits(cells: GapCell[], n: number): GapCell[] {
  return cells
    .filter((c) => c.gap < 0)
    .sort((a, b) => a.gap - b.gap)
    .slice(0, n);
}
