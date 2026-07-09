import type { ChangeEvent } from 'react';
import './ui.css';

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
