import type { HTMLAttributes } from 'react';
import './ui.css';

export type BadgeTone =
  | 'neutral'
  | 'accent'
  | 'deficit'
  | 'surplus'
  | 'credit'
  | 'debit'
  | 'warn';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

export function Badge({ tone = 'neutral', className, ...rest }: BadgeProps) {
  const classes = [
    'ui-badge',
    tone !== 'neutral' ? `ui-badge--${tone}` : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return <span className={classes} {...rest} />;
}

export default Badge;
