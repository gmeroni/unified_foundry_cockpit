/**
 * Small DOM reads the Gantt's handlers share, each guarded so a missing API
 * (jsdom, an older engine) degrades to the plain behaviour instead of
 * throwing: no animation, instant scroll, fixed-position tooltip.
 */

import type { ScrollFrame } from './axis';

export function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    );
  } catch {
    return false;
  }
}

export function supportsAnchorPositioning(): boolean {
  try {
    return (
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('anchor-name: --a')
    );
  } catch {
    return false;
  }
}

/** The scroller geometry the axis maths needs (axis.ts ScrollFrame). */
export function frameOf(scroller: HTMLElement, pane: HTMLElement, tableWidth: number): ScrollFrame {
  const sr = scroller.getBoundingClientRect();
  const pr = pane.getBoundingClientRect();
  return {
    paneStart: pr.left - sr.left - scroller.clientLeft + scroller.scrollLeft,
    tableWidth,
    viewWidth: Math.max(1, scroller.clientWidth - tableWidth),
  };
}

export function scrollToLeft(scroller: HTMLElement, left: number, smooth: boolean): void {
  if (smooth && !prefersReducedMotion() && typeof scroller.scrollTo === 'function') {
    scroller.scrollTo({ left, behavior: 'smooth' });
  } else {
    scroller.scrollLeft = left;
  }
}

export function barSelector(rowId: string): string {
  const id =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(rowId)
      : rowId.replace(/["\\]/g, '\\$&');
  return `[data-bar-id="${id}"]`;
}

/** The bar element an event happened in, if any. */
export function barOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>('[data-bar-id]') : null;
}

export function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.matches('input, textarea, select');
}
