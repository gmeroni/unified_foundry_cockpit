// Contract & SOW view: the contract-value roll-up. Mostly read-only —
// the only mutation surface is the WO override input inside SowTable.
//
// Layout: the portfolio hero (Total = Contracted + Pipeline) with a bottom
// expand control, an inline detail card that opens below it (Work Orders /
// by-quarter breakdown), the by-quarter strip, then the funding breakdown.
// The expand control + hero splits live in ContractSummary.

import './contract.css';
import { ContractSummary } from './ContractSummary';
import { FundingBreakdown } from './FundingBreakdown';

export function Contract() {
  return (
    <div className="contract-view">
      <header className="contract-view__header">
        <h1>Contract &amp; SOW</h1>
        <p className="contract-view__caption">
          Contracted = quarters covered by a Work Order; pipeline = priced but not yet on one, net
          of descoped scope. Expand the card to drill in.
        </p>
      </header>

      <ContractSummary />

      <FundingBreakdown />
    </div>
  );
}

export default Contract;
