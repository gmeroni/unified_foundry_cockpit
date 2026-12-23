'use client';

/**
 * The Gantt's own horizontal scrollbar (RQ-0011, design.md §3.3): a proxy at the
 * foot of the Gantt pane that starts at the splitter and ends at the board's
 * right edge, so the table and the Gantt each have one bar and neither runs
 * under the other. hscroll.ts has the geometry and why it maps 1:1.
 *
 * DECORATION FOR THE POINTER, NOT A STOP, like the table's proxy: `aria-hidden`
 * and `tabIndex={-1}`. Keyboard and assistive tech move the Gantt through
 * Today, Go to date, Fit and bar focus, all of which write the scroller.
 *
 * THE ONE SCROLL LISTENER ON THE BOARD SCROLLER. Everything that moves the
 * Gantt sideways (grab-to-pan and its glide, Today, Go to date, zoom, a focused
 * bar's scroll-into-view, the sideways wheel) writes `scroller.scrollLeft`, so
 * the bar follows the scroller rather than each of those paths. Both listeners
 * are passive and rAF-throttled (a rAF asked for in a scroll event runs in the
 * same frame), hold no React state, and write one `scrollLeft` only when the
 * two differ.
 *
 * ECHOES ARE IGNORED. Each write's own scroll event comes back to the other
 * listener; answering it would drag the bar back under a person's pointer by a
 * frame. A write records the value it left, and the matching event is dropped.
 * When the axis changes (zoom, a wider span) the bar is put back on the
 * scroller in a layout effect, before the clamped bar can report a stale value.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { ganttProxy } from './hscroll';

export interface GanttHScrollProps {
  scroller: RefObject<HTMLDivElement | null>;
  tableWidth: number;
  /** The Gantt pane's width (the axis width). */
  paneWidth: number;
  /** The scroller's client width in px. */
  viewWidth: number;
}

/** Two scrollLefts closer than this are the same position (zoom makes them fractional). */
const SAME = 0.5;

export function GanttHScroll({ scroller, tableWidth, paneWidth, viewWidth }: GanttHScrollProps) {
  const barRef = useRef<HTMLDivElement>(null);
  /** The value the last scroller-to-bar write left on the bar, so its echo is dropped. */
  const wroteBar = useRef<number | null>(null);
  const { width, spacer } = ganttProxy({ clientWidth: viewWidth, tableWidth, paneWidth });

  useEffect(() => {
    const bar = barRef.current;
    const sc = scroller.current;
    if (!bar || !sc) return;
    let wroteSc: number | null = null;
    let toScRaf = 0;
    let toBarRaf = 0;
    const toScroller = (): void => {
      toScRaf = 0;
      if (Math.abs(sc.scrollLeft - bar.scrollLeft) < SAME) return;
      sc.scrollLeft = bar.scrollLeft;
      wroteSc = sc.scrollLeft;
    };
    const toBar = (): void => {
      toBarRaf = 0;
      if (Math.abs(bar.scrollLeft - sc.scrollLeft) < SAME) return;
      bar.scrollLeft = sc.scrollLeft;
      wroteBar.current = bar.scrollLeft;
    };
    const onBar = (): void => {
      const echo = wroteBar.current;
      if (echo !== null && Math.abs(bar.scrollLeft - echo) < SAME) {
        wroteBar.current = null;
        return;
      }
      if (toScRaf === 0) toScRaf = requestAnimationFrame(toScroller);
    };
    const onScroller = (): void => {
      if (wroteSc !== null && Math.abs(sc.scrollLeft - wroteSc) < SAME) {
        wroteSc = null;
        return;
      }
      if (toBarRaf === 0) toBarRaf = requestAnimationFrame(toBar);
    };
    bar.addEventListener('scroll', onBar, { passive: true });
    sc.addEventListener('scroll', onScroller, { passive: true });
    return () => {
      bar.removeEventListener('scroll', onBar);
      sc.removeEventListener('scroll', onScroller);
      if (toScRaf !== 0) cancelAnimationFrame(toScRaf);
      if (toBarRaf !== 0) cancelAnimationFrame(toBarRaf);
    };
  }, [scroller]);

  // A new range: put the bar on the scroller now, and mark the write as an echo.
  useLayoutEffect(() => {
    const bar = barRef.current;
    const sc = scroller.current;
    if (!bar || !sc || Math.abs(bar.scrollLeft - sc.scrollLeft) < SAME) return;
    bar.scrollLeft = sc.scrollLeft;
    wroteBar.current = bar.scrollLeft;
  }, [scroller, width, spacer]);

  return (
    <div
      ref={barRef}
      className="tl-gantt__hscroll"
      aria-hidden="true"
      tabIndex={-1}
      style={{ width }}
    >
      <div className="tl-gantt__hscroll-spacer" style={{ width: spacer }} />
    </div>
  );
}
