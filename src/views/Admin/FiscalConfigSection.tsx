import { useStore } from '../../state/store';
import { useData } from '../../state/hooks';
import type { FiscalConfig } from '../../domain/types';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const LABEL_SCHEMES: { value: FiscalConfig['fyLabelScheme']; label: string }[] = [
  { value: 'endYear', label: 'End year (FY ends in calendar year)' },
  { value: 'startYear', label: 'Start year (FY named by its first year)' },
];

export default function FiscalConfigSection() {
  const fiscalConfig = useData().fiscalConfig;
  const updateFiscalConfig = useStore((s) => s.updateFiscalConfig);

  return (
    <section className="admin-card" aria-labelledby="admin-fiscal-title">
      <div className="admin-card__head">
        <h3 className="admin-card__title" id="admin-fiscal-title">
          Fiscal configuration
        </h3>
        <p className="admin-card__hint">
          Defines how months roll up into fiscal quarters and how each fiscal year is labelled.
        </p>
      </div>

      <div className="admin-warn" role="alert">
        <span className="admin-warn__icon" aria-hidden="true">
          !
        </span>
        <span>
          Changing the fiscal-year start re-buckets quarters and may move existing commitments into
          different quarters. Review Quarter Financials after changing this.
        </span>
      </div>

      <div className="admin-fields">
        <div className="admin-field">
          <label className="admin-field__label" htmlFor="admin-fy-start">
            Fiscal year starts
          </label>
          <select
            id="admin-fy-start"
            className="admin-select"
            aria-label="Fiscal year start month"
            value={fiscalConfig.fyStartMonth}
            onChange={(e) => updateFiscalConfig({ fyStartMonth: Number(e.target.value) })}
          >
            {MONTH_NAMES.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <div className="admin-field">
          <label className="admin-field__label" htmlFor="admin-fy-scheme">
            Label scheme
          </label>
          <select
            id="admin-fy-scheme"
            className="admin-select"
            aria-label="Fiscal year label scheme"
            value={fiscalConfig.fyLabelScheme}
            onChange={(e) =>
              updateFiscalConfig({
                fyLabelScheme: e.target.value as FiscalConfig['fyLabelScheme'],
              })
            }
          >
            {LABEL_SCHEMES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
}
