// Banner: a statement that stays on screen until the condition clears.
//
// NOT A TOAST, AND THE DIFFERENCE IS WHETHER IT FADES. A toast is a record of
// something that has finished — a save. A banner is a condition that is still
// true, so it stays until it stops being true. A warning that disappears is a
// warning nobody read.
//
// FOUR TYPES, THREE OF THEM STRIPE'S. Stripe Apps publishes exactly
// `default | caution | critical` and has no success register. `success` is this
// app's invention and is marked as one here and in ui.css rather than left to
// be discovered: an import that rewrote the dataset has to say so and stay on
// screen, and the toast that would otherwise carry it fades.
//
// THE ROLE FOLLOWS THE TYPE AND IS NOT A PROP. `critical` is an `alert`, which
// interrupts; `caution` is a `status`, which waits its turn; `default` and
// `success` announce nothing at all, because a reader who is told four times
// per screen stops listening. Letting a caller choose would make that a
// per-call-site decision, and the whole point of the type is that it is not.

import type { ReactNode } from 'react';

export type BannerType = 'default' | 'caution' | 'critical' | 'success';

export interface BannerProps {
  type?: BannerType;
  /** The claim. One sentence; it carries the semantic colour. */
  title: ReactNode;
  /** What to do about it, or why it happened. Optional. */
  detail?: ReactNode;
  /**
   * A trailing control.
   *
   * ON THE FIRST LINE, not under the prose: a banner is a sentence with a
   * consequence, and splitting them turns one statement into two blocks.
   * `Not allowed` is the one register that should carry none — offering a
   * button that cannot work is worse than offering nothing.
   */
  action?: ReactNode;
  className?: string;
}

const ROLE: Record<BannerType, 'alert' | 'status' | undefined> = {
  default: undefined,
  success: undefined,
  caution: 'status',
  critical: 'alert',
};

export function Banner({ type = 'default', title, detail, action, className }: BannerProps) {
  const classes = [
    'ui-banner',
    type !== 'default' ? `ui-banner--${type}` : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} role={ROLE[type]}>
      <div className="ui-banner__body">
        <p className="ui-banner__title">{title}</p>
        {detail ? <p className="ui-banner__detail">{detail}</p> : null}
      </div>
      {action ? <div className="ui-banner__action">{action}</div> : null}
    </div>
  );
}

export default Banner;
