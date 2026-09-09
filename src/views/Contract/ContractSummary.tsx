// Contract-value roll-up, portfolio-first. Total portfolio is the dominant
// number, shown as the visible sum Contracted + Pipeline (a proportional
// stacked bar plus two labelled sub-values). An expand control at the BOTTOM of
// the hero card reveals an INLINE detail card (ContractDetailPanel) below it,
// pushing the by-quarter strip + funding breakdown down. The two split
// sub-values and the strip's "View detail" also open it, pre-selecting a side.
//
// Contracted = cost.contractedValue (override-aware); Pipeline = priced
// estimates not yet on a WO, NET of descoped scope (gross − descoped). The full
// by-quarter grid + WO/pipeline detail live in the inline panel
// (ContractDetailPanel / PipelineBreakdown / SowTable).

import './ContractSummary.css';

import { Fragment, useId, useState } from 'react';

import { fiscalYearLabel, fiscalYearOf, orderedFiscalYears } from '@/engine';
import { formatMoney, formatMoneyK } from '@/lib/format';
import { ContractDetailPanel, type ContractDetailView } from './ContractDetailPanel';
import { useOfficialContract } from '@/derive/contractOfficial';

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
        <span className="contract-bar__seg contract-bar__seg--contracted" style={{ flexGrow: c }} />
      )}
      {p > 0 && (
        <span className="contract-bar__seg contract-bar__seg--pipeline" style={{ flexGrow: p }} />
      )}
    </span>
  );
}

export function ContractSummary() {
  const official = useOfficialContract();

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<ContractDetailView>('contracted');
  const panelId = useId();

  const openView = (next: ContractDetailView) => {
    setView(next);
    setOpen(true);
  };

  // Official figures: contracted at WO effective, pipeline at client Estimate.
  const grossPipeline = official.grossPipelineTotal;
  const descopedEstimate = official.descopedTotal;
  const netPipeline = official.netPipelineTotal;
  const contracted = official.contractedTotal;
  const portfolio = contracted + netPipeline;

  const fiscalYears = orderedFiscalYears(official.quarterKeys);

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
            Contracted work plus net pipeline across the horizon. Select a split to drill in.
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
          <button
            type="button"
            className="contract-hero__part contract-hero__part--contracted"
            onClick={() => openView('contracted')}
            aria-expanded={open && view === 'contracted'}
            aria-controls={panelId}
            aria-label={`Show contracted Work Orders, ${formatMoney(contracted)}`}
          >
            <span className="contract-hero__part-label">Contracted</span>
            <span className="contract-hero__part-value num">{formatMoney(contracted)}</span>
            <span className="contract-hero__part-sub">
              Cumulative value across all Work Orders.
            </span>
            <span className="contract-hero__cue" aria-hidden="true">
              View Work Orders
              <i className="contract-hero__chev" />
            </span>
          </button>

          <span className="contract-hero__op" aria-hidden="true">
            +
          </span>

          <button
            type="button"
            className="contract-hero__part contract-hero__part--pipeline"
            onClick={() => openView('pipeline')}
            aria-expanded={open && view === 'pipeline'}
            aria-controls={panelId}
            aria-label={`Show pipeline breakdown, ${formatMoney(netPipeline)}`}
          >
            <span className="contract-hero__part-label">Pipeline — net</span>
            <span className="contract-hero__part-value num">{formatMoney(netPipeline)}</span>
            <span className="contract-hero__part-sub">
              {descopedEstimate > 0
                ? `${formatMoney(grossPipeline)} priced − ${formatMoney(descopedEstimate)} descoped`
                : 'Priced, not yet on a Work Order.'}
            </span>
            <span className="contract-hero__cue" aria-hidden="true">
              View by quarter
              <i className="contract-hero__chev" />
            </span>
          </button>
        </div>

        {/* Expand control at the bottom of the hero card. */}
        <button
          type="button"
          className="contract-expand"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
        >
          <span className="contract-expand__label">{open ? 'Hide detail' : 'View detail'}</span>
          <i className={'contract-expand__chev' + (open ? ' is-open' : '')} aria-hidden="true" />
        </button>
      </section>

      {/* Inline detail — opens below the hero, pushing the strip + funding down. */}
      {open && (
        <div className="contract-detail" id={panelId}>
          <ContractDetailPanel view={view} onView={setView} />
        </div>
      )}

      {/* Slim by-quarter strip — a preview of the panel's full grid. */}
      <section className="contract-strip glass" aria-label="Contracted vs pipeline, by quarter">
        <div className="contract-strip__head">
          <span className="contract-strip__title">By quarter</span>
          <span className="contract-strip__legend" aria-hidden="true">
            <span className="contract-strip__legend-item contract-strip__legend-item--contracted">
              Contracted
            </span>
            <span className="contract-strip__legend-item contract-strip__legend-item--pipeline">
              Pipeline
            </span>
          </span>
          <button
            type="button"
            className="contract-strip__more"
            onClick={() => openView('pipeline')}
            aria-expanded={open && view === 'pipeline'}
            aria-controls={panelId}
          >
            View detail
            <i className="contract-hero__chev" aria-hidden="true" />
          </button>
        </div>

        <div className="contract-strip__row">
          {fiscalYears.map((fy) => {
            const quarters = official.quarterKeys.filter((q) => fiscalYearOf(q) === fy);
            return (
              <Fragment key={fy}>
                <span className="contract-strip__fy">{fiscalYearLabel(fy)}</span>
                {quarters.map((q) => {
                  const contractedQ = official.contractedByQuarter.get(q) ?? 0;
                  const netQ = official.netPipelineByQuarter.get(q) ?? 0;
                  return (
                    <div className="contract-strip__q" key={q}>
                      <span className="contract-strip__qkey num">{q}</span>
                      <SplitBar
                        size="sm"
                        contracted={contractedQ}
                        pipeline={netQ}
                        label={`${q}: contracted ${formatMoney(
                          contractedQ,
                        )}, net pipeline ${formatMoney(netQ)}`}
                      />
                      <span className="contract-strip__qvals">
                        <span className="num contract-strip__qc">{formatMoneyK(contractedQ)}</span>
                        <span className="num contract-strip__qp">{formatMoneyK(netQ)}</span>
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
