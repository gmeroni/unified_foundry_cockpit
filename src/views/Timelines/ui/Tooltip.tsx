'use client';

/**
 * The rich tooltip Timelines uses where a native `title` cannot carry enough:
 * one shared element per surface, opened by its owner for an anchor element
 * and closed by passing `anchor={null}` (design.md §6.2, §4.6).
 *
 * TOP LAYER, `popover="manual"`. The owner decides when it opens (hover delay,
 * focus, Esc), so the browser's light dismiss would only fight it. Where the
 * Popover API is missing the card still renders, fixed-position, and is hidden
 * by `.tl-tip:not([data-open])` when closed.
 *
 * ANCHOR POSITIONING BEHIND @supports, FIXED FALLBACK. With anchor positioning
 * the open anchor gets `data-tl-tip-anchor` (gantt.css gives it
 * `anchor-name: --tl-tip`) and CSS places the card above it, flipping when it
 * would leave the viewport (position-aware-tooltips.md). Without it, the card
 * is placed from the anchor's rect, flipped below within 120px of the top, and
 * its owner closes it on wheel, because a fixed card cannot follow a scroll.
 * The attribute is set with setAttribute so React, which never rendered it,
 * never removes it.
 *
 * aria-hidden. Everything the card says is already in its anchor's accessible
 * name (tooltip.md: hints a reader can afford to miss); hoverable so a pointer
 * can move onto it without it closing (WCAG 1.4.13), via the two callbacks.
 */

import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { supportsAnchorPositioning } from '../Gantt/dom';

export interface TooltipProps {
  anchor: HTMLElement | null;
  children: ReactNode;
  id?: string;
  onPointerEnter?(): void;
  onPointerLeave?(): void;
}

const FLIP_WITHIN = 120;
const GAP = 6;
const EDGE = 8;

function place(tip: HTMLElement, anchor: HTMLElement): void {
  const a = anchor.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  const below = a.top < FLIP_WITHIN;
  const top = below ? a.bottom + GAP : a.top - t.height - GAP;
  const maxLeft = Math.max(EDGE, window.innerWidth - t.width - EDGE);
  tip.style.left = `${Math.round(Math.min(maxLeft, Math.max(EDGE, a.left)))}px`;
  tip.style.top = `${Math.round(Math.max(EDGE, top))}px`;
}

export function Tooltip({ anchor, children, id, onPointerEnter, onPointerLeave }: TooltipProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const tip = ref.current;
    if (!tip || !anchor) return;
    const anchored = supportsAnchorPositioning();
    if (anchored) anchor.setAttribute('data-tl-tip-anchor', '');
    try {
      if (typeof tip.showPopover === 'function' && !tip.matches(':popover-open')) tip.showPopover();
    } catch {
      // Not connected, or the API is partial: the fixed card still shows.
    }
    return () => {
      anchor.removeAttribute('data-tl-tip-anchor');
      try {
        if (typeof tip.hidePopover === 'function' && tip.matches(':popover-open'))
          tip.hidePopover();
      } catch {
        // Already hidden.
      }
    };
  }, [anchor]);

  // Re-place after every render while open: the content may have changed size.
  useLayoutEffect(() => {
    const tip = ref.current;
    if (tip && anchor && !supportsAnchorPositioning()) place(tip, anchor);
  });

  return (
    <div
      ref={ref}
      id={id}
      popover="manual"
      className="tl-tip"
      aria-hidden="true"
      data-open={anchor ? '' : undefined}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      {anchor ? children : null}
    </div>
  );
}
