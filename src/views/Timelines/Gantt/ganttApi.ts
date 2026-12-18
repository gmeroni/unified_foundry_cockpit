/**
 * The Gantt pane's imperative surface, handed to the board frame through
 * `apiRef` so the toolbar's Today, Go to date, Fit and zoom buttons can drive
 * a pane they do not render (ui-wave-brief: GanttPane contract).
 *
 * IMPERATIVE ON PURPOSE. Each of these is a moment ("scroll there now"), not a
 * state: kept in ViewPrefs it would need clearing and would replay on every
 * render. Zoom and fit still end in `setPrefs`, so the result is a preference
 * like any other and the scroll memory keys on it.
 */

import type { IsoDate } from '@/domain/timelines';

export interface GanttApi {
  /** Smooth-scroll so today sits at 30% of the visible time area. */
  scrollToToday(): void;
  /** Smooth-scroll to a date at 30% and show a temporary marker for 3 seconds. */
  goToDate(iso: IsoDate): void;
  /** Pick the scale and zoom that fit the board's span into the pane (writes prefs). */
  fit(): void;
  /** One ×1.4 step, keeping the date under the visible centre in place (writes prefs). */
  zoomIn(): void;
  zoomOut(): void;
}

/**
 * A tiny external store: one value, subscribers, no React state. The pane uses
 * two (the tooltip target and the active bar) so hovering a bar re-renders the
 * tooltip and the arrow layer only, never the 500 rows.
 */
export interface Cell<T> {
  get(): T;
  set(next: T): void;
  subscribe(listener: () => void): () => void;
}

export function createCell<T>(initial: T): Cell<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      if (Object.is(next, value)) return;
      value = next;
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** What the shared tooltip is showing: a bar and the element it anchors to. */
export interface TipTarget {
  rowId: string;
  el: HTMLElement;
}
