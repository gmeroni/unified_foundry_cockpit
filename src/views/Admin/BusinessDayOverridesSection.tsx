import { useMemo, useState } from 'react';
import { Badge, Button, useToast } from '../../components/ui';
import { useStore } from '../../state/store';
import { useData } from '../../state/hooks';
import { businessDaysInMonth } from '../../engine';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export default function BusinessDayOverridesSection() {
  const overrides = useData().businessDayOverrides;
  const setBusinessDayOverride = useStore((s) => s.setBusinessDayOverride);
  const toast = useToast();

  const [month, setMonth] = useState('');
  const [days, setDays] = useState('');

  const sorted = useMemo(
    () => [...overrides].sort((a, b) => a.monthKey.localeCompare(b.monthKey)),
    [overrides],
  );

  const onAdd = () => {
    if (!MONTH_RE.test(month)) {
      toast.show('Pick a valid month (YYYY-MM).', 'warn');
      return;
    }
    const n = Number(days);
    if (!Number.isInteger(n) || n < 0 || n > 31) {
      toast.show('Business days must be a whole number 0–31.', 'warn');
      return;
    }
    setBusinessDayOverride(month, n);
    setMonth('');
    setDays('');
  };

  return (
    <section className="admin-card" aria-labelledby="admin-bdo-title">
      <div className="admin-card__head">
        <h3 className="admin-card__title" id="admin-bdo-title">
          Business-day overrides
        </h3>
        <p className="admin-card__hint">
          Override the computed Mon–Fri count for a month (holidays, shutdowns). The default is shown
          for reference; leave a month unset to use it.
        </p>
      </div>

      {sorted.length === 0 ? (
        <p className="admin-empty">No overrides — every month uses its computed Mon–Fri count.</p>
      ) : (
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col" className="admin-table__num">
                Override days
              </th>
              <th scope="col" className="admin-table__num">
                Computed default
              </th>
              <th scope="col" style={{ textAlign: 'right' }}>
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((o) => {
              const computed = businessDaysInMonth(o.monthKey, []);
              const differs = computed !== o.businessDays;
              return (
                <tr key={o.monthKey}>
                  <td>{o.monthKey}</td>
                  <td className="admin-table__num">
                    {differs ? (
                      <Badge tone="warn">{o.businessDays}</Badge>
                    ) : (
                      o.businessDays
                    )}
                  </td>
                  <td className="admin-table__num">{computed}</td>
                  <td>
                    <div className="admin-table__actions">
                      <Button
                        size="sm"
                        variant="danger"
                        aria-label={`Remove override for ${o.monthKey}`}
                        onClick={() => setBusinessDayOverride(o.monthKey, null)}
                      >
                        Remove
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="admin-addrow">
        <div className="admin-field">
          <label className="admin-field__label" htmlFor="admin-bdo-month">
            Month
          </label>
          <input
            id="admin-bdo-month"
            className="admin-input admin-input--month"
            type="month"
            aria-label="Override month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </div>
        <div className="admin-field">
          <label className="admin-field__label" htmlFor="admin-bdo-days">
            Business days
          </label>
          <input
            id="admin-bdo-days"
            className="admin-input admin-input--num"
            type="number"
            min={0}
            max={31}
            step={1}
            inputMode="numeric"
            aria-label="Override business days"
            value={days}
            onChange={(e) => setDays(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onAdd();
            }}
          />
        </div>
        {MONTH_RE.test(month) && (
          <span className="admin-field__suffix">
            default {businessDaysInMonth(month, [])} days
          </span>
        )}
        <Button variant="primary" onClick={onAdd}>
          Add override
        </Button>
      </div>
    </section>
  );
}
