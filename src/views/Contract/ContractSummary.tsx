// Headline tiles for the contract value roll-up. Read-only — every number
// here is derived from useCost(); the only editable numbers in this view
// live in SowTable's override inputs.
//
// The core distinction this view exists to surface: CONTRACTED value (the
// projects/quarters that carry a WO — real, billable contract) vs PIPELINE
// value (priced estimates with no WO yet — "New" projects, or a project
// contracted for one quarter but still uncontracted for another). Baseline
// and Flex are a further breakdown of the CONTRACTED side only: only
// contracted-auto cells enter a quarter's baseline pool (see engine/cost.ts);
// pipeline cells never do.
//
// Baseline coverage (`baselineFraction`) is computed PER CALENDAR QUARTER
// (each quarter gets its own 420-MD baseline pool), so it is shown in the
// by-quarter list below rather than as a single top-level fraction.

import { formatMoney, formatPct } from '../../lib/format';
import { useCost, useData } from '../../state/hooks';

export function ContractSummary() {
  const cost = useCost();
  const { rateConfig } = useData();
  const totalValue = cost.contractedValue + cost.pipelineValue;

  return (
    <div className="contract-tiles">
      <div className="contract-tiles__hero">
        <div className="contract-tile contract-tile--hero contract-tile--contracted glass">
          <span className="contract-tile__label">Contracted</span>
          <span className="contract-tile__value num">{formatMoney(cost.contractedValue)}</span>
          <span className="contract-tile__sub">Sum of active Work Orders.</span>
        </div>

        <div className="contract-tile contract-tile--hero contract-tile--pipeline glass">
          <span className="contract-tile__label">Pipeline</span>
          <span className="contract-tile__value num">{formatMoney(cost.pipelineValue)}</span>
          <span className="contract-tile__sub">Priced, not yet on a WO.</span>
        </div>
      </div>

      <div className="contract-tiles__secondary">
        <div className="contract-tile glass">
          <span className="contract-tile__label">Total</span>
          <span className="contract-tile__value num">{formatMoney(totalValue)}</span>
          <span className="contract-tile__sub">Contracted + pipeline.</span>
        </div>

        <div className="contract-tile glass">
          <span className="contract-tile__label">Baseline Value</span>
          <span className="contract-tile__value num">{formatMoney(cost.baselineValue)}</span>
          <span className="contract-tile__sub">
            First {rateConfig.baselineThresholdMD} MD/quarter of all effort @ €{rateConfig.baselineRate}
          </span>
        </div>

        <div className="contract-tile glass">
          <span className="contract-tile__label">Flex Value</span>
          <span className="contract-tile__value num">{formatMoney(cost.flexValue)}</span>
          <span className="contract-tile__sub">All effort beyond the baseline.</span>
        </div>
      </div>

      <div className="contract-quarters glass">
        <span className="contract-quarters__title">Contracted vs pipeline, by quarter</span>
        <div className="contract-quarters__list">
          {cost.quarters.map((quarter) => (
            <div className="contract-quarters__row" key={quarter.quarterKey}>
              <span className="contract-quarters__key">{quarter.quarterKey}</span>
              <span className="contract-quarters__metric">
                <span className="contract-quarters__metric-label">Contracted</span>
                <span className="contract-quarters__metric-value num contract-quarters__metric-value--contracted">
                  {formatMoney(quarter.contractedValue)}
                </span>
              </span>
              <span className="contract-quarters__metric">
                <span className="contract-quarters__metric-label">Pipeline</span>
                <span className="contract-quarters__metric-value num contract-quarters__metric-value--pipeline">
                  {formatMoney(quarter.pipelineValue)}
                </span>
              </span>
              <span className="contract-quarters__metric">
                <span className="contract-quarters__metric-label">Baseline</span>
                <span className="contract-quarters__metric-value num">
                  {formatPct(quarter.baselineFraction)}
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default ContractSummary;
