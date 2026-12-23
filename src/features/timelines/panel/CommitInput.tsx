'use client';

// A text or number input that commits on Enter or blur and reverts on Escape.
// UNCONTROLLED, keyed by the stored value: when the store value changes (a
// remote edit, a refused commit) the input remounts showing it, so the field
// never shows something the board does not hold. `commit` returns false to say
// "refused": the input snaps back to the stored value.

import type { InputHTMLAttributes } from 'react';

export interface CommitInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'onChange' | 'defaultValue' | 'value'
> {
  value: string;
  commit(v: string): boolean | void;
  label: string;
}

export function CommitInput({ value, commit, label, className, ...rest }: CommitInputProps) {
  return (
    <input
      key={value}
      className={`tl-cell-input${className ? ` ${className}` : ''}`}
      defaultValue={value}
      aria-label={label}
      autoComplete="off"
      spellCheck={false}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.preventDefault();
          e.currentTarget.value = value;
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim();
        if (next === value) return;
        if (commit(next) === false) e.currentTarget.value = value;
      }}
      {...rest}
    />
  );
}
