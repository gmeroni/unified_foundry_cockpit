'use client';

/**
 * The window of row-model entries a large board renders (rowWindow.ts has the
 * argument and the rules), driven by the board's one scroller.
 *
 * DERIVED IN RENDER, FROM A STORED VIEWPORT. The window is computed from the
 * model and the last viewport this hook kept, so the render that first receives
 * a 500-row board already renders only its first screen. An effect that set the
 * window after the model arrived let that first commit build every row: at 4x
 * CPU that one commit was a 5 s long task.
 *
 * STATE CHANGES ONLY AT THE EDGES. A scroll is read on the next animation frame
 * and the stored viewport moves only when the window rendered from it no longer
 * covers the real one with MARGIN_PX to spare, so a wheel tick inside the
 * overscan costs no React render.
 *
 * THE SCROLLER IS PASSED AS AN ELEMENT, not a ref, so the listeners attach when
 * it mounts: the board renders its loading state first and the scroller after.
 * Before it mounts the viewport is guessed as the window's height from the top;
 * a scroller that measures 0 tall (jsdom) turns windowing off.
 *
 * ONE WINDOW FOR BOTH PANES. BoardFrame calls this once; the table and the Gantt
 * get the same window, so they render the same entries and stay row-for-row.
 *
 * FROZEN WHILE DRAGGING. A bar or row drag holds elements and auto-scrolls the
 * board; while the store says `dragging`, the stored viewport only grows, so the
 * dragged element is never unmounted under the pointer.
 *
 * PRINT RENDERS EVERYTHING. `beforeprint` drops the window synchronously
 * (flushSync), so the page the browser snapshots has every row; `afterprint`
 * puts it back.
 */

import { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import type { RowModel } from './rowModel';
import { covers, windowFor, WINDOW_MIN, type RowWindow } from './rowWindow';

/** The part of the board's body the window is built around, in px from its top. */
interface Viewport {
  top: number;
  bottom: number;
}

function initialViewport(): Viewport {
  return { top: 0, bottom: typeof window === 'undefined' ? 0 : window.innerHeight };
}

export function useRowWindow(
  scroller: HTMLElement | null,
  model: RowModel,
  dragging: boolean,
): RowWindow | null {
  const [vp, setVp] = useState<Viewport>(initialViewport);
  const [printing, setPrinting] = useState(false);
  const win = useMemo(() => windowFor(model.entries, vp.top, vp.bottom), [model, vp]);

  useEffect(() => {
    const sc = scroller;
    if (!sc) return;
    let raf = 0;
    const measure = (): void => {
      raf = 0;
      const top = sc.scrollTop;
      const bottom = top + sc.clientHeight;
      setVp((cur) => {
        if (sc.clientHeight === 0) return cur.bottom === 0 ? cur : { top: 0, bottom: 0 };
        // A small board has no window to keep current: no render per scroll frame.
        if (model.entries.length < WINDOW_MIN) return cur;
        const shown = windowFor(model.entries, cur.top, cur.bottom);
        if (shown !== null && covers(model.entries, shown, top, bottom)) return cur;
        return dragging
          ? { top: Math.min(cur.top, top), bottom: Math.max(cur.bottom, bottom) }
          : { top, bottom };
      });
    };
    const onScroll = (): void => {
      if (raf === 0) raf = requestAnimationFrame(measure);
    };
    // Once on attach and on every model change: a filter or collapse can leave
    // the stored viewport past the end of a shorter board.
    measure();
    sc.addEventListener('scroll', onScroll, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onScroll);
    ro?.observe(sc);
    return () => {
      sc.removeEventListener('scroll', onScroll);
      ro?.disconnect();
      if (raf !== 0) cancelAnimationFrame(raf);
    };
  }, [scroller, model, dragging]);

  useEffect(() => {
    const before = (): void => flushSync(() => setPrinting(true));
    const after = (): void => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  return printing ? null : win;
}
