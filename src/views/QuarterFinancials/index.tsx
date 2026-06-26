import { useState } from 'react';
import { useStore } from '../../state/store';
import { useData, useQuarterFinancials } from '../../state/hooks';
import { Button, EmptyState } from '../../components/ui';
import { AddCommitmentForm } from './AddCommitmentForm';
import { CarryoverStrip } from './CarryoverStrip';
import { QuarterRow } from './QuarterRow';
import './QuarterFinancials.css';

/**
 * Quarter Financials — committed vs. actual, variance, and the credit/debit
 * carryover chain across every quarter touched by the engagement.
 */
export default function QuarterFinancials() {
  const data = useData();
  const rows = useQuarterFinancials();
  const setCommitment = useStore((s) => s.setCommitment);
  const [showAdd, setShowAdd] = useState(false);

  const heading = <h2 className="qf__title">Quarter Financials</h2>;

  if (rows.length === 0) {
    return (
      <section className="qf">
        <div className="qf__head">
          {heading}
          <p className="qf__sub">
            Committed vs. actual spend, variance, and carryover by quarter.
          </p>
        </div>
        <EmptyState
          title="No quarters yet"
          description="Quarters appear once you set a commitment here, or estimate project demand in Project Estimation. Set your first commitment below."
          action={
            <AddCommitmentForm
              fiscalConfig={data.fiscalConfig}
              onAdd={(quarterKey, committed) =>
                setCommitment(quarterKey, committed)
              }
            />
          }
        />
      </section>
    );
  }

  return (
    <section className="qf">
      <div className="qf__head">
        {heading}
        <p className="qf__sub">
          Committed vs. actual spend, variance, and carryover by quarter.
        </p>
      </div>

      <CarryoverStrip rows={rows} fiscalConfig={data.fiscalConfig} />

      <div className="qf-toolbar">
        <Button
          size="sm"
          aria-expanded={showAdd}
          onClick={() => setShowAdd((v) => !v)}
        >
          {showAdd ? 'Close' : 'Add commitment'}
        </Button>
      </div>

      {showAdd && (
        <AddCommitmentForm
          fiscalConfig={data.fiscalConfig}
          onAdd={(quarterKey, committed) => {
            setCommitment(quarterKey, committed);
            setShowAdd(false);
          }}
        />
      )}

      <table className="qf-table">
        <thead>
          <tr>
            <th className="qf-col-quarter" scope="col">
              Quarter
            </th>
            <th scope="col">Committed</th>
            <th scope="col">Actual</th>
            <th scope="col">Variance</th>
            <th scope="col">Carry-in</th>
            <th scope="col">Carry-out</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <QuarterRow
              key={row.quarterKey}
              row={row}
              data={data}
              onCommit={(committed) => setCommitment(row.quarterKey, committed)}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}
