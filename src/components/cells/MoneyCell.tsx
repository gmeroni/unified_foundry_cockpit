import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatMoney } from '../../lib/format';
import './cells.css';

export interface MoneyCellProps {
  value: number;
  onCommit: (n: number) => void;
  disabled?: boolean;
}

/** Parse to a valid >= 0 number, or null if invalid. */
function parseMoney(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (!/^\d*\.?\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || Number.isNaN(n)) return null;
  if (n < 0) return null;
  return n;
}

/**
 * Shows a formatted euro value when blurred; edits as a raw number.
 * Commits a number >= 0.
 */
export function MoneyCell({
  value,
  onCommit,
  disabled = false,
}: MoneyCellProps) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const commit = () => {
    const parsed = parseMoney(draft);
    if (parsed === null) {
      setDraft(String(value));
      return;
    }
    if (parsed !== value) onCommit(parsed);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      ref.current?.blur();
    } else if (e.key === 'Escape') {
      setDraft(String(value));
      ref.current?.blur();
    }
  };

  const invalid = focused && draft.trim() !== '' && parseMoney(draft) === null;
  const display = focused ? draft : formatMoney(value);

  return (
    <input
      ref={ref}
      type="text"
      inputMode="decimal"
      className={
        'cell-input cell-money' + (invalid ? ' cell-input--invalid' : '')
      }
      value={display}
      disabled={disabled}
      aria-invalid={invalid || undefined}
      onFocus={() => {
        setFocused(true);
        setDraft(String(value));
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        commit();
        setFocused(false);
      }}
      onKeyDown={onKeyDown}
    />
  );
}

export default MoneyCell;
