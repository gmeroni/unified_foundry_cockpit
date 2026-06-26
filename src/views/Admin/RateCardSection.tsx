import { useStore } from '../../state/store';
import { useData } from '../../state/hooks';
import type { RateCard } from '../../domain/types';

interface RateField {
  key: keyof Pick<RateCard, 'baselinePerDay' | 'flexStandardPerDay' | 'flexPremiumPerDay'>;
  label: string;
  hint: string;
}

const RATE_FIELDS: RateField[] = [
  { key: 'baselinePerDay', label: 'Baseline', hint: 'Baseline class day rate' },
  { key: 'flexStandardPerDay', label: 'Flex — standard', hint: 'Flex (non-premium) day rate' },
  { key: 'flexPremiumPerDay', label: 'Flex — premium', hint: 'Premium-flex profiles bill here' },
];

export default function RateCardSection() {
  const rateCard = useData().rateCard;
  const updateRateCard = useStore((s) => s.updateRateCard);

  return (
    <section className="admin-card" aria-labelledby="admin-rates-title">
      <div className="admin-card__head">
        <h3 className="admin-card__title" id="admin-rates-title">
          Rate card
        </h3>
        <p className="admin-card__hint">
          Day rates drive every cost roll-up. Editing a rate re-prices existing demand immediately.
        </p>
      </div>

      <div className="admin-fields">
        {RATE_FIELDS.map((f) => (
          <div className="admin-field" key={f.key}>
            <label className="admin-field__label" htmlFor={`admin-rate-${f.key}`}>
              {f.label}
            </label>
            <div className="admin-field__control">
              <input
                id={`admin-rate-${f.key}`}
                className="admin-input admin-input--num"
                type="number"
                min={0}
                step={5}
                inputMode="numeric"
                aria-label={`${f.label} per day`}
                value={Number.isFinite(rateCard[f.key]) ? rateCard[f.key] : 0}
                onChange={(e) => {
                  const v = e.target.valueAsNumber;
                  if (Number.isFinite(v) && v >= 0) updateRateCard({ [f.key]: v });
                }}
              />
              <span className="admin-field__suffix">€/day</span>
            </div>
            <span className="admin-field__suffix">{f.hint}</span>
          </div>
        ))}

        <div className="admin-field">
          <label className="admin-field__label" htmlFor="admin-rate-currency">
            Currency
          </label>
          <input
            id="admin-rate-currency"
            className="admin-input"
            type="text"
            maxLength={3}
            aria-label="Currency code"
            value={rateCard.currency}
            onChange={(e) => updateRateCard({ currency: e.target.value.toUpperCase() })}
          />
          <span className="admin-field__suffix">ISO code (display only)</span>
        </div>
      </div>
    </section>
  );
}
