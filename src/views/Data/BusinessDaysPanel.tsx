// Business Days admin panel: shows the real Mon-Fri count per quarter month
// next to the effective count (after any override), and lets the override
// be set or cleared. Used for man-day cost only — capacity/demand roll-ups
// are driven by allocations/estimates, not this calendar.

import { useEffect, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { MonthKey } from '../../domain/types';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import { businessDaysInMonth, monthLabel } from '../../engine/index';
import { Button, ChevronIcon } from '../../components/ui';

function MonthRow({ month }: { month: MonthKey }) {
  const overrides = useData().businessDayOverrides;
  const setBusinessDayOverride = useStore((s) => s.setBusinessDayOverride);
  const override = overrides.find((o) => o.monthKey === month);
  const real = businessDaysInMonth(month, []);
  const effective = businessDaysInMonth(month, overrides);

  const [draft, setDraft] = useState(override ? String(override.businessDays) : '');

  useEffect(() => {
    setDraft(override ? String(override.businessDays) : '');
  }, [override]);

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      setDraft(override ? String(override.businessDays) : '');
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 0) {
      setBusinessDayOverride(month, parsed);
    } else {
      setDraft(override ? String(override.businessDays) : '');
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
  };

  const overridden = override != null;

  return (
    <li className={'data-row' + (overridden ? ' data-row--override' : '')}>
      <span className="data-row__name">{monthLabel(month)}</span>
      <span className="data-row__stat">
        Real <strong className="num">{real}</strong>
        <ChevronIcon dir="right" size={11} />
        <strong className={'num' + (overridden ? ' data-row__stat-value--active' : '')}>
          {effective}
        </strong>
      </span>
      <input
        className="data-input data-input--num"
        type="number"
        min={0}
        placeholder="override"
        value={draft}
        onChange={(e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={handleKeyDown}
        aria-label={`Business day override for ${monthLabel(month)}`}
      />
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setBusinessDayOverride(month, null)}
        disabled={!override}
      >
        Clear
      </Button>
    </li>
  );
}

export function BusinessDaysPanel() {
  // Every month in the estimate horizon (Q3 + any added quarters), so business-day
  // overrides can be set for the months that actually drive man-day cost.
  const months = [...useData().estimateMonths].sort();

  return (
    <section className="card glass data-panel">
      <h2 className="data-panel__heading">Business Days</h2>
      <p className="data-panel__hint">
        An override wins over the computed Mon&ndash;Fri count. Used for man-day
        cost only.
      </p>
      <ul className="data-list">
        {months.map((m) => (
          <MonthRow key={m} month={m} />
        ))}
      </ul>
    </section>
  );
}

export default BusinessDaysPanel;
