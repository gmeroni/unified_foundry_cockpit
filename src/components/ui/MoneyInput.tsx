// MoneyInput — a controlled currency field. Idle, it shows the value formatted
// (€ + thousands separators via formatMoney); focused, it swaps to the raw
// number for easy editing. Commits on blur/Enter, reverts on Escape; Enter and
// Escape keep focus in the field. Typed text is read with src/lib/parseNumber.ts
// (comma or point decimals, either grouping). Unreadable or below-`min` text is
// NOT committed: the field reverts and says why via announce (contract shared
// with src/lib/useCommittedDraft.ts).
// `clearable` lets an empty field commit null (e.g. clear an override).

import { useRef, useState, type KeyboardEvent } from 'react';
import { announce } from '@/components/announce';
import { formatMoney } from '@/lib/format';
import { parseNumber, toDraftText } from '@/lib/parseNumber';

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

const toRaw = (v: number | null): string => (v == null ? '' : toDraftText(v));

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
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => toRaw(value));
  const ref = useRef<HTMLInputElement>(null);

  // Keep the raw draft in sync when the value changes from outside and we are
  // not mid-edit (import, reset, recompute, a 409 adopting the winner). Gated
  // on uncommitted typing, not on focus: Enter commits and keeps focus now, so
  // a focus gate would keep showing a refused amount until the user left. Adjusted during render, not in an
  // effect — the field would otherwise paint the old amount for one frame.
  const rendered = toRaw(value);
  const [lastRendered, setLastRendered] = useState(rendered);
  if (!editing && rendered !== lastRendered) {
    setLastRendered(rendered);
    setDraft(rendered);
  }

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed === '') {
      if (clearable) {
        if (value !== null) onCommit(null);
      } else {
        setDraft(toRaw(value));
      }
      return;
    }
    const parsed = parseNumber(trimmed);
    if (parsed === null) {
      setDraft(toRaw(value));
      announce(`Not saved: "${trimmed}" is not an amount.`);
      return;
    }
    if (parsed < min) {
      setDraft(toRaw(value));
      announce(`Not saved: ${trimmed} is below the minimum of ${toRaw(min)}.`);
      return;
    }
    setDraft(toRaw(parsed));
    if (parsed !== value) onCommit(parsed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return; // IME in progress
    const el = e.currentTarget;
    const reselect = () => requestAnimationFrame(() => el.select());
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      reselect();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditing(false);
      setDraft(toRaw(value));
      reselect();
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
      onChange={(e) => {
        setDraft(e.target.value);
        setEditing(true);
      }}
      onBlur={() => {
        setFocused(false);
        commit();
      }}
      onKeyDown={handleKeyDown}
    />
  );
}

export default MoneyInput;
