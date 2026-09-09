// Rate Card admin panel: edit currency + the rate-card numbers that feed
// cost.ts (baseline pool threshold/rate, legacy + new flex simple/premium rates).

import type { RateConfig } from '@/domain/types';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import type { RateNumericKey } from '@/domain/generated';
import { MoneyInput } from '@/components/ui';
import { useData } from '@/state/hooks';
import { useStore } from '@/state/store';

// The key set comes from db/schema.sql via the generated module, so adding a
// rate column cannot leave this panel (or validation) quietly behind. Only the
// labels and grouping are this file's business.
type NumericKey = RateNumericKey;

type RateField = { key: NumericKey; label: string; unit: string; money?: boolean };

// Grouped so the pooling logic reads in the layout: baseline pool vs flex tiers.
// Money rates format as currency; the threshold is man-days (not money).
const BASELINE_FIELDS: ReadonlyArray<RateField> = [
  { key: 'baselineThresholdMD', label: 'Threshold', unit: 'MD' },
  { key: 'baselineRate', label: 'Rate', unit: '/day', money: true },
];

// Legacy flex rates — bill projects created BEFORE the rate cutoff.
const FLEX_FIELDS: ReadonlyArray<RateField> = [
  { key: 'flexSimpleRate', label: 'Simple', unit: '/day', money: true },
  { key: 'flexPremiumRate', label: 'Premium', unit: '/day', money: true },
];

// New flex rates — bill projects created ON/AFTER the rate cutoff.
const NEW_FLEX_FIELDS: ReadonlyArray<RateField> = [
  { key: 'newFlexSimpleRate', label: 'Simple', unit: '/day', money: true },
  { key: 'newFlexPremiumRate', label: 'Premium', unit: '/day', money: true },
];

interface NumberFieldProps {
  label: string;
  unit: string;
  value: number;
  money?: boolean;
  onCommit: (next: number) => void;
}

function NumberField({ label, unit, value, money, onCommit }: NumberFieldProps) {
  const { inputProps } = useCommittedDraft<number>({
    value,
    toDraft: String,
    parse: (d) => {
      const parsed = Number(d);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    },
    onCommit,
  });

  return (
    <label className="data-field rate-field">
      <span className="data-field__label">{label}</span>
      <span className="rate-field__inputwrap">
        {money ? (
          <MoneyInput
            value={value}
            onCommit={(v) => {
              if (v != null) onCommit(v);
            }}
            ariaLabel={label}
            className="data-input rate-input num"
          />
        ) : (
          <input className="data-input rate-input num" type="number" min={0} {...inputProps} />
        )}
        <span className="rate-field__unit">{unit}</span>
      </span>
    </label>
  );
}

export function RateConfigPanel() {
  const rateConfig = useData().rateConfig;
  const updateRateConfig = useStore((s) => s.updateRateConfig);
  const currency = useCommittedDraft<string>({
    value: rateConfig.currency,
    toDraft: (v) => v,
    parse: (d) => {
      const trimmed = d.trim();
      return trimmed.length > 0 ? trimmed : null;
    },
    onCommit: (next) => updateRateConfig({ currency: next }),
  });

  return (
    <section className="card glass data-panel">
      <h2 className="data-panel__heading">Rate Card</h2>
      <p className="data-panel__hint">
        Man-days within the baseline threshold bill at the baseline rate; the remainder bills at
        each skill&apos;s flex tier (simple or premium).
      </p>
      <div className="rate-card">
        <label className="data-field rate-field rate-field--currency">
          <span className="data-field__label">Currency</span>
          <input className="data-input rate-input" {...currency.inputProps} />
        </label>

        <div className="rate-group">
          <span className="rate-group__title">Baseline pool</span>
          <div className="data-field-grid">
            {BASELINE_FIELDS.map((f) => (
              <NumberField
                key={f.key}
                label={f.label}
                unit={f.unit}
                money={f.money}
                value={rateConfig[f.key]}
                onCommit={(next) => updateRateConfig({ [f.key]: next } as Partial<RateConfig>)}
              />
            ))}
          </div>
        </div>

        <div className="rate-group">
          <span className="rate-group__title">Flex tiers — old projects</span>
          <div className="data-field-grid">
            {FLEX_FIELDS.map((f) => (
              <NumberField
                key={f.key}
                label={f.label}
                unit={f.unit}
                money={f.money}
                value={rateConfig[f.key]}
                onCommit={(next) => updateRateConfig({ [f.key]: next } as Partial<RateConfig>)}
              />
            ))}
          </div>
        </div>

        <div className="rate-group">
          <span className="rate-group__title">Flex tiers — new projects</span>
          <div className="data-field-grid">
            {NEW_FLEX_FIELDS.map((f) => (
              <NumberField
                key={f.key}
                label={f.label}
                unit={f.unit}
                money={f.money}
                value={rateConfig[f.key]}
                onCommit={(next) => updateRateConfig({ [f.key]: next } as Partial<RateConfig>)}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export default RateConfigPanel;
