// FundingSplitBreakdown — an extra per-project KPI, shown ONLY when a project
// carries an advanced dual-funding split. It breaks the project's Actual cost
// across funding SOURCE × QUARTER: two source rows (primary = 100−pct%,
// secondary = pct%) by one column per quarter the project spans, plus a per-
// source total. For a two-quarter project that's a 2×2 = "4-way" split
// (2 budget sources × 2 quarters). Read-only; derived from useCost().

import { useMemo } from 'react';
import type { FundingSource, Project } from '../../domain/types';
import { orderedQuarters } from '../../engine/index';
import { formatMoney } from '../../lib/format';
import { useCost } from '../../state/hooks';

const FUND_MOD: Record<FundingSource, string> = {
  'EOS Core': 'core',
  'EOS Growth': 'growth',
  'EOS Value': 'value',
  'D&A': 'da',
};

/** Trim a percentage for display (drops a trailing .0 but keeps real decimals). */
function pctLabel(n: number): string {
  return `${Number.isInteger(n) ? n : Number(n.toFixed(1))}%`;
}

export function FundingSplitBreakdown({ project }: { project: Project }) {
  const cost = useCost();
  const split = project.fundingSplit;
  const quarters = useMemo(
    () => orderedQuarters(project.estimateMonths),
    [project.estimateMonths],
  );

  if (!split) return null;

  const byQuarter = cost.projectCostByQuarter.get(project.id);
  const quarterCost = (q: string): number => byQuarter?.get(q) ?? 0;
  const grandTotal = quarters.reduce((sum, q) => sum + quarterCost(q), 0);

  const secShare = split.secondaryPct / 100;
  const rows = [
    { source: project.fundingSource, pct: 100 - split.secondaryPct, share: 1 - secShare },
    { source: split.secondarySource, pct: split.secondaryPct, share: secShare },
  ];

  return (
    <div className="fund-split">
      <span className="fund-split__title">Funding split</span>
      <div className="fund-split__scroll">
        <table className="fund-split__table">
          <thead>
            <tr>
              <th scope="col">Source</th>
              {quarters.map((q) => (
                <th key={q} scope="col" className="num">
                  {q}
                </th>
              ))}
              <th scope="col" className="num">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ source, pct, share }) => (
              <tr key={source}>
                <th scope="row" className="fund-split__source">
                  <span className={`chip chip--${FUND_MOD[source]}`}>
                    <span className="chip__dot" aria-hidden="true" />
                    {source}
                  </span>
                  <span className="fund-split__pct num">{pctLabel(pct)}</span>
                </th>
                {quarters.map((q) => (
                  <td key={q} className="num">
                    {formatMoney(quarterCost(q) * share)}
                  </td>
                ))}
                <td className="num fund-split__row-total">{formatMoney(grandTotal * share)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              {quarters.map((q) => (
                <td key={q} className="num">
                  {formatMoney(quarterCost(q))}
                </td>
              ))}
              <td className="num fund-split__row-total">{formatMoney(grandTotal)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

export default FundingSplitBreakdown;
