import type { ButtonHTMLAttributes, Ref } from 'react';

export type ButtonVariant = 'primary' | 'ghost' | 'danger' | 'danger-ghost' | 'subtle' | 'icon';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * The underlying `<button>`.
   *
   * SPELLED OUT rather than inherited, because `ButtonHTMLAttributes` does not
   * include `ref` — so without this line `<Button ref={…}>` is a type error and
   * the spread below would not carry it either. A popover trigger has to be able
   * to take focus back when its menu closes, which means somebody has to hold
   * the element. React 19, so no `forwardRef` wrapper is needed.
   */
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  ...rest
}: ButtonProps) {
  const classes = [
    'ui-btn',
    `ui-btn--${variant}`,
    size !== 'md' ? `ui-btn--${size}` : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return <button type={type} className={classes} {...rest} />;
}

export default Button;
