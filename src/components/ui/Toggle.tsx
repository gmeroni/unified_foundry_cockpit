import type { KeyboardEvent, ReactNode } from 'react';
import './ui.css';

export interface ToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
}

/** Accessible switch: role="switch", keyboard-activatable via Enter/Space. */
export function Toggle({ checked, onChange, label, disabled = false }: ToggleProps) {
  const activate = () => {
    if (disabled) return;
    onChange(!checked);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      activate();
    }
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={'ui-toggle' + (checked ? ' ui-toggle--on' : '')}
      onClick={activate}
      onKeyDown={handleKeyDown}
    >
      <span className="ui-toggle__track" aria-hidden="true">
        <span className="ui-toggle__thumb" />
      </span>
      {label != null && <span className="ui-toggle__label">{label}</span>}
    </button>
  );
}

export default Toggle;
