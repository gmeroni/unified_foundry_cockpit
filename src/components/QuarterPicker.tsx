// Quarter picker for the top nav: a calendar mark + the selected quarter,
// opening a popover of quarters grouped by year.
//
// IT IS THE BAR'S ONE FILLED INDIGO PILL, which is an IA statement rather than
// a paint job. Stripi allows exactly one filled pill per band; this is the only
// control up here that rewrites every figure on the page, and AppShell renders
// it only inside the quarter-scoped cluster — so the bar's single focal mark
// appears on the three views the quarter drives and nowhere else.
//
// THE `disabled` PROP IS GONE AND SO IS THE STATIC INDICATOR IT RENDERED. It
// drew a dashed, greyed pill on Contract & SOW and Data, which is a control
// saying "I am here and I refuse you" — and it was not refusing anybody, it was
// irrelevant there. A dashed outline is also the one border treatment in this
// system that means nothing, and it sat in the chrome of half the product.
// Absent beats disabled whenever the answer is "this view has no quarter".

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { CalendarIcon, ChevronIcon } from './ui';

export interface QuarterPickerProps {
  value: string;
  /** Ordered quarter keys, chronological (e.g. ['Q1.26', …, 'Q4.28']). */
  options: string[];
  onChange: (q: string) => void;
  ariaLabel?: string;
}

/** 'Q3.26' -> { q: 3, year: 2026 }; null if not a quarter key. */
function parseQuarterKey(key: string): { q: number; year: number } | null {
  const m = /^Q([1-4])\.(\d{2})$/.exec(key);
  if (!m) return null;
  return { q: Number(m[1]), year: 2000 + Number(m[2]) };
}

export function QuarterPicker({
  value,
  options,
  onChange,
  ariaLabel = 'Quarter',
}: QuarterPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const baseId = useId();

  const groups = useMemo(() => {
    const byYear = new Map<number, string[]>();
    for (const key of options) {
      const year = parseQuarterKey(key)?.year ?? 0;
      const arr = byYear.get(year) ?? [];
      arr.push(key);
      byYear.set(year, arr);
    }
    return [...byYear.entries()].sort((a, b) => a[0] - b[0]);
  }, [options]);

  // Keyboard order, DERIVED FROM THE GROUPS rather than from `options`. They are
  // the same list today because `options` arrives chronological, but reading it
  // straight from what is rendered means ArrowDown can never disagree with what
  // is on screen — the failure that would be invisible to anyone using a mouse.
  const flat = useMemo(() => groups.flatMap(([, keys]) => keys), [groups]);

  // Which option the highlight is on. This is `aria-activedescendant`, NOT
  // focus: focus stays on the popover itself, so there is one tab stop for the
  // whole list instead of one per quarter. The list spans several years, so
  // tabbing through it was the previous behaviour and it was the defect.
  const [activeIndex, setActiveIndex] = useState(0);
  const optionId = (i: number) => `${baseId}-opt-${i}`;

  // Opening starts on the SELECTED quarter, not the first one — the list can
  // span years either side of it, and arrowing should begin from where you are.
  //
  // SET IN THE EVENT, NOT IN AN EFFECT. Opening is something the user did, so
  // the highlight is part of handling that event; an effect that watches `open`
  // and calls setActiveIndex is a second render pass for a value already known
  // at click time, and `react-hooks/set-state-in-effect` rejects it.
  const openMenu = () => {
    const at = flat.indexOf(value);
    setActiveIndex(at >= 0 ? at : 0);
    setOpen(true);
  };

  // The effect that remains touches only the DOM — focus is an external system,
  // which is what effects are for. Without it the arrow keys reach the document
  // and scroll the page behind the popover.
  useEffect(() => {
    if (!open) return;
    menuRef.current?.focus();
  }, [open]);

  // Keep the highlight visible: the popover scrolls, and a highlight that is
  // only an ARIA attribute does not bring itself into view the way focus does.
  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
    // optionId is derived from baseId, which is stable for this instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex, baseId]);

  // Close on outside click / Escape; return focus to the trigger on Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = (q: string) => {
    onChange(q);
    setOpen(false);
    triggerRef.current?.focus();
  };

  /**
   * Listbox keys. Arrow/Home/End CLAMP rather than wrap: the list is
   * chronological and can run to several years, so wrapping from Q4.28 to Q1.26
   * is a jump across the whole range from a key that reads like a nudge. Home
   * and End are the deliberate way to reach the ends.
   */
  const onMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const last = flat.length - 1;
    const move = (to: number) => {
      e.preventDefault(); // otherwise the page scrolls under the popover
      setActiveIndex(Math.max(0, Math.min(last, to)));
    };
    switch (e.key) {
      case 'ArrowDown':
        return move(activeIndex + 1);
      case 'ArrowUp':
        return move(activeIndex - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(last);
      case 'Enter':
      case ' ':
        // Space would scroll the page, and neither key should reach the trigger
        // underneath and re-toggle the popover that is closing.
        e.preventDefault();
        if (flat[activeIndex] !== undefined) choose(flat[activeIndex]);
        return;
      default:
        return; // Escape and outside clicks are handled by the effect above
    }
  };

  return (
    <div
      className={'qpick' + (open ? ' is-open' : '')}
      ref={rootRef}
      // Tab (or any focus move) out of the picker closes it. A null
      // relatedTarget (window blur) is left alone.
      onBlur={(e) => {
        const next = e.relatedTarget;
        if (open && next instanceof Node && !rootRef.current?.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="qpick__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${baseId}-menu` : undefined}
        aria-label={`${ariaLabel}: ${value}`}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(e) => {
          // Open on the keys the listbox pattern opens on, landing on the
          // selected quarter. Without this the only way in is Enter/Space,
          // which is a click, and ArrowDown just scrolls the page.
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        <span className="qpick__icon" aria-hidden="true">
          <CalendarIcon />
        </span>
        <span className="qpick__value num">{value}</span>
        <span className="qpick__caret" aria-hidden="true">
          <ChevronIcon dir={open ? 'up' : 'down'} size={12} />
        </span>
      </button>

      {open && (
        <div
          id={`${baseId}-menu`}
          ref={menuRef}
          className="qpick__menu"
          role="listbox"
          aria-label={ariaLabel}
          // -1, not 0: this is focused programmatically on open and must not
          // become a second tab stop next to the trigger.
          tabIndex={-1}
          aria-activedescendant={optionId(activeIndex)}
          onKeyDown={onMenuKeyDown}
        >
          {groups.map(([year, keys]) => (
            <div key={year} className="qpick__group">
              <div className="qpick__group-label">{year}</div>
              <div className="qpick__options">
                {keys.map((key) => {
                  const i = flat.indexOf(key);
                  return (
                    <button
                      key={key}
                      id={optionId(i)}
                      type="button"
                      role="option"
                      aria-selected={key === value}
                      // THE FIX for "Tab stopped once per quarter": every option
                      // is out of the tab order, and the popover holds the one
                      // tab stop. `is-current` is the highlight (activedescendant)
                      // and `is-active` stays the SELECTED quarter — they are
                      // different things and on a long list they are rarely the
                      // same row.
                      tabIndex={-1}
                      className={
                        'qpick__opt num' +
                        (key === value ? ' is-active' : '') +
                        (i === activeIndex ? ' is-current' : '')
                      }
                      onClick={() => choose(key)}
                      onMouseEnter={() => setActiveIndex(i)}
                    >
                      {key}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default QuarterPicker;
