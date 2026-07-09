// Project cost aggregated by funding source. Read-only.
//
// A project with an advanced dual-funding split contributes to BOTH its sources
// (primary = 100−pct%, secondary = pct%); otherwise its whole cost sits on the
// primary source. Descoped projects contribute €0 (excluded from cost). A
// "Split by quarter" toggle breaks each source across the horizon's quarters,
// and hovering (or focusing) a source reveals the projects behind it with their
// per-source share.

import { useMemo, useState } from 'react';
import { FUNDING_SOURCES } from '../../domain/period';
import type { FundingSource } from '../../domain/types';
import { orderedQuarters } from '../../engine/index';
import { formatMoney, formatPct } from '../../lib/format';
import { Toggle } from '../../components/ui';
import { useCost, useData } from '../../state/hooks';

const FUND_MOD: Record<FundingSource, string> = {
  'EOS Core': 'core',
  'EOS Growth': 'growth',
  'EOS Value': 'value',
  'D&A': 'da',
};

interface SourceAgg {
  total: number;
  byQuarter: Map<string, number>;
  projects: { name: string; amount: number }[];
}

export function FundingBreakdown() {
  const { projects, estimateMonths } = useData();
  const cost = useCost();
  const [splitByQuarter, setSplitByQuarter] = useState(false);

  const quarters = useMemo(() => orderedQuarters(estimateMonths), [estimateMonths]);

  const bySource = useMemo(() => {
    const map = new Map<FundingSource, SourceAgg>(
      FUNDING_SOURCES.map((s) => [
        s,
        { total: 0, byQuarter: new Map(quarters.map((q) => [q, 0])), projects: [] },
      ]),
    );
    for (const p of projects) {
      if (p.descoped) continue;
      const total = cost.projectCost.get(p.id) ?? 0;
      if (total <= 0) continue;
      const qmap = cost.projectCostByQuarter.get(p.id);
      const contributions = p.fundingSplit
        ? [
            { src: p.fundingSource, share: 1 - p.fundingSplit.secondaryPct / 100 },
            { src: p.fundingSplit.secondarySource, share: p.fundingSplit.secondaryPct / 100 },
          ]
        : [{ src: p.fundingSource, share: 1 }];
      for (const { src, share } of contributions) {
        const bucket = map.get(src);
        if (!bucket) continue;
        bucket.total += total * share;
        for (const q of quarters) {
          bucket.byQuarter.set(q, (bucket.byQuarter.get(q) ?? 0) + (qmap?.get(q) ?? 0) * share);
        }
        bucket.projects.push({ name: p.name, amount: total * share });
      }
    }
    for (const bucket of map.values()) bucket.projects.sort((a, b) => b.amount - a.amount);
    return map;
  }, [projects, cost, quarters]);

  const grandTotal = useMemo(
    () => FUNDING_SOURCES.reduce((sum, s) => sum + (bySource.get(s)?.total ?? 0), 0),
    [bySource],
  );

  const canSplit = quarters.length > 1;

  return (
    <div className="funding-breakdown glass">
      <div className="funding-breakdown__head">
        <div>
          <h3 className="funding-breakdown__title">Funding Breakdown</h3>
          <p className="funding-breakdown__caption">
            Contracted + pipeline cost, by source. Split-funded projects count under both sources.
          </p>
        </div>
        {canSplit && (
          <Toggle checked={splitByQuarter} onChange={setSplitByQuarter} label="Split by quarter" />
        )}
      </div>

      {splitByQuarter && canSplit ? (
        <div className="funding-breakdown__scroll">
          <table className="funding-qtable">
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
              {FUNDING_SOURCES.map((source) => {
                const agg = bySource.get(source);
                const mod = FUND_MOD[source];
                return (
                  <tr key={source} className="funding-qrow" tabIndex={0}>
                    <th scope="row" className="funding-qrow__source">
                      <span className={`chip funding-row__chip funding-row__chip--${mod}`}>
                        {source}
                      </span>
                      <FundingDetail projects={agg?.projects ?? []} />
                    </th>
                    {quarters.map((q) => (
                      <td key={q} className="num">
                        {formatMoney(agg?.byQuarter.get(q) ?? 0)}
                      </td>
                    ))}
                    <td className="num funding-qrow__total">{formatMoney(agg?.total ?? 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="funding-breakdown__list">
          {FUNDING_SOURCES.map((source) => {
            const agg = bySource.get(source);
            const amount = agg?.total ?? 0;
            const pct = grandTotal > 0 ? amount / grandTotal : 0;
            const mod = FUND_MOD[source];
            return (
              <li key={source} className="funding-row" tabIndex={0}>
                <span className={`chip funding-row__chip funding-row__chip--${mod}`}>{source}</span>
                <span className="funding-row__amount num">{formatMoney(amount)}</span>
                <span className="funding-row__bar" aria-hidden="true">
                  <span
                    className={`funding-row__bar-fill funding-row__bar-fill--${mod}`}
                    style={{ width: `${Math.round(pct * 100)}%` }}
                  />
                </span>
                <span className="funding-row__pct num">{formatPct(pct)}</span>
                <FundingDetail projects={agg?.projects ?? []} />
              </li>
            );
          })}
        </ul>
      )}

      <div className="funding-breakdown__total">
        <span>Total</span>
        <span className="num">{formatMoney(grandTotal)}</span>
      </div>
    </div>
  );
}

/** Hover/focus popover: the projects behind a source with their per-source €. */
function FundingDetail({ projects }: { projects: { name: string; amount: number }[] }) {
  return (
    <div className="funding-detail" role="tooltip">
      {projects.length === 0 ? (
        <span className="funding-detail__empty">No projects on this source.</span>
      ) : (
        <ul className="funding-detail__list">
          {projects.map((p) => (
            <li key={p.name} className="funding-detail__row">
              <span className="funding-detail__name">{p.name}</span>
              <span className="num funding-detail__amount">{formatMoney(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default FundingBreakdown;
