// Headline tiles for the contract-value roll-up. Read-only.
//
// Contracted = Σ effective Work-Order value (cumulative across all WOs). Pipeline
// = priced estimates not yet on a WO, NET of descoped projects — each descoped
// project subtracts its manual client Estimate (€), attributed to the quarter(s)
// its effort sat in (see cost.descopedEstimateByQuarter). So the per-quarter
// pipeline is shown NET: a Q3 descoped project reduces the Q3 envelope.

import { formatMoney } from '../../lib/format';
import { useCost } from '../../state/hooks';

export function ContractSummary() {
  const cost = useCost();

  const descopedEstimate = cost.descopedEstimateTotal;
  const grossPipeline = cost.pipelineValue;
  const netPipeline = grossPipeline - descopedEstimate;
  const portfolio = cost.contractedValue + netPipeline;

  return (
    <div className="contract-tiles">
      <div className="contract-tiles__hero">
        <div className="contract-tile contract-tile--hero contract-tile--contracted glass">
          <span className="contract-tile__label">Contracted — cumulative</span>
          <span className="contract-tile__value num">{formatMoney(cost.contractedValue)}</span>
          <span className="contract-tile__sub">Total value across all Work Orders to date.</span>
        </div>

        <div className="contract-tile contract-tile--hero contract-tile--pipeline glass">
          <span className="contract-tile__label">Pipeline — net</span>
          <span className="contract-tile__value num">{formatMoney(netPipeline)}</span>
          <span className="contract-tile__sub">
            {formatMoney(grossPipeline)} priced, not yet on a WO
            {descopedEstimate > 0 ? ` − ${formatMoney(descopedEstimate)} descoped` : ''}.
          </span>
        </div>
      </div>

      <div className="contract-tiles__secondary">
        <div className="contract-tile glass">
          <span className="contract-tile__label">Total portfolio</span>
          <span className="contract-tile__value num">{formatMoney(portfolio)}</span>
          <span className="contract-tile__sub">Contracted + net pipeline.</span>
        </div>
      </div>

      <div className="contract-quarters glass">
        <span className="contract-quarters__title">Contracted vs pipeline, by quarter</span>
        <div className="contract-quarters__list">
          {cost.quarters.map((quarter) => {
            const descopedQ = cost.descopedEstimateByQuarter.get(quarter.quarterKey) ?? 0;
            const netPipelineQ = quarter.pipelineValue - descopedQ;
            const pipeSeg = Math.max(0, netPipelineQ);
            const barTotal = quarter.contractedValue + pipeSeg;
            return (
              <div className="contract-quarters__row" key={quarter.quarterKey}>
                <span className="contract-quarters__key">{quarter.quarterKey}</span>
                <span className="contract-quarters__bar" aria-hidden="true">
                  {barTotal > 0 && (
                    <>
                      <span
                        className="contract-quarters__bar-seg contract-quarters__bar-seg--contracted"
                        style={{ flexGrow: quarter.contractedValue }}
                      />
                      <span
                        className="contract-quarters__bar-seg contract-quarters__bar-seg--pipeline"
                        style={{ flexGrow: pipeSeg }}
                      />
                    </>
                  )}
                </span>
                <span className="contract-quarters__metric">
                  <span className="contract-quarters__metric-label">Contracted</span>
                  <span className="contract-quarters__metric-value num contract-quarters__metric-value--contracted">
                    {formatMoney(quarter.contractedValue)}
                  </span>
                </span>
                <span className="contract-quarters__metric">
                  <span className="contract-quarters__metric-label">Pipeline</span>
                  <span className="contract-quarters__metric-value num contract-quarters__metric-value--pipeline">
                    {formatMoney(netPipelineQ)}
                  </span>
                  {descopedQ > 0 && (
                    <span className="contract-quarters__metric-note num">
                      incl. −{formatMoney(descopedQ)} descoped
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default ContractSummary;
