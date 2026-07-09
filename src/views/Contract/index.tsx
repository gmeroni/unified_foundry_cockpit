// Contract & SOW view: the contract-value roll-up. Mostly read-only —
// the only mutation surface is the WO override input inside SowTable.

import './contract.css';
import { ContractSummary } from './ContractSummary';
import { FundingBreakdown } from './FundingBreakdown';
import { PipelinePanel } from './PipelinePanel';
import { SowTable } from './SowTable';

export function Contract() {
  return (
    <div className="contract-view">
      <header className="contract-view__header">
        <h1>Contract &amp; SOW</h1>
        <p className="contract-view__caption">
          Contracted = quarters covered by a Work Order; pipeline = priced but not yet on one, net of
          descoped scope.
        </p>
      </header>

      <ContractSummary />
      <SowTable />
      <FundingBreakdown />
      <PipelinePanel />
    </div>
  );
}

export default Contract;
