// Compact quarter picker for the top nav: a calendar mark + the selected
// quarter, opening a popover of quarters grouped by year. When `disabled` (on
// views the quarter doesn't drive — Contract & SOW, Data) it renders as a quiet,
// non-interactive indicator so the current context still shows.

import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarIcon, ChevronIcon } from './ui';
import './QuarterPicker.css';

export interface QuarterPickerProps {
  value: string;
  /** Ordered quarter keys, chronological (e.g. ['Q1.26', …, 'Q4.28']). */
  options: string[];
  onChange: (q: string) => void;
  /** Non-interactive indicator (still shows the value). */
  disabled?: boolean;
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
  disabled = false,
  ariaLabel = 'Quarter',
}: QuarterPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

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

  if (disabled) {
    return (
      <div className="qpick qpick--static" aria-label={`${ariaLabel} (fixed on this view)`}>
        <span className="qpick__icon" aria-hidden="true">
          <CalendarIcon />
        </span>
        <span className="qpick__value num">{value}</span>
      </div>
    );
  }

  const choose = (q: string) => {
    onChange(q);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div className={'qpick' + (open ? ' is-open' : '')} ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="qpick__trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${ariaLabel}: ${value}`}
        onClick={() => setOpen((o) => !o)}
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
        <div className="qpick__menu" role="listbox" aria-label={ariaLabel}>
          {groups.map(([year, keys]) => (
            <div key={year} className="qpick__group">
              <div className="qpick__group-label">{year}</div>
              <div className="qpick__options">
                {keys.map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="option"
                    aria-selected={key === value}
                    className={'qpick__opt num' + (key === value ? ' is-active' : '')}
                    onClick={() => choose(key)}
                  >
                    {key}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default QuarterPicker;
