'use client';

/**
 * A text date field in the person's format plus a calendar popover
 * (design.md section 6.3).
 *
 * THE TEXT FIELD IS THE EDITOR; THE CALENDAR IS A SHORTCUT. Typing parses with
 * the engine's parseDateInput (six formats, Italian and English month names). A
 * wrong text or a weekend is refused here, with the section 11.7 sentence under
 * the field, announced, and the typed text stays until Esc. Only a valid date (or
 * empty = no date) reaches `onCommit`, so the store never sees a text it must
 * argue with. Other refusals (end before start, a container) come from the
 * store's own reply to `onCommit`'s caller.
 *
 * A MINIMUM GUIDES THE CALENDAR, NOT THE TEXT (RQ-0014). An End field passes
 * `min` = its row's Start: the calendar greys every day before it like a weekend
 * (aria-disabled, `is-off`) and refuses a click, Enter, Space or "Today" on one
 * with `minMessage`. Typed text is NOT checked against `min` here: it still goes
 * to the store, whose end-before-start rule stays the single source. Where the
 * calendar opens is `initialFocus` (calendarMath.ts): the value when it is not
 * below `min`, else `openAt`, else `min`, else today.
 *
 * `defaultOpen` mounts the field with the calendar already open: a pointer start
 * from a grid cell (RQ-0010). The field still takes focus first, so it is the
 * calendar's opener and Esc hands focus back to it.
 */

import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { IsoDate } from '@/domain/timelines';
import { announce } from '@/lib/announce';
import { CalendarIcon } from '@/components/ui';
import { formatDate, isWorkingDay, parseDateInput, toDay } from '@/features/timelines/engine';
import type { DateFormat } from '@/features/timelines/engine';
import {
  addDays,
  addMonths,
  initialFocus,
  isoOf,
  monthCells,
  monthTitle,
  partsOf,
} from './calendarMath';
import { Popup } from './Popup';

export interface DateInputProps {
  value: IsoDate | null;
  onCommit(v: IsoDate | null): void;
  format: DateFormat;
  mask: number;
  label: string;
  disabled?: boolean;
  id?: string;
  autoFocus?: boolean;
  /** Mount with the calendar open (only seeds the initial state). */
  defaultOpen?: boolean;
  /** Message to show under the field from the caller (a store refusal). */
  error?: string | null;
  /**
   * Text to open with instead of the stored date: the key typed on a table cell
   * (type-to-replace, design.md section 5.5). The caret goes after it, nothing
   * is selected, and the calendar stays closed. Null opens on the stored date.
   */
  initialText?: string | null;
  /** Earliest day the calendar lets the person choose (inclusive). Typed text is not checked. */
  min?: IsoDate | null;
  /** The sentence for a calendar pick before `min`. */
  minMessage?: string;
  /** Where the calendar opens when `value` is empty or below `min`. */
  openAt?: IsoDate | null;
}

const EXAMPLE: IsoDate = '2026-05-12';
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function DateInput({
  value,
  onCommit,
  format,
  mask,
  label,
  disabled = false,
  id,
  autoFocus = false,
  defaultOpen = false,
  error = null,
  initialText = null,
  min = null,
  minMessage,
  openAt = null,
}: DateInputProps) {
  const shown = formatDate(value, format);
  const [draft, setDraft] = useState<string | null>(initialText);
  const [message, setMessage] = useState<string | null>(null);
  const [calOpen, setCalOpen] = useState(defaultOpen);
  const [calAnchor, setCalAnchor] = useState<HTMLButtonElement | null>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const autoId = useId();
  const fieldId = id ?? autoId;
  const msgId = `${fieldId}-msg`;
  const text = draft ?? shown;
  const problem = message ?? error;

  if (disabled) return <span className="tl-date-text">{shown}</span>;

  const refuse = (m: string): void => {
    setMessage(m);
    announce(m);
  };

  /** Parse and commit the typed text. Returns false when refused (text stays). */
  const commitText = (raw: string): boolean => {
    const parsed = parseDateInput(raw, format);
    if (parsed === null) {
      refuse(`Enter a date like ${formatDate(EXAMPLE, format)}.`);
      return false;
    }
    if (parsed !== '' && !isWorkingDay(toDay(parsed), mask)) {
      refuse('Saturdays and Sundays cannot be selected.');
      return false;
    }
    setMessage(null);
    setDraft(null);
    onCommit(parsed === '' ? null : parsed);
    return true;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      commitText(text);
    } else if (e.key === 'Escape') {
      setDraft(null);
      setMessage(null);
    } else if (e.key === 'ArrowDown' && e.altKey) {
      e.preventDefault();
      setCalOpen(true);
    }
  };

  return (
    <span ref={wrap} className="tl-date">
      <input
        id={fieldId}
        className="ui-field ui-field--sm tl-date__input focus-ring-field"
        type="text"
        inputMode="text"
        autoComplete="off"
        spellCheck={false}
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus={autoFocus}
        aria-label={label}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? msgId : undefined}
        placeholder={formatDate(EXAMPLE, format)}
        value={text}
        onFocus={(e) => {
          if (!autoFocus) return;
          const el = e.currentTarget;
          if (initialText === null) el.select();
          else el.setSelectionRange(el.value.length, el.value.length);
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          setMessage(null);
        }}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          const next = e.relatedTarget;
          if (next instanceof Node && wrap.current?.contains(next)) return;
          if (calOpen) return;
          if (draft !== null && draft !== shown) commitText(draft);
        }}
      />
      <button
        ref={setCalAnchor}
        type="button"
        className="tl-date__btn focus-ring-inset"
        aria-label={`Choose ${label.toLowerCase()}`}
        aria-haspopup="dialog"
        aria-expanded={calOpen}
        onClick={() => setCalOpen((o) => !o)}
      >
        <CalendarIcon size={14} />
      </button>
      {problem ? (
        <span id={msgId} role="alert" className="tl-date__msg">
          {problem}
        </span>
      ) : null}
      {calOpen && calAnchor ? (
        <Calendar
          anchor={calAnchor}
          label={label}
          value={value}
          mask={mask}
          min={min}
          minMessage={minMessage ?? `Choose ${formatDate(min, format)} or later.`}
          openAt={openAt}
          onPick={(iso) => {
            setCalOpen(false);
            setDraft(null);
            setMessage(null);
            onCommit(iso);
          }}
          onRefuse={refuse}
          onClose={() => setCalOpen(false)}
        />
      ) : null}
    </span>
  );
}

interface CalendarProps {
  anchor: HTMLElement;
  label: string;
  value: IsoDate | null;
  mask: number;
  min: IsoDate | null;
  minMessage: string;
  openAt: IsoDate | null;
  onPick(iso: IsoDate | null): void;
  onRefuse(message: string): void;
  onClose(): void;
}

function todayLocal(): IsoDate {
  const n = new Date();
  return isoOf(n.getFullYear(), n.getMonth(), n.getDate());
}

function Calendar({
  anchor,
  label,
  value,
  mask,
  min,
  minMessage,
  openAt,
  onPick,
  onRefuse,
  onClose,
}: CalendarProps) {
  const today = todayLocal();
  const [focus, setFocus] = useState<IsoDate>(() => initialFocus(value, min, openAt, today));
  const beforeMin = (iso: IsoDate): boolean => min !== null && iso < min;
  const gridRef = useRef<HTMLDivElement>(null);
  const { y, m0 } = partsOf(focus);
  const cells = monthCells(y, m0);

  // FOCUS ENTERS THE GRID AFTER THE POPUP IS SHOWN. The day button's autoFocus
  // fires at commit, before Popup's layout effect calls showPopover(), so in a
  // real browser it lands on a hidden element and is lost (jsdom has no popover
  // and never showed this). One frame later the roving day is visible.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      gridRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const moveTo = (iso: IsoDate): void => {
    setFocus(iso);
    // Focus follows after the grid re-renders with the new roving cell.
    requestAnimationFrame(() => {
      gridRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    });
  };

  const choose = (iso: IsoDate): void => {
    // The minimum first: every greyed day before it gives the same sentence.
    if (beforeMin(iso)) {
      onRefuse(minMessage);
      return;
    }
    if (!isWorkingDay(toDay(iso), mask)) {
      onRefuse('Saturdays and Sundays cannot be selected.');
      return;
    }
    onPick(iso);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    let next: IsoDate | null = null;
    switch (e.key) {
      case 'ArrowLeft':
        next = addDays(focus, -1);
        break;
      case 'ArrowRight':
        next = addDays(focus, 1);
        break;
      case 'ArrowUp':
        next = addDays(focus, -7);
        break;
      case 'ArrowDown':
        next = addDays(focus, 7);
        break;
      case 'PageUp':
        next = addMonths(focus, e.shiftKey ? -12 : -1);
        break;
      case 'PageDown':
        next = addMonths(focus, e.shiftKey ? 12 : 1);
        break;
      case 'Home':
        next = addDays(focus, -(((cells.indexOf(focus) % 7) + 7) % 7));
        break;
      case 'End':
        next = addDays(focus, 6 - (((cells.indexOf(focus) % 7) + 7) % 7));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        choose(focus);
        return;
      default:
        return;
    }
    e.preventDefault();
    moveTo(next);
  };

  return (
    <Popup
      anchor={anchor}
      onClose={onClose}
      role="dialog"
      label={`Choose ${label.toLowerCase()}`}
      className="tl-cal"
      width={296}
    >
      <div className="tl-cal__head">
        <button
          type="button"
          className="tl-cal__nav focus-ring-inset"
          aria-label="Previous month"
          onClick={() => setFocus(addMonths(focus, -1))}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path
              d="M10 3.5L5.5 8 10 12.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <span className="tl-cal__title" aria-live="polite">
          {monthTitle(y, m0)}
        </span>
        <button
          type="button"
          className="tl-cal__nav focus-ring-inset"
          aria-label="Next month"
          onClick={() => setFocus(addMonths(focus, 1))}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path
              d="M6 3.5L10.5 8 6 12.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      {/* The grid routes arrow keys for its day buttons. */}
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus */}
      <div
        ref={gridRef}
        role="grid"
        aria-label={monthTitle(y, m0)}
        className="tl-cal__grid"
        onKeyDown={onKeyDown}
      >
        <div role="row" className="tl-cal__row">
          {WEEKDAYS.map((d) => (
            <span key={d} role="columnheader" className="tl-cal__dow">
              {d}
            </span>
          ))}
        </div>
        {Array.from({ length: 6 }, (_, r) => (
          <div key={r} role="row" className="tl-cal__row">
            {cells.slice(r * 7, r * 7 + 7).map((iso) => {
              const p = partsOf(iso);
              const weekend = !isWorkingDay(toDay(iso), mask);
              const early = beforeMin(iso);
              const off = weekend || early;
              const outside = p.m0 !== m0;
              return (
                <span key={iso} role="gridcell" aria-selected={iso === value}>
                  <button
                    type="button"
                    tabIndex={iso === focus ? 0 : -1}
                    // eslint-disable-next-line jsx-a11y/no-autofocus
                    autoFocus={iso === focus}
                    aria-disabled={off ? true : undefined}
                    aria-label={`${p.d} ${monthTitle(p.y, p.m0)}${weekend ? ', not a working day' : ''}${early ? ', before the start date' : ''}`}
                    className={
                      'tl-cal__day focus-ring-inset' +
                      (iso === value ? ' is-chosen' : '') +
                      (iso === today ? ' is-today' : '') +
                      (off ? ' is-off' : '') +
                      (outside ? ' is-outside' : '')
                    }
                    onClick={() => choose(iso)}
                  >
                    {p.d}
                  </button>
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <div className="tl-cal__foot">
        <button
          type="button"
          className="tl-cal__link focus-ring-inset"
          onClick={() => choose(today)}
        >
          Today
        </button>
        <button
          type="button"
          className="tl-cal__link focus-ring-inset"
          onClick={() => onPick(null)}
        >
          Clear
        </button>
      </div>
    </Popup>
  );
}
