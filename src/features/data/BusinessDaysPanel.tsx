// 03 · Business days — the calendar the man-day cost is computed against.
//
// ONE EDITOR AND A STRIP, NOT FIFTEEN FORMS. The previous panel drew a form per
// month (label, calendar value, field, Clear, note) — a screen and a half of
// near-identical controls to change the two months that differ. Now the months
// are a read-only strip, grouped by quarter, and one editor works on whichever
// is selected. The strip answers "which months have I touched"; the editor
// answers "what is this month". Nothing else on the panel is repeated.
//
// THE STRIP IS A RADIO GROUP, NOT A ROW OF TOGGLE BUTTONS. Exactly one month is
// selected at any time and the choice is a value (the Select beside it holds the
// same value), which is a radio group's meaning; toggle buttons say "each of
// these is on or off", which is false. Native <input type=radio> sharing a name
// gives the arrow-key movement, the single tab stop and the grouping for free,
// and the chip is the <label>: no keyboard code to get wrong.
//
// A MONTH SET BY HAND IS MARKED IN THREE CHANNELS, never colour alone: the chip's
// weight, a dot, and the accessible name ("…, set by hand"). The strip shows the
// EFFECTIVE days, which is what the bill uses; the calendar count is beside the
// editor as a hint, a value you may read, not a field.
//
// THE CALENDAR COUNT IS A VALUE AND THE OVERRIDE IS A FIELD, side by side, and
// that pairing is the whole point of this panel. The Mon–Fri count is a fact
// about the calendar — nothing you do here changes it — so it is plain text. The
// override is a control, so it keeps its box.
//
// THE QUARTER NOTE IS SHOWN ONCE, for the selected month's quarter, under the
// strip: it is the one place the old panel said which quarter had been touched,
// and the chips now say that themselves (dot + weight), so the note is a caption.
//
// "USE CALENDAR" IS aria-disabled, NOT disabled: it empties the override on
// press, and a disabled button that held focus drops it to <body>. The ControlNote
// under the editor says in words why it is inert. An emptied number box is a no-op
// rather than a clear — only that button removes an override — so blurring an
// emptied field cannot silently discard one.
//
// NO CLOSED QUARTER, AND SO NO READ-ONLY MONTH. The mockup's first three
// months are read-only because its Q2.26 is closed; this app has no closed
// quarter and no way to produce one, so reproducing that state would be a
// control state nothing can reach. Every month is editable.

import { useState } from 'react';
import { useStore } from '@/state/store';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import { Button, Select } from '@/components/ui';
import { Panel, ControlNote } from './Panel';
import type { DataModel, MonthRowModel } from './dataModel';

/** 'Jul' from 'Jul 26'. */
const monthName = (label: string) => label.split(' ')[0];

/** The month the editor opens on: this one if it is in the horizon, else the first. */
function defaultMonth(months: MonthRowModel[]): string | null {
  if (months.length === 0) return null;
  const now = new Date();
  const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return months.find((m) => m.monthKey === key)?.monthKey ?? months[0].monthKey;
}

function MonthEditor({ month }: { month: MonthRowModel }) {
  const setBusinessDayOverride = useStore((s) => s.setBusinessDayOverride);
  const helpId = 'bd-editor-h';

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
        : `Enter a day count of zero or more for ${month.label}, or press Use calendar.`,
    onCommit: (next) => {
      if (next !== null) setBusinessDayOverride(month.monthKey, next);
    },
  });

  return (
    <>
      <div className="dstep">
        <input
          id="bd-days"
          className="ui-field num dstep__f"
          type="number"
          min={0}
          placeholder="—"
          aria-label={`Business days for ${month.label}`}
          aria-describedby={helpId}
          {...inputProps}
        />
      </div>
      <span className="bde__cal">
        Calendar: <b className="num">{month.calendar}</b>
      </span>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          if (month.overridden) setBusinessDayOverride(month.monthKey, null);
        }}
        aria-disabled={!month.overridden}
        aria-describedby={helpId}
      >
        Use calendar
      </Button>
    </>
  );
}

export function BusinessDaysPanel({ model }: { model: DataModel }) {
  const months = model.quarters.flatMap((q) => q.months);
  const [picked, setPicked] = useState<string | null>(() => defaultMonth(months));
  const selected = months.find((m) => m.monthKey === picked) ?? months[0];
  const quarter = selected
    ? model.quarters.find((q) => q.months.some((m) => m.monthKey === selected.monthKey))
    : undefined;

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
      {selected ? (
        <>
          <div className="bdq" role="radiogroup" aria-label="Month">
            {model.quarters.map((q) => (
              <div className="bdq__q" key={q.quarterKey}>
                <span className="bdq__k" aria-hidden="true">
                  {q.quarterKey}
                </span>
                {q.months.map((m) => (
                  <label className="bdq__c" key={m.monthKey}>
                    <input
                      type="radio"
                      name="bd-month"
                      className="bdq__r"
                      value={m.monthKey}
                      checked={m.monthKey === selected.monthKey}
                      onChange={() => setPicked(m.monthKey)}
                      aria-label={`${m.label}, ${m.effective} business days${m.overridden ? ', set by hand' : ''}`}
                    />
                    <span className={`bdq__v${m.overridden ? ' bdq__v--on' : ''}`}>
                      {monthName(m.label)} <span className="num">{m.effective}</span>
                      {m.overridden ? <i className="bdq__d" aria-hidden="true" /> : null}
                    </span>
                  </label>
                ))}
              </div>
            ))}
          </div>
          {quarter ? (
            <p className="bdq__n">
              {quarter.quarterKey} · {quarter.note}
            </p>
          ) : null}

          <div className="bde">
            <div className="bde__f">
              <span className="ui-field-label" aria-hidden="true">
                Month
              </span>
              <Select
                ariaLabel="Month to edit"
                value={selected.monthKey}
                onChange={setPicked}
                options={months.map((m) => ({ value: m.monthKey, label: m.label }))}
              />
            </div>
            <div className="bde__f">
              <label className="ui-field-label" htmlFor="bd-days">
                Business days
              </label>
              <div className="bde__r">
                <MonthEditor key={selected.monthKey} month={selected} />
              </div>
            </div>
          </div>
          <ControlNote off={!selected.overridden} id="bd-editor-h">
            {selected.overridden
              ? selected.delta === 0
                ? `Set by hand to the same ${selected.effective} days the calendar gives.`
                : `Billing ${selected.effective} days, ${Math.abs(selected.delta)} ${selected.delta < 0 ? 'under' : 'over'} the calendar.`
              : 'On the calendar, so there is nothing to reset.'}
          </ControlNote>
        </>
      ) : (
        <ControlNote>No months are on file, so there is no calendar to edit.</ControlNote>
      )}
    </Panel>
  );
}

export default BusinessDaysPanel;
