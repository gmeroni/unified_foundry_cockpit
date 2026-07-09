// FundingSplitBreakdown — a compact read-out shown ONLY when a project carries
// an advanced dual-funding split. It shows how the project's Actual cost divides
// across its two budget sources (primary = 100−pct%, secondary = pct%) as one
// stacked proportion bar plus a one-line legend per source (chip · % · €).
// Read-only; derived from useCost().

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
    {
      source: project.fundingSource,
      pct: 100 - split.secondaryPct,
      share: 1 - secShare,
      amount: grandTotal * (1 - secShare),
    },
    { source: split.secondarySource, pct: split.secondaryPct, share: secShare, amount: grandTotal * secShare },
  ];

  // Per-quarter columns only earn their space when the project spans >1 quarter;
  // otherwise the single quarter equals the Total and the table stays 2 columns.
  const showQuarters = quarters.length > 1;

  return (
    <div className="fund-split">
      <div className="fund-split__head">
        <span className="fund-split__title">Funding split</span>
        <div className="fund-split__bar" role="img" aria-label="Funding split proportions">
          {rows.map(
            (r) =>
              r.pct > 0 && (
                <span
                  key={r.source}
                  className={`fund-split__seg fund-split__seg--${FUND_MOD[r.source]}`}
                  style={{ width: `${r.pct}%` }}
                  title={`${r.source} · ${pctLabel(r.pct)}`}
                />
              ),
          )}
        </div>
      </div>

      <div className="fund-split__sources">
        {rows.map((r) => (
          <div className="fund-split__src" key={r.source}>
            <div className="fund-split__src-head">
              <span className={`chip chip--${FUND_MOD[r.source]}`}>
                <span className="chip__dot" aria-hidden="true" />
                {r.source}
              </span>
              <span className="fund-split__src-pct num">{pctLabel(r.pct)}</span>
              <span className="fund-split__src-total num">{formatMoney(r.amount)}</span>
            </div>
            {showQuarters && (
              <div className="fund-split__src-quarters">
                {quarters.map((q) => (
                  <span className="fund-split__src-q" key={q}>
                    <span className="fund-split__src-qk">{q}</span>
                    <span className="num">{formatMoney(quarterCost(q) * r.share)}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default FundingSplitBreakdown;
