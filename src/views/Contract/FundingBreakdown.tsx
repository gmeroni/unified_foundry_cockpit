// Project cost aggregated by funding source. Read-only.
//
// A project with an advanced dual-funding split contributes to BOTH its sources
// (primary = 100−pct%, secondary = pct%); otherwise its whole cost sits on the
// primary source. Descoped projects contribute €0 (excluded from cost).
//
// Two controls:
//   - Scope: "All cost" (contracted + pipeline) or "Pipeline only" (just the
//     quarters with no Work Order) — so you can see which budget source the
//     uncontracted pipeline lands on.
//   - "Split by quarter": break each source across the horizon's quarters.
// Hovering (or focusing) a source reveals the projects behind it with their
// per-source share.

import { useMemo, useState } from 'react';
import { FUNDING_SOURCES } from '../../domain/period';
import type { FundingSource } from '../../domain/types';
import { orderedQuarters } from '../../engine/index';
import { formatMoney, formatPct } from '../../lib/format';
import { Select, Toggle } from '../../components/ui';
import { useCost, useData } from '../../state/hooks';

type Scope = 'all' | 'pipeline';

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
  const [scope, setScope] = useState<Scope>('all');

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
      const qmap = cost.projectCostByQuarter.get(p.id);
      // Per-quarter amounts for the split-by-quarter table, limited to the scope:
      // "all" = every quarter; "pipeline" = only quarters with no Work Order.
      const perQuarter = new Map<string, number>();
      let total = 0;
      if (scope === 'pipeline') {
        for (const q of quarters) {
          if (p.woByQuarter[q]) continue; // contracted quarter — skip
          const value = qmap?.get(q) ?? 0;
          if (value === 0) continue;
          perQuarter.set(q, value);
          total += value;
        }
      } else {
        // "all": the authoritative engine total (reconciles with KPIs/Contract,
        // incl. any defensive out-of-horizon cost); the table shows in-horizon quarters.
        total = cost.projectCost.get(p.id) ?? 0;
        for (const q of quarters) {
          const value = qmap?.get(q) ?? 0;
          if (value !== 0) perQuarter.set(q, value);
        }
      }
      if (total <= 0) continue;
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
        for (const [q, value] of perQuarter) {
          bucket.byQuarter.set(q, (bucket.byQuarter.get(q) ?? 0) + value * share);
        }
        bucket.projects.push({ name: p.name, amount: total * share });
      }
    }
    for (const bucket of map.values()) bucket.projects.sort((a, b) => b.amount - a.amount);
    return map;
  }, [projects, cost, quarters, scope]);

  const grandTotal = useMemo(
    () => FUNDING_SOURCES.reduce((sum, s) => sum + (bySource.get(s)?.total ?? 0), 0),
    [bySource],
  );

  const canSplit = quarters.length > 1;

  return (
    <div className="funding-breakdown glass">
      <div className="funding-breakdown__head">
        <div>
          <h2 className="funding-breakdown__title">Funding Breakdown</h2>
          <p className="funding-breakdown__caption">
            {scope === 'pipeline'
              ? 'Pipeline (uncontracted) cost, by source.'
              : 'Contracted + pipeline cost, by source.'}{' '}
            Split-funded projects count under both sources.
          </p>
        </div>
        <div className="funding-breakdown__controls">
          <Select
            size="sm"
            value={scope}
            onChange={(v) => setScope(v as Scope)}
            options={[
              { value: 'all', label: 'All cost' },
              { value: 'pipeline', label: 'Pipeline only' },
            ]}
            ariaLabel="Funding scope"
          />
          {canSplit && (
            <Toggle checked={splitByQuarter} onChange={setSplitByQuarter} label="Split by quarter" />
          )}
        </div>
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
                      <span className={`chip chip--${mod}`}>
                        <span className="chip__dot" aria-hidden="true" />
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
        <>
          <div
            className="funding-stack"
            role="img"
            aria-label="Funding split across sources as one proportional bar"
          >
            {FUNDING_SOURCES.map((source) => {
              const amount = bySource.get(source)?.total ?? 0;
              const pct = grandTotal > 0 ? amount / grandTotal : 0;
              if (pct <= 0) return null;
              return (
                <span
                  key={source}
                  className={`funding-stack__seg funding-stack__seg--${FUND_MOD[source]}`}
                  style={{ width: `${pct * 100}%` }}
                  title={`${source} · ${formatPct(pct)}`}
                />
              );
            })}
          </div>
          <ul className="funding-breakdown__list">
            {FUNDING_SOURCES.map((source) => {
              const agg = bySource.get(source);
              const amount = agg?.total ?? 0;
              const pct = grandTotal > 0 ? amount / grandTotal : 0;
              const mod = FUND_MOD[source];
              return (
                <li key={source} className="funding-row" tabIndex={0}>
                  <span className={`chip chip--${mod}`}>
                    <span className="chip__dot" aria-hidden="true" />
                    {source}
                  </span>
                  <span className="funding-row__amount num">{formatMoney(amount)}</span>
                  <span className="funding-row__pct num">{formatPct(pct)}</span>
                  <FundingDetail projects={agg?.projects ?? []} />
                </li>
              );
            })}
          </ul>
        </>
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
