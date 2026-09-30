// Business Days admin panel: shows the real Mon-Fri count per quarter month
// next to the effective count (after any override), and lets the override
// be set or cleared. Used for man-day cost only — capacity/demand roll-ups
// are driven by allocations/estimates, not this calendar.

import { memo, useMemo } from 'react';
import type { BusinessDayOverride, MonthKey } from '@/domain/types';
import { useData } from '@/state/hooks';
import { useStore } from '@/state/store';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import { businessDaysInMonth, monthLabel } from '@/engine';
import { Button, ChevronIcon } from '@/components/ui';

// A stable "no overrides" reference for the REAL (unoverridden) Mon-Fri count
// — reused across every row/render instead of a fresh `[]` literal, which
// would otherwise be new args into businessDaysInMonth's Date math every time.
const NO_OVERRIDES: ReadonlyArray<BusinessDayOverride> = [];

interface MonthRowProps {
  month: MonthKey;
  /** This month's own override, if any — resolved once by the panel (see the
   * `overrideByMonth` lookup below) rather than each row re-scanning the full
   * overrides array, and passed down as JUST the slice this row needs so
   * editing one month's override doesn't change another month's row's props. */
  override: BusinessDayOverride | undefined;
}

function MonthRowImpl({ month, override }: MonthRowProps) {
  const setBusinessDayOverride = useStore((s) => s.setBusinessDayOverride);
  const real = useMemo(() => businessDaysInMonth(month, NO_OVERRIDES), [month]);
  // Same rule businessDaysInMonth applies (override wins, else the real
  // count) — inlined since the panel already resolved `override` for us.
  const effective = override ? override.businessDays : real;

  // null override renders as an empty box; an empty box parses back to null,
  // which is a no-op rather than a clear (the Clear button does that).
  const { inputProps } = useCommittedDraft<number | null>({
    value: override ? override.businessDays : null,
    toDraft: (v) => (v === null ? '' : String(v)),
    parse: (d) => {
      const trimmed = d.trim();
      if (trimmed.length === 0) return null;
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    },
    onCommit: (next) => {
      if (next !== null) setBusinessDayOverride(month, next);
    },
  });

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
        {...inputProps}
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

/**
 * Memoized: `month` is a primitive and `override` is now just the one
 * BusinessDayOverride object relevant to this row (or undefined) — both
 * shallow-stable across a store mutation that doesn't touch THIS month's
 * override (see `touch()` in state/store.ts, which preserves untouched
 * fields' references). So a row only re-renders when its own override
 * actually changes, not on every unrelated mutation anywhere in the app.
 */
const MonthRow = memo(MonthRowImpl);

export function BusinessDaysPanel() {
  // Hoisted here (was previously read inside every MonthRow, one whole-AppState
  // subscription per row) so there's a single subscription for the panel and
  // each row gets only the slice of data it needs as props.
  const data = useData();

  // Every month in the estimate horizon (Q3 + any added quarters), so business-day
  // overrides can be set for the months that actually drive man-day cost.
  const months = useMemo(() => [...data.estimateMonths].sort(), [data.estimateMonths]);

  // Resolved once per panel render (O(months + overrides)) instead of once
  // per row (O(overrides) each) — and lets each row receive just its own
  // override rather than the whole array, for row-level memoization.
  const overrideByMonth = useMemo(() => {
    const m = new Map<MonthKey, BusinessDayOverride>();
    for (const o of data.businessDayOverrides) m.set(o.monthKey, o);
    return m;
  }, [data.businessDayOverrides]);

  return (
    <section className="card panel data-panel">
      <h2 className="data-panel__heading">Business Days</h2>
      <p className="data-panel__hint">
        An override wins over the computed Mon&ndash;Fri count. Used for man-day cost only.
      </p>
      <ul className="data-list">
        {months.map((m) => (
          <MonthRow key={m} month={m} override={overrideByMonth.get(m)} />
        ))}
      </ul>
    </section>
  );
}

export default BusinessDaysPanel;
