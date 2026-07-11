// Contract-value roll-up. Read-only. Portfolio-first: Total portfolio is the
// dominant number, shown as the visible sum Contracted + Pipeline (a proportional
// stacked bar plus the two labelled sub-values). Below it, a Pipeline outlook rolls
// NET pipeline up per fiscal year plus a whole-pipe total, and a by-quarter grid
// breaks each quarter into the contracted/pipeline split.
//
// Contracted = Σ effective Work-Order value (override-aware, cost.contractedValue
// for the hero). This can include lump-sum / out-of-horizon WO overrides that
// aren't attributable to a calendar quarter, so the FISCAL-YEAR outlook is scoped
// to PIPELINE (which is fully quarter-attributable and reconciles: Σ FY net
// pipeline == the hero's net pipeline). Pipeline = priced estimates not yet on a
// WO, NET of descoped projects — each descoped project subtracts its manual client
// Estimate (€), attributed to the quarter(s) its effort sat in
// (cost.descopedEstimateByQuarter). So every pipeline figure shown is NET.

import './ContractSummary.css';

import { Fragment } from 'react';

import { fiscalYearLabel, fiscalYearOf, orderedFiscalYears } from '../../engine';
import type { QuarterCost } from '../../engine';
import { formatMoney } from '../../lib/format';
import { useCost } from '../../state/hooks';

/** Proportional two-segment bar. Decorative — the split is announced via aria-label. */
function SplitBar({
  contracted,
  pipeline,
  size,
  label,
}: {
  contracted: number;
  pipeline: number;
  size?: 'lg' | 'sm';
  label: string;
}) {
  const c = Math.max(0, contracted);
  const p = Math.max(0, pipeline);
  const sizeClass = size ? ` contract-bar--${size}` : '';
  return (
    <span className={`contract-bar${sizeClass}`} role="img" aria-label={label}>
      {c > 0 && (
        <span
          className="contract-bar__seg contract-bar__seg--contracted"
          style={{ flexGrow: c }}
        />
      )}
      {p > 0 && (
        <span className="contract-bar__seg contract-bar__seg--pipeline" style={{ flexGrow: p }} />
      )}
    </span>
  );
}

/** Aligned Contracted / Pipeline-net figure pair, shared by outlook + quarter cards. */
function Figures({ contracted, pipeline }: { contracted: number; pipeline: number }) {
  return (
    <dl className="contract-figs">
      <div className="contract-figs__row contract-figs__row--contracted">
        <dt className="contract-figs__label">Contracted</dt>
        <dd className="contract-figs__value num">{formatMoney(contracted)}</dd>
      </div>
      <div className="contract-figs__row contract-figs__row--pipeline">
        <dt className="contract-figs__label">Pipeline</dt>
        <dd className="contract-figs__value num">{formatMoney(pipeline)}</dd>
      </div>
    </dl>
  );
}

interface Rollup {
  contracted: number;
  grossPipeline: number;
  descoped: number;
  netPipeline: number;
  portfolio: number;
}

export function ContractSummary() {
  const cost = useCost();

  const descopedOf = (quarterKey: string) => cost.descopedEstimateByQuarter.get(quarterKey) ?? 0;

  const rollup = (quarters: QuarterCost[]): Rollup => {
    let contracted = 0;
    let grossPipeline = 0;
    let descoped = 0;
    for (const q of quarters) {
      contracted += q.contractedValue;
      grossPipeline += q.pipelineValue;
      descoped += descopedOf(q.quarterKey);
    }
    const netPipeline = grossPipeline - descoped;
    return { contracted, grossPipeline, descoped, netPipeline, portfolio: contracted + netPipeline };
  };

  // Hero uses the authoritative, override-aware contracted total.
  const grossPipeline = cost.pipelineValue;
  const descopedEstimate = cost.descopedEstimateTotal;
  const netPipeline = grossPipeline - descopedEstimate;
  const contracted = cost.contractedValue;
  const portfolio = contracted + netPipeline;

  const quarterKeys = cost.quarters.map((q) => q.quarterKey);
  const fiscalYears = orderedFiscalYears(quarterKeys);

  return (
    <div className="contract-summary">
      {/* Hero — Total portfolio as the visible sum of Contracted + Pipeline */}
      <section
        className="contract-hero glass"
        aria-label={`Total portfolio ${formatMoney(portfolio)}`}
      >
        <div className="contract-hero__head">
          <span className="contract-hero__label">Total portfolio</span>
          <span className="contract-hero__total num">{formatMoney(portfolio)}</span>
          <span className="contract-hero__caption">
            Contracted work plus net pipeline across the horizon.
          </span>
        </div>

        <SplitBar
          size="lg"
          contracted={contracted}
          pipeline={netPipeline}
          label={`Portfolio split: contracted ${formatMoney(contracted)}, net pipeline ${formatMoney(
            netPipeline,
          )}`}
        />

        <div className="contract-hero__split">
          <div className="contract-hero__part contract-hero__part--contracted">
            <span className="contract-hero__part-label">Contracted</span>
            <span className="contract-hero__part-value num">{formatMoney(contracted)}</span>
            <span className="contract-hero__part-sub">Cumulative value across all Work Orders.</span>
          </div>

          <span className="contract-hero__op" aria-hidden="true">
            +
          </span>

          <div className="contract-hero__part contract-hero__part--pipeline">
            <span className="contract-hero__part-label">Pipeline — net</span>
            <span className="contract-hero__part-value num">{formatMoney(netPipeline)}</span>
            <span className="contract-hero__part-sub">
              {descopedEstimate > 0
                ? `${formatMoney(grossPipeline)} priced − ${formatMoney(descopedEstimate)} descoped`
                : 'Priced, not yet on a Work Order.'}
            </span>
          </div>
        </div>
      </section>

      {/* Tether — visually ties the hero's net-pipeline KPI (right) down into its
          fiscal-year breakdown below, so it's clear the outlook IS that number. */}
      <div className="contract-pipe-tether" aria-hidden="true">
        <span className="contract-pipe-tether__line" />
        <span className="contract-pipe-tether__chev" />
      </div>

      {/* Pipeline outlook — the hero's net-pipeline KPI decomposed by fiscal year,
          shown as a literal composition: FY26 + FY27 = Whole pipe. Scoped to
          pipeline because it reconciles (Σ FY net pipeline == hero net pipeline;
          contracted can carry non-quarter-attributable WO overrides). */}
      <section
        className="contract-outlook glass"
        aria-label={`Net pipeline of ${formatMoney(netPipeline)} broken down by fiscal year`}
      >
        <div className="contract-outlook__head">
          <span className="contract-outlook__title">
            Inside the net pipeline
            <span className="contract-outlook__badge num">{formatMoney(netPipeline)}</span>
          </span>
          <span className="contract-outlook__caption">
            What makes up the hero&apos;s net pipeline, by fiscal year.
          </span>
        </div>

        <div className="contract-outlook__equation">
          {fiscalYears.map((fy, i) => {
            const label = fiscalYearLabel(fy);
            const r = rollup(cost.quarters.filter((q) => fiscalYearOf(q.quarterKey) === fy));
            return (
              <Fragment key={fy}>
                {i > 0 && (
                  <span className="contract-outlook__op" aria-hidden="true">
                    +
                  </span>
                )}
                <div className="contract-ocard glass">
                  <span className="contract-ocard__label">{label}</span>
                  <span className="contract-ocard__value contract-ocard__value--pipeline num">
                    {formatMoney(r.netPipeline)}
                  </span>
                  <span className="contract-ocard__sub num">
                    {r.descoped > 0
                      ? `${formatMoney(r.grossPipeline)} gross − ${formatMoney(r.descoped)} descoped`
                      : 'Not yet contracted'}
                  </span>
                </div>
              </Fragment>
            );
          })}

          <span className="contract-outlook__op contract-outlook__op--eq" aria-hidden="true">
            =
          </span>

          <div className="contract-ocard contract-ocard--whole glass">
            <span className="contract-ocard__label">Whole pipe</span>
            <span className="contract-ocard__value contract-ocard__value--pipeline num">
              {formatMoney(netPipeline)}
            </span>
            <span className="contract-ocard__sub num">
              {descopedEstimate > 0
                ? `${formatMoney(grossPipeline)} gross − ${formatMoney(descopedEstimate)} descoped`
                : 'Total prospective pipeline'}
            </span>
          </div>
        </div>
      </section>

      {/* By quarter — symmetric card grid grouped under FY subheadings */}
      <section className="contract-quarters glass" aria-label="Contracted vs pipeline, by quarter">
        <div className="contract-quarters__head">
          <span className="contract-quarters__title">Contracted vs pipeline, by quarter</span>
          <span className="contract-quarters__legend" aria-hidden="true">
            <span className="contract-quarters__legend-item contract-quarters__legend-item--contracted">
              Contracted
            </span>
            <span className="contract-quarters__legend-item contract-quarters__legend-item--pipeline">
              Pipeline — net
            </span>
          </span>
        </div>

        <div className="contract-quarters__grid">
          {fiscalYears.map((fy) => {
            const label = fiscalYearLabel(fy);
            const quarters = cost.quarters.filter((q) => fiscalYearOf(q.quarterKey) === fy);
            return (
              <Fragment key={fy}>
                <div className="contract-quarters__fy">{label}</div>
                {quarters.map((quarter) => {
                  const descopedQ = descopedOf(quarter.quarterKey);
                  const netPipelineQ = quarter.pipelineValue - descopedQ;
                  const cardPortfolio = quarter.contractedValue + netPipelineQ;
                  return (
                    <div className="contract-qcard" key={quarter.quarterKey}>
                      <div className="contract-qcard__head">
                        <span className="contract-qcard__key num">{quarter.quarterKey}</span>
                        <span className="contract-qcard__total num">
                          {formatMoney(cardPortfolio)}
                        </span>
                      </div>
                      <SplitBar
                        contracted={quarter.contractedValue}
                        pipeline={netPipelineQ}
                        label={`${quarter.quarterKey} split: contracted ${formatMoney(
                          quarter.contractedValue,
                        )}, net pipeline ${formatMoney(netPipelineQ)}`}
                      />
                      <Figures contracted={quarter.contractedValue} pipeline={netPipelineQ} />
                      <span className="contract-qcard__note num">
                        {descopedQ > 0 ? `incl. −${formatMoney(descopedQ)} descoped` : ''}
                      </span>
                    </div>
                  );
                })}
              </Fragment>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export default ContractSummary;
