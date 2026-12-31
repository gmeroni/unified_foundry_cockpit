// The app's one button.
//
// FOUR REGISTERS, NAMED THE WAY THE SPECIFICATION NAMES THEM. Stripe Apps'
// Button publishes `primary | secondary | destructive`; `ghost` is this app's
// extension for a control inside a dense row, and `icon` / `destructive-ghost`
// are intensity variations rather than registers. ui.css carries the visual
// argument for each, including why destructive is OUTLINED and not filled.
//
// THE PRE-PORT NAMES (`subtle`, `danger`, `danger-ghost`) ARE GONE: every call site
// says `secondary`, `destructive` or `destructive-ghost`, and the alias table
// that staged the rename was deleted with the last of them.

import type { ButtonHTMLAttributes, Ref } from 'react';

/** The registers. */
export type ButtonRegister =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'destructive'
  | 'destructive-ghost'
  | 'icon';

export type ButtonVariant = ButtonRegister;
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * The action this button started is still running.
   *
   * IT DISABLES THE BUTTON AS WELL AS MARKING IT. A pending control that can
   * still be clicked is how one save becomes three, and Stripe's own `pending`
   * prop is documented as "disables and shows progress" — one prop, both
   * effects, so a caller cannot get half of it.
   *
   * IT DOES NOT CHANGE THE COLOUR, and ui.css has the measurement that decided
   * that: the board's pending skin resolves to the same value as this app's
   * dark hover, so a pending button and a hovered one would be the same button.
   * The spinner and the label carry it instead.
   */
  loading?: boolean;
  /**
   * The last attempt failed and the button is the retry.
   *
   * AN INVENTION — no Stripe register corresponds to it, and nothing in the app
   * passes it yet. See ui.css for why it exists and what it is drawn as.
   */
  invalid?: boolean;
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
  loading = false,
  invalid = false,
  className,
  type = 'button',
  disabled,
  children,
  ...rest
}: ButtonProps) {
  const classes = [
    'ui-btn',
    `ui-btn--${variant}`,
    size !== 'md' ? `ui-btn--${size}` : '',
    loading ? 'is-loading' : '',
    invalid ? 'is-error' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled ?? loading}
      // `aria-busy` rather than swapping the label for "Loading…": the label is
      // what tells a screen-reader user which of four buttons is working, and
      // replacing it loses that. The spinner is aria-hidden for the same
      // reason — it says nothing the busy state does not.
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="ui-spinner" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export default Button;
