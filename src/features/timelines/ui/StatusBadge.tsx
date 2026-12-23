'use client';

/**
 * A status as word plus shape: the icon and the word carry it (design.md
 * section 6.7). `auto` prefixes "Auto · " for a container whose status is
 * computed; `late` adds the flag and the word "Late" in the late ink.
 *
 * `hue` IS OPT-IN AND TOUCHES THE ICON ONLY (RQ-0006). The board table passes
 * it when the person colours by status: the icon is wrapped in
 * `.tl-status__icon[data-hue]`, which table.css points at the status token. The
 * word stays in body ink, so colour is never the only signal and the text's
 * contrast does not move. Without `hue` the markup is exactly what it was.
 */

import { TL_STATUS_LABEL } from '@/domain/timelines';
import type { TlStatus } from '@/domain/timelines';
import type { StatusHueKey } from '@/features/timelines/engine';

export function StatusIcon({ status, size = 14 }: { status: TlStatus; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    'aria-hidden': true,
    focusable: false,
  } as const;
  switch (status) {
    case 'not-started':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case 'in-progress':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 2.5a5.5 5.5 0 0 0 0 11z" fill="currentColor" />
        </svg>
      );
    case 'done':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6.25" fill="currentColor" />
          <path
            d="M5.2 8.2l2 2 3.6-4"
            fill="none"
            stroke="var(--c-surface)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'on-hold':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M6.5 5.8v4.4M9.5 5.8v4.4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function FlagIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M4 14V2.5M4 3h8l-1.8 3L12 9H4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface StatusBadgeProps {
  status: TlStatus;
  late?: boolean;
  auto?: boolean;
  size?: 'sm' | 'md';
  /** Split layout: Late is the flag alone (text hidden visually), the Auto prefix is hidden text. */
  compact?: boolean;
  /** Colour the icon (only) with this status hue; omit for the monochrome badge. */
  hue?: StatusHueKey;
}

export function StatusBadge({
  status,
  late = false,
  auto = false,
  size = 'sm',
  compact = false,
  hue,
}: StatusBadgeProps) {
  // EVERY PART IN THE TITLE, so a truncated or icon-only badge still tells the whole story on hover.
  const title = [auto ? 'Auto' : null, TL_STATUS_LABEL[status], late ? 'Late' : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <span className={`tl-status tl-status--${size}`}>
      {hue ? (
        <span className="tl-status__icon" data-hue={hue}>
          <StatusIcon status={status} />
        </span>
      ) : (
        <StatusIcon status={status} />
      )}
      <span className="tl-status__word" title={title}>
        {auto ? <span className={compact ? 'tl-sr' : 'tl-status__auto'}>Auto · </span> : null}
        {TL_STATUS_LABEL[status]}
      </span>
      {late ? (
        <span className="tl-status__late" title={compact ? title : undefined}>
          <FlagIcon />
          <span className={compact ? 'tl-sr' : undefined}>Late</span>
        </span>
      ) : null}
    </span>
  );
}
