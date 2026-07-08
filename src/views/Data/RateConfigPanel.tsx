// Rate Card admin panel: edit currency + the four rate-card numbers that
// feed cost.ts (baseline pool threshold/rate, flex simple/premium rates).

import { useEffect, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { RateConfig } from '../../domain/types';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';

type NumericKey = 'baselineThresholdMD' | 'baselineRate' | 'flexSimpleRate' | 'flexPremiumRate';

const NUMERIC_FIELDS: ReadonlyArray<{ key: NumericKey; label: string; unit: string }> = [
  { key: 'baselineThresholdMD', label: 'Baseline threshold', unit: 'MD' },
  { key: 'baselineRate', label: 'Baseline rate', unit: '€/day' },
  { key: 'flexSimpleRate', label: 'Flex rate — simple', unit: '€/day' },
  { key: 'flexPremiumRate', label: 'Flex rate — premium', unit: '€/day' },
];

interface NumberFieldProps {
  label: string;
  unit: string;
  value: number;
  onCommit: (next: number) => void;
}

function NumberField({ label, unit, value, onCommit }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));

  // Re-sync when the underlying value changes from outside (import, reset).
  useEffect(() => setDraft(String(value)), [value]);

  const commit = () => {
    const parsed = Number(draft);
    if (Number.isFinite(parsed) && parsed >= 0) {
      onCommit(parsed);
    } else {
      setDraft(String(value));
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
  };

  return (
    <label className="data-field">
      <span className="data-field__label">
        {label} <span className="data-field__unit">({unit})</span>
      </span>
      <input
        className="data-input"
        type="number"
        min={0}
        value={draft}
        onChange={(e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={handleKeyDown}
      />
    </label>
  );
}

export function RateConfigPanel() {
  const rateConfig = useData().rateConfig;
  const updateRateConfig = useStore((s) => s.updateRateConfig);
  const [currencyDraft, setCurrencyDraft] = useState(rateConfig.currency);

  useEffect(() => setCurrencyDraft(rateConfig.currency), [rateConfig.currency]);

  const commitCurrency = () => {
    const trimmed = currencyDraft.trim();
    if (trimmed.length > 0 && trimmed !== rateConfig.currency) {
      updateRateConfig({ currency: trimmed });
    } else {
      setCurrencyDraft(rateConfig.currency);
    }
  };

  return (
    <section className="card glass data-panel">
      <h2 className="data-panel__heading">Rate Card</h2>
      <p className="data-panel__hint">
        Man-days within the baseline threshold bill at the baseline rate; the
        remainder bills at each skill&apos;s flex tier (simple or premium).
      </p>
      <div className="data-field-grid">
        <label className="data-field">
          <span className="data-field__label">Currency</span>
          <input
            className="data-input"
            value={currencyDraft}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setCurrencyDraft(e.target.value)}
            onBlur={commitCurrency}
            onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </label>
        {NUMERIC_FIELDS.map((f) => (
          <NumberField
            key={f.key}
            label={f.label}
            unit={f.unit}
            value={rateConfig[f.key]}
            onCommit={(next) => updateRateConfig({ [f.key]: next } as Partial<RateConfig>)}
          />
        ))}
      </div>
    </section>
  );
}

export default RateConfigPanel;
