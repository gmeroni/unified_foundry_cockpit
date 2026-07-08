// Contract & SOW view: the contract-value roll-up. Mostly read-only —
// the only mutation surface is the WO override input inside SowTable.

import './contract.css';
import { ContractSummary } from './ContractSummary';
import { FundingBreakdown } from './FundingBreakdown';
import { PipelinePanel } from './PipelinePanel';
import { SowTable } from './SowTable';
import { useData } from '../../state/hooks';

export function Contract() {
  const { rateConfig } = useData();

  return (
    <div className="contract-view">
      <header className="contract-view__header">
        <h1>Contract &amp; SOW</h1>
        <p className="contract-view__caption">
          Contracted = quarters covered by a Work Order; pipeline = priced but not yet on one. Costing
          is the same for both: the first {rateConfig.baselineThresholdMD} MD/quarter of all estimated
          effort bill at the baseline rate (spread proportionally), the rest at flex — a Work Order only
          decides where the cost is attributed.
        </p>
      </header>

      <ContractSummary />

      <div className="contract-view__body">
        <SowTable />
        <FundingBreakdown />
      </div>

      <PipelinePanel />
    </div>
  );
}

export default Contract;
