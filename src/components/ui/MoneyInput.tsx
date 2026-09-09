// MoneyInput — a controlled currency field. Idle, it shows the value formatted
// (€ + thousands separators via formatMoney); focused, it swaps to the raw
// number for easy editing. Commits on blur/Enter (separators stripped), reverts
// on Escape. `clearable` lets an empty field commit null (e.g. clear an override).

import { useRef, useState, type KeyboardEvent } from 'react';
import { formatMoney } from '@/lib/format';

export interface MoneyInputProps {
  value: number | null;
  onCommit: (next: number | null) => void;
  /** When true an empty field commits null; otherwise it reverts to `value`. */
  clearable?: boolean;
  currency?: string;
  min?: number;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

const toRaw = (v: number | null): string => (v == null ? '' : String(v));

export function MoneyInput({
  value,
  onCommit,
  clearable = false,
  currency,
  min = 0,
  placeholder,
  ariaLabel,
  className,
}: MoneyInputProps) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => toRaw(value));
  const ref = useRef<HTMLInputElement>(null);

  // Keep the raw draft in sync when the value changes from outside and we are
  // not mid-edit (import, reset, recompute). Adjusted during render, not in an
  // effect — the field would otherwise paint the old amount for one frame.
  const rendered = toRaw(value);
  const [lastRendered, setLastRendered] = useState(rendered);
  if (!focused && rendered !== lastRendered) {
    setLastRendered(rendered);
    setDraft(rendered);
  }

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed === '') {
      if (clearable) {
        if (value !== null) onCommit(null);
      } else {
        setDraft(toRaw(value));
      }
      return;
    }
    // Tolerate separators/symbols the formatted display may have introduced.
    const cleaned = trimmed.replace(/[^0-9.-]/g, '');
    const parsed = Number.parseFloat(cleaned);
    if (Number.isNaN(parsed) || parsed < min) {
      setDraft(toRaw(value));
      return;
    }
    setDraft(String(parsed));
    if (parsed !== value) onCommit(parsed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      ref.current?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setDraft(toRaw(value));
      ref.current?.blur();
    }
  };

  const display = focused ? draft : value == null ? '' : formatMoney(value, currency);

  return (
    <input
      ref={ref}
      type="text"
      inputMode="decimal"
      className={className}
      value={display}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={(e) => {
        setFocused(true);
        setDraft(toRaw(value));
        // Select after the raw value has painted so the whole number is picked.
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={handleKeyDown}
    />
  );
}

export default MoneyInput;
