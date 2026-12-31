/**
 * Which row-model entries a large board renders, and the gaps that stand in for
 * the rest. Pure; `useRowWindow` drives it from the board's scroller.
 *
 * WHY A BOARD WINDOWS AT ALL (docs/audits/2026-12-performance-audit.md). Both
 * panes rendered every entry, about 65 DOM nodes per row across the table and the
 * Gantt. A 550-row board measured 35,777 nodes; at 4x CPU it blocked the main
 * thread for 12 s on load, a row click took 776 ms, and scrolling ran at about
 * 4 fps, all of it paint, prepaint and layerize over boxes nobody could see.
 *
 * THE GEOMETRY DOES NOT CHANGE. Each pane still lays its entries out in normal
 * flow, at `entry.height`, inside a body that is `model.totalHeight` tall. A
 * skipped run of entries becomes ONE spacer of exactly their summed height, so
 * every rendered row sits at its `entry.top`, the two panes stay row-for-row,
 * and anything that reads geometry off the model (the row drag's drop line, the
 * Gantt's arrows, scroll-to-row) is unaffected.
 *
 * PINNED ENTRIES RENDER WHEREVER THEY ARE. The focused row, the one being
 * edited, the roving tab stop: focus and an open editor must never lose their
 * element because the user scrolled away. A pinned entry outside the window gets
 * its own spacers on either side, so it stays at its `top` too.
 *
 * SMALL BOARDS ARE UNTOUCHED. Below `WINDOW_MIN` entries there is no window and
 * both panes render everything, exactly as before; so does print (every row must
 * reach the page) and any layout with no measurable viewport (jsdom).
 */

import type { Entry } from './rowModel';

/** Boards with fewer entries than this render every entry. */
export const WINDOW_MIN = 120;
/** Extra pixels rendered above and below the viewport. */
export const OVERSCAN_PX = 800;
/** Re-window once the viewport comes this close to the rendered edge. */
export const MARGIN_PX = 240;

/** An inclusive range of entry indices. */
export interface RowWindow {
  start: number;
  end: number;
}

/** First index whose box ends below `y`, clamped to the entries. */
function indexAt(entries: readonly Entry[], y: number): number {
  let lo = 0;
  let hi = entries.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const e = entries[mid];
    if (e.top + e.height <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The entries covering `[top, bottom]` (body pixels), or null when every entry should render. */
export function windowFor(
  entries: readonly Entry[],
  top: number,
  bottom: number,
  overscan = OVERSCAN_PX,
): RowWindow | null {
  if (entries.length < WINDOW_MIN || bottom <= top) return null;
  return {
    start: indexAt(entries, Math.max(0, top - overscan)),
    end: indexAt(entries, bottom + overscan),
  };
}

/** Does `win` still cover the viewport with `margin` to spare? */
export function covers(
  entries: readonly Entry[],
  win: RowWindow,
  top: number,
  bottom: number,
  margin = MARGIN_PX,
): boolean {
  const first = entries[win.start];
  const last = entries[win.end];
  if (first === undefined || last === undefined) return false;
  const coveredTop = win.start === 0 ? -Infinity : first.top;
  const coveredBottom = win.end === entries.length - 1 ? Infinity : last.top + last.height;
  return coveredTop <= Math.max(0, top - margin) && coveredBottom >= bottom + margin;
}

/** The smallest window holding both. */
export function union(a: RowWindow, b: RowWindow): RowWindow {
  return { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) };
}

export type PlanItem =
  | { kind: 'entry'; index: number }
  | { kind: 'gap'; key: string; height: number };

/**
 * What a pane renders, in order: entries, with a gap wherever a run is skipped.
 *
 * `win` null means every entry. `pinned` holds entry indices to render even
 * outside the window; out-of-range and duplicate indices are ignored. No
 * trailing gap: each pane's body already has the model's total height.
 */
export function renderPlan(
  entries: readonly Entry[],
  win: RowWindow | null,
  pinned: Iterable<number> = [],
): PlanItem[] {
  if (win === null) return entries.map((_, index) => ({ kind: 'entry', index }));
  const shown = new Set<number>();
  const start = Math.max(0, win.start);
  const end = Math.min(entries.length - 1, win.end);
  for (let i = start; i <= end; i += 1) shown.add(i);
  for (const i of pinned) if (i >= 0 && i < entries.length) shown.add(i);
  const order = [...shown].sort((a, b) => a - b);
  const plan: PlanItem[] = [];
  let at = 0;
  for (const index of order) {
    const e = entries[index];
    if (e.top > at) plan.push({ kind: 'gap', key: `gap:${e.key}`, height: e.top - at });
    plan.push({ kind: 'entry', index });
    at = e.top + e.height;
  }
  return plan;
}
