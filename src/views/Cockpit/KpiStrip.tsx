// Headline numbers for the SELECTED QUARTER, at a glance. Derived from the same
// month-scoped hooks the heatmap reads, so the strip always agrees with it —
// deliberately NOT useKpis(), which is fixed to the Q3 capacity quarter.
//
// Each quarter-scoped tile carries a delta vs the previous quarter (when there
// is one) so every number answers "vs what?". Net Gap is the hero: it spans two
// columns, leads with an accent rule, and shows demand coverage as a bar.

import { useMemo } from 'react';
import type { MonthKey } from '@/domain/types';
import { useSkillMonthRollup } from '@/state/hooks';
import { gapTone } from '@/engine';
import { formatFte, formatSignedFte } from '@/lib/format';
import './KpiStrip.css';

/** Direction arrow + magnitude. `kind` decides whether direction is coloured. */
function DeltaBadge({ delta, kind }: { delta: number; kind: 'gap' | 'plain' }) {
  const rounded = Math.round(delta * 100) / 100;
  if (rounded === 0) {
    return <span className="kpi-tile__delta kpi-tile__delta--flat">±0 vs prev Q</span>;
  }
  const up = rounded > 0;
  const tone = kind === 'gap' ? (up ? 'pos' : 'neg') : 'plain';
  return (
    <span className={`kpi-tile__delta kpi-tile__delta--${tone}`}>
      <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true" focusable="false">
        {up ? (
          <path d="M5 1l4 7H1z" fill="currentColor" />
        ) : (
          <path d="M5 9L1 2h8z" fill="currentColor" />
        )}
      </svg>
      {formatFte(Math.abs(rounded))} vs prev Q
    </span>
  );
}

export interface KpiStripProps {
  /** The 3 calendar months of the selected quarter. */
  months: MonthKey[];
  /** The 3 months of the previous quarter, or [] if there is none. */
  prevMonths?: MonthKey[];
}

/** Stable identity for "no previous quarter" — a `[]` default would be a new
 * array every render, invalidating the roll-up memo on every paint. */
const NO_MONTHS: MonthKey[] = [];

export function KpiStrip({ months, prevMonths = NO_MONTHS }: KpiStripProps) {
  // ONE engine pass for supply + demand + gap (it used to be three, and the
  // heatmap next door asked for the same numbers again).
  const rollup = useSkillMonthRollup(months);
  // Prior-quarter figures for deltas. Accepts [] safely (→ empty → 0).
  const prev = useSkillMonthRollup(prevMonths);
  const hasPrev = prevMonths.length > 0;

  const model = useMemo(() => {
    const sum = (cells: { fte: number }[]) => cells.reduce((s, c) => s + c.fte, 0);
    // FTE is a monthly headcount — it averages over the months of the quarter,
    // it does not sum. (Within a month it's already summed across skills.)
    const m = months.length || 1;
    const prevM = prevMonths.length || 1;
    const avgSupply = sum(rollup.supply) / m;
    const avgDemand = sum(rollup.demand) / m;
    const netGap = avgSupply - avgDemand;
    const totalCells = rollup.gap.length;
    const deficitCells = rollup.gap.filter((c) => gapTone(c.gap) === 'deficit').length;

    const prevAvgSupply = sum(prev.supply) / prevM;
    const prevAvgDemand = sum(prev.demand) / prevM;
    const prevNetGap = prevAvgSupply - prevAvgDemand;

    const coverage = avgDemand > 0 ? avgSupply / avgDemand : 1;

    return {
      avgSupply,
      avgDemand,
      netGap,
      netTone: gapTone(netGap),
      totalCells,
      deficitCells,
      dSupply: avgSupply - prevAvgSupply,
      dDemand: avgDemand - prevAvgDemand,
      dNetGap: netGap - prevNetGap,
      coverage,
    };
  }, [rollup, prev, months.length, prevMonths.length]);

  const coveragePct = Math.min(100, Math.round(model.coverage * 100));

  return (
    <div className="kpi-strip">
      <div className="kpi-tile glass">
        <span className="kpi-tile__label">Supply</span>
        <span className="kpi-tile__value num">
          {formatFte(model.avgSupply)}
          <span className="kpi-tile__unit">FTE/mo</span>
        </span>
        {hasPrev && <DeltaBadge delta={model.dSupply} kind="plain" />}
      </div>

      <div className="kpi-tile glass">
        <span className="kpi-tile__label">Demand</span>
        <span className="kpi-tile__value num">
          {formatFte(model.avgDemand)}
          <span className="kpi-tile__unit">FTE/mo</span>
        </span>
        {hasPrev && <DeltaBadge delta={model.dDemand} kind="plain" />}
      </div>

      <div className={`kpi-tile kpi-tile--hero glass kpi-tile--${model.netTone}`}>
        <span className="kpi-tile__label">Net Gap</span>
        <span
          className={
            'kpi-tile__value num' +
            (model.netTone !== 'neutral' ? ` kpi-tile__value--${model.netTone}` : '')
          }
        >
          {formatSignedFte(model.netGap)}
          <span className="kpi-tile__unit">FTE/mo</span>
        </span>
        <div
          className="kpi-tile__coverage"
          title={`Staffed supply covers ${coveragePct}% of demand`}
        >
          <div className="kpi-tile__coverage-track">
            <div
              className={`kpi-tile__coverage-fill kpi-tile__coverage-fill--${
                model.coverage >= 1 ? 'surplus' : 'deficit'
              }`}
              style={{ width: `${coveragePct}%` }}
            />
          </div>
          <span className="kpi-tile__coverage-label num">{coveragePct}% covered</span>
        </div>
        {hasPrev && <DeltaBadge delta={model.dNetGap} kind="gap" />}
      </div>

      <div className="kpi-tile glass">
        <span className="kpi-tile__label">Deficit Cells</span>
        <span className="kpi-tile__value num">{model.deficitCells}</span>
        <span className="kpi-tile__sub num">of {model.totalCells} this quarter</span>
      </div>
    </div>
  );
}

export default KpiStrip;
