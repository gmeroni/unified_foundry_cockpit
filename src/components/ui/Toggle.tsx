import type { ReactNode } from 'react';

export interface ToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
}

/** Accessible switch: role="switch", a native button, so Enter and Space activate it with no key handling here. */
export function Toggle({ checked, onChange, label, disabled = false }: ToggleProps) {
  const activate = () => {
    if (disabled) return;
    onChange(!checked);
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={'ui-toggle' + (checked ? ' ui-toggle--on' : '')}
      onClick={activate}
    >
      <span className="ui-toggle__track" aria-hidden="true">
        <span className="ui-toggle__thumb" />
      </span>
      {label != null && <span className="ui-toggle__label">{label}</span>}
    </button>
  );
}

export default Toggle;
