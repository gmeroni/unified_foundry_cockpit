// Scalable quarter picker: prev/next steppers flanking a dropdown grouped by
// year. Replaces the old segmented button row, which didn't scale past a
// handful of quarters — this stays compact across a full multi-year horizon.

import { useMemo, type ChangeEvent } from 'react';
import './QuarterSelect.css';

export interface QuarterSelectProps {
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

export function QuarterSelect({ value, options, onChange, ariaLabel = 'Quarter' }: QuarterSelectProps) {
  const index = options.indexOf(value);
  const hasPrev = index > 0;
  const hasNext = index >= 0 && index < options.length - 1;

  // Group the options by year so a long list reads as year sections.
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

  const handleChange = (e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value);

  return (
    <div className="quarter-select" role="group" aria-label={ariaLabel}>
      <button
        type="button"
        className="quarter-select__step"
        aria-label="Previous quarter"
        disabled={!hasPrev}
        onClick={() => hasPrev && onChange(options[index - 1])}
      >
        ‹
      </button>
      <select
        className="ui-select quarter-select__menu"
        value={value}
        aria-label={ariaLabel}
        onChange={handleChange}
      >
        {groups.map(([year, keys]) => (
          <optgroup key={year} label={String(year)}>
            {keys.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <button
        type="button"
        className="quarter-select__step"
        aria-label="Next quarter"
        disabled={!hasNext}
        onClick={() => hasNext && onChange(options[index + 1])}
      >
        ›
      </button>
    </div>
  );
}

export default QuarterSelect;
