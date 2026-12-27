/**
 * The person's column order, for the board grid and the Portfolio band alike: pure
 * helpers over a `ColumnLayout`, the pair the prefs store (what is off, and the order).
 *
 * TURNING A COLUMN ON OR OFF NEVER MOVES ANOTHER ONE. A column switched on goes to the
 * end of the shown ones (the right edge of the grid or band); one switched off leaves the
 * rest where they were. Before this every surface followed the catalogue, so turning on
 * Owner after End slid Owner in front of End and everything right of it jumped: the
 * reported "columns change order when I add or remove one". The person moves a column
 * from the Columns menu (drag, or Alt+Up / Alt+Down), never by toggling it.
 *
 * THE STORED ORDER IS FORGIVING. `order` may be empty (catalogue order: a record written
 * before ordering existed, or the defaults), may miss columns (they follow in catalogue
 * order, so a column added in a release lands last) and may name columns this surface
 * does not offer (kept at the end, so a viewer who cannot see DevOps does not erase where
 * a cockpit reader put it). Every write stores the whole normalised list, so the next
 * read is exact and an empty order keeps meaning "never arranged".
 */

import type { ColumnKey } from '@/features/timelines/state';

export interface ColumnLayout {
  /** The columns that are off. May name columns the surface does not offer. */
  hidden: readonly ColumnKey[];
  /** The person's order; [] is catalogue order. */
  order: readonly ColumnKey[];
}

export interface StoredLayout {
  hidden: ColumnKey[];
  order: ColumnKey[];
}

/** `keys` (the surface's columns, in catalogue order) arranged by `order`. */
export function orderedKeys(keys: readonly ColumnKey[], order: readonly ColumnKey[]): ColumnKey[] {
  const offered = new Set(keys);
  const seen = new Set<ColumnKey>();
  const out: ColumnKey[] = [];
  for (const k of order) {
    if (offered.has(k) && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  for (const k of keys) if (!seen.has(k)) out.push(k);
  return out;
}

/** The shown columns of `keys`, left to right. */
export function shownKeys(keys: readonly ColumnKey[], layout: ColumnLayout): ColumnKey[] {
  const off = new Set(layout.hidden);
  return orderedKeys(keys, layout.order).filter((k) => !off.has(k));
}

/** Order entries `keys` does not offer, deduplicated, in their stored order. */
function extras(keys: readonly ColumnKey[], order: readonly ColumnKey[]): ColumnKey[] {
  const offered = new Set(keys);
  return [...new Set(order)].filter((k) => !offered.has(k));
}

/** The full order to store: `shown`, then the hidden ones where they were, then extras. */
function compose(
  keys: readonly ColumnKey[],
  layout: ColumnLayout,
  shown: readonly ColumnKey[],
  off: ReadonlySet<ColumnKey>,
): ColumnKey[] {
  const rest = orderedKeys(keys, layout.order).filter((k) => off.has(k));
  return [...shown, ...rest, ...extras(keys, layout.order)];
}

/**
 * Switch `key` on or off. On, it leaves the hidden list and becomes the LAST shown
 * column; off, it joins the hidden list. No other shown column moves either way.
 */
export function setShown(
  keys: readonly ColumnKey[],
  layout: ColumnLayout,
  key: ColumnKey,
  on: boolean,
): StoredLayout {
  const off = new Set(layout.hidden);
  const wasShown = keys.includes(key) && !off.has(key);
  if (on === wasShown) {
    return {
      hidden: [...layout.hidden],
      order: compose(keys, layout, shownKeys(keys, layout), off),
    };
  }
  if (!on) {
    const shown = shownKeys(keys, layout).filter((k) => k !== key);
    off.add(key);
    return { hidden: [...off], order: compose(keys, layout, shown, off) };
  }
  const shown = [...shownKeys(keys, layout), key];
  off.delete(key);
  return { hidden: [...off], order: compose(keys, layout, shown, off) };
}

/**
 * Move the shown column `key` to `index` among the shown columns (0 = first, clamped).
 * Null when `key` is not shown or the order would not change.
 */
export function moveShown(
  keys: readonly ColumnKey[],
  layout: ColumnLayout,
  key: ColumnKey,
  index: number,
): StoredLayout | null {
  const shown = shownKeys(keys, layout);
  const from = shown.indexOf(key);
  if (from < 0) return null;
  const to = Math.max(0, Math.min(shown.length - 1, index));
  if (to === from) return null;
  const next = shown.filter((k) => k !== key);
  next.splice(to, 0, key);
  return {
    hidden: [...layout.hidden],
    order: compose(keys, layout, next, new Set(layout.hidden)),
  };
}

/** Same shown columns in the same order: what "Show default columns" compares. */
export function sameShown(keys: readonly ColumnKey[], a: ColumnLayout, b: ColumnLayout): boolean {
  const x = shownKeys(keys, a);
  const y = shownKeys(keys, b);
  return x.length === y.length && x.every((k, i) => k === y[i]);
}
