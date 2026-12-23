'use client';

/**
 * The Gantt's horizontal view: where it opens, what stays fixed when the zoom
 * or the span changes, the scroll memory, and the imperative moves behind
 * GanttApi (Today, Go to date, Fit, zoom).
 *
 * NO SCROLL LISTENER (design.md §3.3, house rule). The memory is written on
 * `scrollend` (one event when a scroll settles), on `visibilitychange` to
 * hidden and on unmount, always reading `scrollLeft` at that moment; it is
 * never sampled per scroll frame.
 *
 * WHAT STAYS FIXED WHEN THE AXIS CHANGES. A zoom button keeps the date at the
 * visible centre; Ctrl+wheel keeps the date under the pointer; Fit and a header
 * click put their span's start at the left edge; Go to date beyond the axis
 * waits for the axis to grow and then lands at 30%. Each of those records an
 * INTENT before writing prefs; the layout effect that sees the new axis
 * applies it before paint. A change with no intent (the toolbar's scale select,
 * a remote edit that widens the span) keeps the visible centre's date fixed,
 * so nothing the person was looking at slides away.
 *
 * OPENING. Once the board is ready: the remembered scrollLeft for this
 * `${view}:${scale}:${zoom}` if there is one; else today at 30% when today is
 * inside the board's dated span; else the span's start at the left edge.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import { announce } from '@/lib/announce';
import type { IsoDate } from '@/domain/timelines';
import { toDay } from '@/features/timelines/engine';
import type { ViewPrefs } from '@/features/timelines/state';
import {
  LAND_FRACTION,
  SCALE_LABEL,
  fitScale,
  scrollKey,
  scrollLeftFor,
  stepZoom,
  xAtFraction,
  xToDayExact,
  zoomForSpan,
} from './axis';
import type { Axis, ZoomTarget } from './axis';
import { frameOf, scrollToLeft } from './dom';
import type { PaneCtx } from './paneModel';

export interface GanttView {
  /** One zoom step, keeping the date at `frac` of the visible pane fixed (0.5: the centre). */
  zoomBy(dir: 1 | -1, frac?: number): void;
  /** A header label click: that year or month, filling the pane. */
  zoomTo(target: ZoomTarget): void;
  fit(): void;
  scrollToToday(): void;
  goToDate(iso: IsoDate): void;
}

interface Intent {
  /** Fractional day number to place. */
  day: number;
  frac: number;
  smooth: boolean;
}

const MEMORY_DELAY_MS = 250;

type Parts = { c: PaneCtx; sc: HTMLDivElement; el: HTMLDivElement };

/*
 * READ AT CALL TIME, OUTSIDE THE MEMO. The GanttView methods run in event
 * handlers, never in render; reading the refs through these module functions
 * keeps `.current` out of the memo's lexical body, so the compiler infers the
 * ref objects (stable) as its dependencies rather than their contents.
 */
function partsOf(
  ctx: RefObject<PaneCtx | null>,
  scroller: RefObject<HTMLDivElement | null>,
  pane: RefObject<HTMLDivElement | null>,
): Parts | null {
  const c = ctx.current;
  const sc = scroller.current;
  const el = pane.current;
  return c && sc && el ? { c, sc, el } : null;
}

function setIntent(ref: RefObject<Intent | null>, next: Intent): void {
  ref.current = next;
}

export function useGanttView(args: {
  pane: RefObject<HTMLDivElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  ctx: RefObject<PaneCtx | null>;
  axis: Axis;
  ready: boolean;
  prefs: ViewPrefs;
  tableWidth: number;
  onGoto(day: number): void;
}): GanttView {
  const { pane, scroller, ctx, axis, ready, prefs, tableWidth, onGoto } = args;
  const intent = useRef<Intent | null>(null);
  const prevAxis = useRef<Axis | null>(null);
  const prevView = useRef(prefs.view);
  const initialised = useRef(false);

  useLayoutEffect(() => {
    const sc = scroller.current;
    const el = pane.current;
    const prev = prevAxis.current;
    prevAxis.current = axis;
    if (!sc || !el) return;
    const frame = frameOf(sc, el, tableWidth);
    const place = (day: number, frac: number): number =>
      scrollLeftFor(frame, (day - axis.start) * axis.ppd, frac);

    if (!initialised.current) {
      if (!ready) return;
      initialised.current = true;
      prevView.current = prefs.view;
      const stored = prefs.scroll[scrollKey(prefs.view, prefs.scale, prefs.zoom)];
      if (stored !== undefined) {
        scrollToLeft(sc, stored, false);
        return;
      }
      const span = axis.span;
      const todayIn = span === null || (axis.today >= span.min && axis.today <= span.max);
      scrollToLeft(
        sc,
        todayIn ? place(axis.today + 0.5, LAND_FRACTION) : place(span.min, 0),
        false,
      );
      return;
    }

    if (prevView.current !== prefs.view) {
      prevView.current = prefs.view;
      const stored = prefs.scroll[scrollKey(prefs.view, prefs.scale, prefs.zoom)];
      if (stored !== undefined) scrollToLeft(sc, stored, false);
      return;
    }

    // An intent waits for the axis change it was recorded for; the callers
    // that expect no change scroll directly instead of recording one.
    if (prev === null || (prev.start === axis.start && prev.ppd === axis.ppd)) return;
    const want = intent.current;
    intent.current = null;
    if (want && !want.smooth) {
      scrollToLeft(sc, place(want.day, want.frac), false);
      return;
    }
    // Keep the visible centre's date fixed, so nothing slides away and a smooth
    // scroll to an intent starts from where the person was looking.
    const centre = xToDayExact(prev, xAtFraction(frame, sc.scrollLeft, 0.5));
    scrollToLeft(sc, place(centre, 0.5), false);
    if (want) scrollToLeft(sc, place(want.day, want.frac), true);
  }, [axis, ready, prefs.scroll, prefs.view, prefs.scale, prefs.zoom, scroller, pane, tableWidth]);

  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const write = (): void => {
      clearTimeout(timer);
      const c = ctx.current;
      if (!c || !initialised.current) return;
      const key = scrollKey(c.prefs.view, c.prefs.scale, c.prefs.zoom);
      const left = Math.round(sc.scrollLeft);
      if (c.prefs.scroll[key] === left) return;
      c.setPrefs({ scroll: { ...c.prefs.scroll, [key]: left } });
    };
    const later = (): void => {
      clearTimeout(timer);
      timer = setTimeout(write, MEMORY_DELAY_MS);
    };
    const onHide = (): void => {
      if (document.visibilityState === 'hidden') write();
    };
    sc.addEventListener('scrollend', later);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      sc.removeEventListener('scrollend', later);
      document.removeEventListener('visibilitychange', onHide);
      write();
    };
  }, [scroller, ctx]);

  return useMemo<GanttView>(() => {
    const parts = (): Parts | null => partsOf(ctx, scroller, pane);
    const scrollToDay = (day: number, frac: number, smooth: boolean): void => {
      const p = parts();
      if (!p) return;
      const frame = frameOf(p.sc, p.el, p.c.tableWidth);
      scrollToLeft(p.sc, scrollLeftFor(frame, (day - p.c.axis.start) * p.c.axis.ppd, frac), smooth);
    };
    /** Writes scale and zoom; if nothing changes, scrolls at once instead of waiting for a new axis. */
    const apply = (scale: ViewPrefs['scale'], zoom: number, at: Intent): void => {
      const p = parts();
      if (!p) return;
      if (scale === p.c.prefs.scale && zoom === p.c.prefs.zoom) {
        scrollToDay(at.day, at.frac, at.smooth);
        return;
      }
      setIntent(intent, at);
      p.c.setPrefs({ scale, zoom });
      announce(`${SCALE_LABEL[scale]} scale, zoom ${zoom}.`);
    };
    return {
      zoomBy(dir, frac = 0.5) {
        const p = parts();
        if (!p) return;
        const next = stepZoom(p.c.prefs.zoom, dir);
        if (next === p.c.prefs.zoom) return;
        const frame = frameOf(p.sc, p.el, p.c.tableWidth);
        const day = xToDayExact(p.c.axis, xAtFraction(frame, p.sc.scrollLeft, frac));
        apply(p.c.prefs.scale, next, { day, frac, smooth: false });
      },
      zoomTo(target) {
        const p = parts();
        if (!p) return;
        const frame = frameOf(p.sc, p.el, p.c.tableWidth);
        const zoom = zoomForSpan(target.scale, target.from, target.to, frame.viewWidth);
        apply(target.scale, zoom, { day: target.from, frac: 0, smooth: false });
      },
      fit() {
        const p = parts();
        if (!p) return;
        const { axis: ax } = p.c;
        const from = ax.span ? ax.span.min - 7 : ax.start;
        const to = ax.span ? ax.span.max + 7 : ax.end;
        const frame = frameOf(p.sc, p.el, p.c.tableWidth);
        const { scale, zoom } = fitScale(to - from + 1, frame.viewWidth);
        apply(scale, zoom, { day: from, frac: 0, smooth: false });
      },
      scrollToToday() {
        const p = parts();
        if (p) scrollToDay(p.c.axis.today + 0.5, LAND_FRACTION, true);
      },
      goToDate(iso) {
        const p = parts();
        if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
        const day = toDay(iso);
        onGoto(day);
        if (day >= p.c.axis.start && day <= p.c.axis.end)
          scrollToDay(day + 0.5, LAND_FRACTION, true);
        else setIntent(intent, { day: day + 0.5, frac: LAND_FRACTION, smooth: true });
      },
    };
  }, [ctx, scroller, pane, intent, onGoto]);
}
