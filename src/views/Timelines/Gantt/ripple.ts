/**
 * Timing for the blast-radius ripple, the Timelines signature move (design.md
 * §1.3): when one date moves other bars, they travel to their new dates in
 * dependency order, one generation after another, each leaving a dashed ghost
 * where it was. Pure numbers here; useRipple.ts plays them.
 *
 * THE STAGGER IS CAPPED, NOT SCALED. Each generation waits 40ms more than the
 * one before, up to depth 10; everything deeper moves with depth 10. So the
 * last bar lands at most 400 + 200 = 600ms after the edit however long the
 * chain, and a short chain is not slowed down to fill a fixed budget.
 */

export const RIPPLE_STEP_MS = 40;
export const RIPPLE_MAX_DEPTH = 10;
export const RIPPLE_MOVE_MS = 200;
export const RIPPLE_EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
export const GHOST_HOLD_MS = 1600;
export const GHOST_FADE_MS = 250;
export const ARROWS_OUT_MS = 80;
export const ARROWS_IN_MS = 120;
/** Esc returns a dragged bar to where it started. */
export const DRAG_RETURN_MS = 150;

/** Delay before a moved bar starts travelling, from its link distance to the edit. */
export function rippleDelay(depth: number): number {
  const d = Number.isFinite(depth) ? Math.max(0, Math.floor(depth)) : 0;
  return Math.min(d, RIPPLE_MAX_DEPTH) * RIPPLE_STEP_MS;
}

export interface RipplePlan {
  items: { id: string; delay: number }[];
  /** When the last bar lands: the arrows fade back in then. */
  total: number;
}

export function ripplePlan(rows: readonly { id: string; depth: number }[]): RipplePlan {
  const items = rows.map((r) => ({ id: r.id, delay: rippleDelay(r.depth) }));
  const last = items.reduce((m, i) => Math.max(m, i.delay), 0);
  return { items, total: items.length > 0 ? last + RIPPLE_MOVE_MS : 0 };
}
