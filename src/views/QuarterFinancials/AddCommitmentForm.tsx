import { useState, type FormEvent } from 'react';
import type { FiscalConfig } from '../../domain/types';
import { quarterKeyOf, quarterLabel } from '../../engine';
import { Button } from '../../components/ui';

export interface AddCommitmentFormProps {
  fiscalConfig: FiscalConfig;
  /** Receives the resolved quarter anchor and the committed euro amount. */
  onAdd: (quarterKey: string, committed: number) => void;
}

/** 'YYYY-MM' or empty. */
function isMonthKey(v: string): boolean {
  return /^\d{4}-\d{2}$/.test(v);
}

/**
 * Pick any month → mapped to its fiscal quarter via the engine → set a
 * commitment. This is enough for a brand-new app to create its first quarter.
 */
export function AddCommitmentForm({ fiscalConfig, onAdd }: AddCommitmentFormProps) {
  const [month, setMonth] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  const resolvedQuarter =
    month && isMonthKey(month) ? quarterKeyOf(month, fiscalConfig) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!isMonthKey(month)) {
      setError('Pick a month.');
      return;
    }
    const n = Number(amount);
    if (!amount.trim() || !Number.isFinite(n) || n <= 0) {
      setError('Enter a commitment greater than 0.');
      return;
    }
    setError(null);
    onAdd(quarterKeyOf(month, fiscalConfig), n);
    setMonth('');
    setAmount('');
  };

  return (
    <form className="qf-addform" onSubmit={submit}>
      <div className="qf-field">
        <label className="qf-field__label" htmlFor="qf-add-month">
          Quarter (pick a month)
        </label>
        <input
          id="qf-add-month"
          className="qf-input"
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          aria-label="Quarter month"
        />
      </div>
      <div className="qf-field">
        <label className="qf-field__label" htmlFor="qf-add-amount">
          Committed (€)
        </label>
        <input
          id="qf-add-amount"
          className="qf-input"
          type="number"
          min="0"
          step="1000"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-label="Committed amount"
        />
      </div>
      <Button type="submit" variant="primary">
        Add commitment
      </Button>
      {resolvedQuarter && (
        <p className="qf-addform__hint">
          Maps to {quarterLabel(resolvedQuarter, fiscalConfig)}
        </p>
      )}
      {error && (
        <p className="qf-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export default AddCommitmentForm;
