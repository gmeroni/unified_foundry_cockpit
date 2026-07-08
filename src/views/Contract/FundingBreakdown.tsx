// Project cost (contracted + pipeline) aggregated by funding source. Read-only.
// Descoped projects contribute €0 already (cost.projectCost is 0 for them),
// so no explicit filter is needed to keep the total correct — they're just
// skipped for clarity here.

import { useMemo } from 'react';
import { FUNDING_SOURCES } from '../../domain/period';
import type { FundingSource } from '../../domain/types';
import { formatMoney, formatPct } from '../../lib/format';
import { useCost, useData } from '../../state/hooks';

const FUND_MOD: Record<FundingSource, string> = {
  'EOS Core': 'core',
  'EOS Growth': 'growth',
  'EOS Value': 'value',
  'D&A': 'da',
};

export function FundingBreakdown() {
  const { projects } = useData();
  const cost = useCost();

  const bySource = useMemo(() => {
    const totals = new Map<FundingSource, number>(FUNDING_SOURCES.map((s) => [s, 0]));
    for (const p of projects) {
      if (p.descoped) continue;
      const value = cost.projectCost.get(p.id) ?? 0;
      totals.set(p.fundingSource, (totals.get(p.fundingSource) ?? 0) + value);
    }
    return totals;
  }, [projects, cost.projectCost]);

  const grandTotal = useMemo(
    () => FUNDING_SOURCES.reduce((sum, s) => sum + (bySource.get(s) ?? 0), 0),
    [bySource],
  );

  return (
    <div className="funding-breakdown glass">
      <h3 className="funding-breakdown__title">Funding Breakdown</h3>
      <p className="funding-breakdown__caption">Contracted + pipeline cost, by source.</p>
      <ul className="funding-breakdown__list">
        {FUNDING_SOURCES.map((source) => {
          const amount = bySource.get(source) ?? 0;
          const pct = grandTotal > 0 ? amount / grandTotal : 0;
          const mod = FUND_MOD[source];
          return (
            <li key={source} className="funding-row">
              <span className={`chip funding-row__chip funding-row__chip--${mod}`}>{source}</span>
              <span className="funding-row__amount num">{formatMoney(amount)}</span>
              <span className="funding-row__bar" aria-hidden="true">
                <span
                  className={`funding-row__bar-fill funding-row__bar-fill--${mod}`}
                  style={{ width: `${Math.round(pct * 100)}%` }}
                />
              </span>
              <span className="funding-row__pct num">{formatPct(pct)}</span>
            </li>
          );
        })}
      </ul>
      <div className="funding-breakdown__total">
        <span>Total</span>
        <span className="num">{formatMoney(grandTotal)}</span>
      </div>
    </div>
  );
}

export default FundingBreakdown;
