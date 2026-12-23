// FundingSplitBreakdown — a compact read-out shown ONLY when a project carries
// an advanced dual-funding split. It shows how the project's Estimate divides
// across its two budget sources (primary = 100−pct%, secondary = pct%) as one
// stacked proportion bar plus a one-line legend per source (chip · % · €). The
// Estimate has no native per-quarter breakdown, so its per-quarter figures are
// prorated by Actual's quarter share (see estimateSplit.ts). Read-only.

import { useMemo } from 'react';
import type { Project } from '@/domain/types';

import { formatMoney, formatPercentOf100 } from '@/lib/format';
import { useCost } from '@/state/hooks';
import { FUND_MOD } from '@/domain/funding';
import { fundingShares, projectEstimateSplit, projectQuarters } from '@/derive/project';

export function FundingSplitBreakdown({ project }: { project: Project }) {
  const cost = useCost();
  const split = project.fundingSplit;
  const quarters = useMemo(() => projectQuarters(project), [project]);

  if (!split) return null;

  const hasEstimate = project.clientEstimate != null;
  const { estimateByQuarter } = projectEstimateSplit(project, cost);
  const quarterEstimate = (q: string): number => estimateByQuarter.get(q) ?? 0;
  const grandTotal = project.clientEstimate ?? 0;

  const rows = fundingShares(project).map((f) => ({ ...f, amount: grandTotal * f.share }));

  // Per-quarter columns only earn their space when the project spans >1 quarter;
  // otherwise the single quarter equals the Total and the table stays 2 columns.
  const showQuarters = quarters.length > 1;

  const primaryPct = rows[0].pct; // where the two segments meet — the split marker

  return (
    <div className="fund-split">
      <span className="fund-split__title">Funding split</span>

      <div className="fund-split__body">
        <div
          className="fund-split__bar"
          role="img"
          aria-label={`Funding split proportions: ${rows
            .filter((r) => r.pct > 0)
            .map((r) => `${r.source} ${formatPercentOf100(r.pct)}`)
            .join(', ')}`}
        >
          {rows.map(
            (r) =>
              r.pct > 0 && (
                <span
                  key={r.source}
                  className={`fund-split__seg fund-split__seg--${FUND_MOD[r.source]}`}
                  style={{ width: `${r.pct}%` }}
                  title={`${r.source} · ${formatPercentOf100(r.pct)}`}
                />
              ),
          )}
        </div>

        <div className="fund-split__sources">
          {rows.map((r) => (
            <div className="fund-split__src" key={r.source}>
              <div className="fund-split__src-head">
                <span
                  className={`chip chip--${FUND_MOD[r.source]}`}
                  title={`${r.source} · ${formatPercentOf100(r.pct)}`}
                >
                  <span className="chip__dot" aria-hidden="true" />
                  {r.source}
                  <span className="dm-sr"> {formatPercentOf100(r.pct)} of cost</span>
                </span>
                <span className="fund-split__src-total num">
                  {hasEstimate ? formatMoney(r.amount) : '—'}
                </span>
              </div>
              {showQuarters && (
                <div className="fund-split__src-quarters">
                  {quarters.map((q) => (
                    <span className="fund-split__src-q" key={q}>
                      <span className="fund-split__src-qk">{q}</span>
                      <span className="num">
                        {hasEstimate ? formatMoney(quarterEstimate(q) * r.share) : '—'}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {primaryPct > 0 && primaryPct < 100 && (
          <span
            className="fund-split__marker"
            style={{ left: `${primaryPct}%` }}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );
}

export default FundingSplitBreakdown;
