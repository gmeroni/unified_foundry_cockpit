// The third member of the field family. Shares `.ui-field`'s boundary, its
// disabled skin and its focus treatment; see ui.css.
//
// IT STAYS A NATIVE <select>. A listbox drawn in div soup has to re-implement
// typeahead, the mobile wheel, and the OS's own accessibility affordances, and
// this app's selects are short lists of flat strings — nothing the native
// control does badly. The QuarterPicker is the one place that needed grouping,
// a grid and an activedescendant highlight, and it is its own component for
// exactly that reason.

import type { ChangeEvent } from 'react';

export interface SelectOption {
  value: string;
  label: string;
  /** Native tooltip shown on hover of this option (and, when selected, the control). */
  title?: string;
}

export interface SelectProps {
  value: string;
  onChange: (next: string) => void;
  options: SelectOption[];
  ariaLabel?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  /**
   * The current choice is not acceptable.
   *
   * `aria-invalid` and nothing else, matching Field: the attribute is what a
   * screen reader reads and what ui.css selects on, so a parallel `is-error`
   * class would be the same fact twice. A select has no message slot of its
   * own — when one is needed the caller owns the `.ui-field-help--error`
   * sibling, because only the caller knows what is wrong.
   */
  invalid?: boolean;
  /** Native tooltip for the control itself; defaults to the selected option's title. */
  title?: string;
}

export function Select({
  value,
  onChange,
  options,
  ariaLabel,
  size = 'md',
  disabled = false,
  invalid = false,
  title,
}: SelectProps) {
  const handleChange = (e: ChangeEvent<HTMLSelectElement>) => {
    onChange(e.target.value);
  };

  const controlTitle = title ?? options.find((o) => o.value === value)?.title;

  return (
    <select
      className={'ui-select' + (size !== 'md' ? ` ui-select--${size}` : '')}
      value={value}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      title={controlTitle}
      disabled={disabled}
      onChange={handleChange}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value} title={opt.title}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

export default Select;
