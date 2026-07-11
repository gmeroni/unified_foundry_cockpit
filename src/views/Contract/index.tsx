// Contract & SOW view: the contract-value roll-up. Mostly read-only —
// the only mutation surface is the WO override input inside SowTable.
//
// Layout: portfolio summary (hero + by-quarter) on top; then the Work Orders
// and Pipeline panels SIDE BY SIDE (two blocks, they share the horizontal
// space); then the funding breakdown full width.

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

      <div className="contract-view__pair">
        <SowTable />
        <PipelinePanel />
      </div>

      <FundingBreakdown />
    </div>
  );
}

export default Contract;
