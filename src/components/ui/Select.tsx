import type { ChangeEvent } from 'react';
import './ui.css';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  value: string;
  onChange: (next: string) => void;
  options: SelectOption[];
  ariaLabel?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
}

export function Select({
  value,
  onChange,
  options,
  ariaLabel,
  size = 'md',
  disabled = false,
}: SelectProps) {
  const handleChange = (e: ChangeEvent<HTMLSelectElement>) => {
    onChange(e.target.value);
  };

  return (
    <select
      className={'ui-select' + (size !== 'md' ? ` ui-select--${size}` : '')}
      value={value}
      aria-label={ariaLabel}
      disabled={disabled}
      onChange={handleChange}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

export default Select;
