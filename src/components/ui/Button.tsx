// The app's one button.
//
// FOUR REGISTERS, NAMED THE WAY THE SPECIFICATION NAMES THEM. Stripe Apps'
// Button publishes `primary | secondary | destructive`; `ghost` is this app's
// extension for a control inside a dense row, and `icon` / `destructive-ghost`
// are intensity variations rather than registers. ui.css carries the visual
// argument for each, including why destructive is OUTLINED and not filled.
//
// THE OLD NAMES ARE ALIASES, IN ONE TABLE, AND THAT IS A STAGED RENAME RATHER
// THAN A SYNONYM. `subtle`, `danger` and `danger-ghost` were the names before
// this port. Twenty of the twenty-six call sites live under src/features/demand/,
// which an unmerged branch owns, so renaming them at the call site would be a
// merge conflict in a directory this change was told not to enter. The table
// below is the only place the old names exist — the CSS knows nothing about
// them — so when that branch lands, `git grep` finds every call site and this
// object is deleted in one edit. An alias with no removal plan is drift; this
// one has the plan and the blocking reason written next to it.

import type { ButtonHTMLAttributes, Ref } from 'react';

/** The registers. */
export type ButtonRegister =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'destructive'
  | 'destructive-ghost'
  | 'icon';

/** Pre-port spellings, accepted at the call site and never written to the DOM. */
export type ButtonLegacyVariant = 'subtle' | 'danger' | 'danger-ghost';

export type ButtonVariant = ButtonRegister | ButtonLegacyVariant;
export type ButtonSize = 'sm' | 'md';

const LEGACY: Record<ButtonLegacyVariant, ButtonRegister> = {
  subtle: 'secondary',
  danger: 'destructive',
  'danger-ghost': 'destructive-ghost',
};

function register(variant: ButtonVariant): ButtonRegister {
  return variant in LEGACY ? LEGACY[variant as ButtonLegacyVariant] : (variant as ButtonRegister);
}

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
    `ui-btn--${register(variant)}`,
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
