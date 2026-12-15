// 03 · Business days — the calendar the man-day cost is computed against.
//
// GROUPED BY QUARTER, BECAUSE THREE MONTHS IS THE ROW. A flat list of
// identical fields hides the one thing a reader is looking for: which quarter
// has been touched. The group label carries the quarter and whether it has
// been.
//
// THE CALENDAR COUNT IS A VALUE AND THE OVERRIDE IS A FIELD, side by side, and
// that pairing is the whole point of this panel. The Mon–Fri count is a fact
// about the calendar — you may read it and copy it, and nothing you do here
// changes it — so it loses its box and keeps full ink. The override is a
// control, so it keeps its box. The previous panel drew them as one line of
// running text ("Real 23 → 23") where neither was identifiable as either.
//
// A QUARTER IS A <fieldset>, NOT A LANDMARK. Three of them as named regions
// would put four more entries in the landmark list for what is one form, and the
// legend is what tells a field named "Override for Aug 2026" which quarter it is
// in. CLEAR IS aria-disabled, NOT disabled: it empties itself on press, and a
// disabled button that held focus drops it to <body>.
//
// NO CLOSED QUARTER, AND SO NO READ-ONLY MONTH. The mockup's first three
// months are read-only because its Q2.26 is closed; this app has no closed
// quarter and no way to produce one, so reproducing that state would be a
// control state nothing can reach. Every month here is editable, and the
// read-only half of the pairing is carried by the calendar value instead.

import { memo } from 'react';
import { useStore } from '@/state/store';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import { Button } from '@/components/ui';
import { Panel, ReadValue, ControlNote } from './Panel';
import type { DataModel, MonthRowModel } from './dataModel';

function MonthCellImpl({ month }: { month: MonthRowModel }) {
  const setBusinessDayOverride = useStore((s) => s.setBusinessDayOverride);
  const id = `bd-${month.monthKey}`;
  const helpId = `${id}-h`;

  // An empty box parses to null, which is a no-op rather than a clear — the
  // Clear button is the only thing that removes an override, so blurring an
  // emptied field cannot silently discard one.
  const { inputProps } = useCommittedDraft<number | null>({
    value: month.override ? month.override.businessDays : null,
    toDraft: (v) => (v === null ? '' : String(v)),
    parse: (d) => {
      const trimmed = d.trim();
      if (trimmed.length === 0) return null;
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    },
    // An emptied box is a no-op, not an error: say nothing for it.
    invalidMessage: (draft) =>
      draft.trim() === ''
        ? ''
        : `Enter a day count of zero or more for ${month.label}, or press Clear.`,
    onCommit: (next) => {
      if (next !== null) setBusinessDayOverride(month.monthKey, next);
    },
  });

  return (
    <div className={`dmonth${month.overridden ? ' dmonth--on' : ''}`}>
      <div className="dmonth__hd">
        <span className="dmonth__m">{month.label}</span>
        <ReadValue label="Calendar" numeric>
          {month.calendar}
        </ReadValue>
      </div>

      <label className="ui-field-label" htmlFor={id}>
        Override<span className="dsr"> for {month.label}</span>
      </label>
      <div className="dstep">
        <input
          id={id}
          className="ui-field num dstep__f"
          type="number"
          min={0}
          placeholder="—"
          aria-describedby={helpId}
          {...inputProps}
        />
        <Button
          variant="secondary"
          size="sm"
          className="dstep__x"
          onClick={() => {
            if (month.overridden) setBusinessDayOverride(month.monthKey, null);
          }}
          aria-disabled={!month.overridden}
          aria-label={`Clear override for ${month.label}`}
          aria-describedby={helpId}
        >
          Clear
        </Button>
      </div>
      <ControlNote off={!month.overridden} id={helpId}>
        {month.overridden
          ? month.delta === 0
            ? `Set by hand to the same ${month.effective} days the calendar gives.`
            : `Billing ${month.effective} days, ${Math.abs(month.delta)} ${month.delta < 0 ? 'under' : 'over'} the calendar.`
          : 'On the calendar, so there is nothing to clear.'}
      </ControlNote>
    </div>
  );
}

/**
 * Memoized on the row model, which the panel rebuilds only when the store
 * actually changes this month's override — `buildDataModel` runs under one
 * `useMemo` and each MonthRowModel is a fresh object per build, so this stops
 * at the identity check rather than at nothing. The win it was written for
 * still holds: a row does not re-render for an unrelated mutation.
 */
const MonthCell = memo(MonthCellImpl);

export function BusinessDaysPanel({ model }: { model: DataModel }) {
  return (
    <Panel
      id="days"
      description={
        <>
          One FTE-month is one person for all the business days in that month, so this calendar is
          what turns staffing into man-days and man-days into money. Override a month when a
          shutdown or a public-holiday run means the Mon&ndash;Fri count is wrong.
        </>
      }
      footnote={model.daysFootnote}
    >
      {model.quarters.map((q) => (
        <fieldset className="dq" key={q.quarterKey}>
          <legend className="dsr">{q.quarterKey} business days</legend>
          <div className="dq__k" aria-hidden="true">
            <b>{q.quarterKey}</b>
            <span>{q.note}</span>
          </div>
          <div className="dq__m">
            {q.months.map((m) => (
              <MonthCell key={m.monthKey} month={m} />
            ))}
          </div>
        </fieldset>
      ))}
    </Panel>
  );
}

export default BusinessDaysPanel;
