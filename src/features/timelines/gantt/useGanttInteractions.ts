'use client';

/**
 * Every pointer, key, focus and wheel interaction on the Gantt pane: bar
 * move / resize / link drags, keyboard nudges, roving focus over bars, the
 * tooltip's hover and focus timing, Ctrl+wheel zoom and the sideways wheel
 * (design.md §3.3, §4.6–4.8, §9).
 *
 * ONE SET OF NATIVE LISTENERS ON THE PANE, DELEGATED. A 500-row board would
 * otherwise carry thousands of handler props, each a reason for a memoised row
 * to re-render. Handlers find their bar with `closest('[data-bar-id]')` and read
 * the latest props from the PaneCtx ref and the store from `getState()`.
 *
 * A DRAG HAS NO REACT STATE. The bar follows the pointer by writing its own
 * `left` / `width` (computed geometry, the one inline style the house allows);
 * the origin outline, the date chip and the link line are pre-rendered, hidden
 * elements moved the same way. Nothing re-renders until the release, which is
 * one `setDates` (or `addDependency`). React then writes the committed geometry
 * over the drag's; a refused or cancelled drag restores the originals itself,
 * because React would not rewrite a style it believes unchanged.
 *
 * EVERY WAY OUT BUT RELEASE WRITES NOTHING (drag.md, harden.md): Esc,
 * pointercancel, lostpointercapture and window blur all end the gesture with no
 * write; Esc animates the bar home over 150ms (instant under reduced motion).
 * Polling pauses for the drag's duration (`setDragging`).
 *
 * GRAB-TO-PAN (pan.ts). A primary-button press on empty body, or on a bar that
 * is not editable, becomes a pan after 4px; a middle-button press pans from
 * anywhere in the body, bars included. It writes the board scroller's
 * scrollLeft / scrollTop and nothing else, so it does NOT pause polling. Esc,
 * pointercancel, lostpointercapture and window blur end it; release glides on
 * for at most 400ms unless reduced motion is asked for. Touch is left to the
 * browser's own scrolling. Empty-area press had no meaning before (no marquee,
 * no deselect), so nothing is displaced.
 *
 * READERS AND CONTAINERS GET NOTHING TO GRAB. Only bars marked
 * `data-editable` start a gesture, and only those render handles; the keyboard
 * nudge checks the same `canEdit && leaf` rule.
 */

import { useEffect } from 'react';
import type { RefObject } from 'react';
import { announce } from '@/lib/announce';
import { MON_TO_FRI } from '@/domain/timelines';
import { canDepend, toDay, workdayCount } from '@/features/timelines/engine';
import type { BoardStoreApi } from '@/features/timelines/state';
import { chipText, movedText, resizedText } from './describe';
import { prefersReducedMotion, barOf, isTextEntry, frameOf } from './dom';
import { DRAG_THRESHOLD, dayDelta, dragDates, edgeScroll, nudgeDates, sameDates } from './drag';
import type { Dates, DragMode } from './drag';
import type { Cell, TipTarget } from './ganttApi';
import { markGeometry } from './geometry';
import { wheelDx } from './hscroll';
import type { PaneCtx } from './paneModel';
import { rowEntry } from './paneModel';
import { DRAG_RETURN_MS } from './ripple';
import { decayStep, glideDone, panStarted, pushSample, releaseVelocity, shouldGlide } from './pan';
import type { PanSample, Velocity } from './pan';
import type { GanttView } from './useGanttView';

/** Hover delay before the tooltip opens (design.md §4.4). */
export const TIP_DELAY_MS = 400;
const TIP_GRACE_MS = 120;

export interface GanttCells {
  tip: Cell<TipTarget | null>;
  /** The bar whose arrows are highlighted (hovered or focused). */
  active: Cell<string | null>;
  /** True while the pointer is over the tooltip itself (WCAG 1.4.13 hoverable). */
  tipHover: Cell<boolean>;
}

interface Gesture {
  pointerId: number;
  mode: DragMode | 'link';
  rowId: string;
  num: number;
  bar: HTMLElement;
  startX: number;
  startY: number;
  startScroll: number;
  lastX: number;
  lastY: number;
  active: boolean;
  origin: Dates;
  current: Dates;
  origLeft: string;
  origWidth: string;
  /** Body-relative geometry used by the chip and the origin outline. */
  rowTop: number;
  height: number;
  level: 1 | 2 | 3;
  milestone: boolean;
  linkFrom: { x: number; y: number };
  linkTarget: HTMLElement | null;
  linkOk: boolean;
  linkReason: string;
  raf: number;
}

/** Anything a press on should do its own job instead of starting a pan. */
const PAN_BLOCKERS =
  'button, a[href], input, select, textarea, summary, [contenteditable], [role="button"], [role="menuitem"], [tabindex], [data-handle]';

interface Pan {
  pointerId: number;
  startX: number;
  startY: number;
  active: boolean;
  anchorX: number;
  anchorY: number;
  anchorLeft: number;
  anchorTop: number;
  samples: PanSample[];
}

export function useGanttInteractions(args: {
  pane: RefObject<HTMLDivElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  ctx: RefObject<PaneCtx | null>;
  view: GanttView;
  cells: GanttCells;
  store: BoardStoreApi;
}): void {
  const { pane, scroller, ctx, view, cells, store } = args;

  useEffect(() => {
    const root = pane.current;
    if (!root) return;
    const body = (): HTMLElement | null => root.querySelector<HTMLElement>('.tl-gantt__body');
    let tipTimer: ReturnType<typeof setTimeout> | undefined;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    let g: Gesture | null = null;
    let suppressClick = false;
    let wheelLock = false;
    let pan: Pan | null = null;
    let glideRaf = 0;

    const mask = (): number => store.getState().board?.workingDays ?? MON_TO_FRI;

    // ---- tooltip and active bar --------------------------------------------

    const hideTip = (): void => {
      clearTimeout(tipTimer);
      clearTimeout(hideTimer);
      cells.tip.set(null);
    };
    const scheduleHide = (): void => {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        const t = cells.tip.get();
        if (!t || cells.tipHover.get() || document.activeElement === t.el) return;
        cells.tip.set(null);
      }, TIP_GRACE_MS);
    };
    const unTipHover = cells.tipHover.subscribe(() => {
      if (cells.tipHover.get()) clearTimeout(hideTimer);
      else scheduleHide();
    });
    const focusedBar = (): HTMLElement | null => barOf(document.activeElement);

    const onOver = (e: PointerEvent): void => {
      if (g?.active || pan?.active) return;
      const bar = barOf(e.target);
      if (!bar || barOf(e.relatedTarget) === bar) return;
      const id = bar.dataset.barId as string;
      cells.active.set(id);
      clearTimeout(hideTimer);
      clearTimeout(tipTimer);
      if (cells.tip.get()?.rowId === id) return;
      tipTimer = setTimeout(() => cells.tip.set({ rowId: id, el: bar }), TIP_DELAY_MS);
    };
    const onOut = (e: PointerEvent): void => {
      const bar = barOf(e.target);
      if (!bar || barOf(e.relatedTarget) === bar) return;
      clearTimeout(tipTimer);
      cells.active.set(focusedBar()?.dataset.barId ?? null);
      scheduleHide();
    };
    const onFocusIn = (e: FocusEvent): void => {
      const bar = barOf(e.target);
      if (!bar || e.target !== bar) return;
      const id = bar.dataset.barId as string;
      clearTimeout(tipTimer);
      clearTimeout(hideTimer);
      cells.active.set(id);
      if (!g?.active) cells.tip.set({ rowId: id, el: bar });
      const s = store.getState();
      if (s.focusedId !== id) s.focus(id);
    };
    const onFocusOut = (e: FocusEvent): void => {
      const bar = barOf(e.target);
      if (!bar || barOf(e.relatedTarget)) return;
      cells.active.set(null);
      if (cells.tip.get()?.el === bar) hideTip();
    };

    // ---- selection and opening ---------------------------------------------

    const onClick = (e: MouseEvent): void => {
      if (suppressClick) {
        suppressClick = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const bar = barOf(e.target);
      if (!bar) return;
      const mode = e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'replace';
      store.getState().select(bar.dataset.barId as string, mode);
    };
    const onDblClick = (e: MouseEvent): void => {
      const bar = barOf(e.target);
      if (bar) ctx.current?.onOpenItem(bar.dataset.barId as string);
    };

    // ---- keyboard ----------------------------------------------------------

    const focusSibling = (bar: HTMLElement, dir: 1 | -1): void => {
      const bars = [...root.querySelectorAll<HTMLElement>('[data-bar-id]')];
      const next = bars[bars.indexOf(bar) + dir];
      next?.focus();
    };
    const nudge = (rowId: string, mode: 'move' | 'end', k: 1 | -1): boolean => {
      const c = ctx.current;
      const entry = c ? rowEntry(c.model, rowId) : null;
      if (!c || !entry || !c.canEdit || !entry.leaf) return false;
      if (mode === 'end' && entry.row.milestone) return false;
      const m = mask();
      const next = nudgeDates(mode, { start: entry.d.start, end: entry.d.end }, k, m);
      if (!next) return true;
      const s = store.getState();
      const r = s.setDates(rowId, next.start, next.end);
      if (!r.ok) {
        announce(r.reason);
        return true;
      }
      announce(
        mode === 'move'
          ? movedText(entry.row.num, next.start, next.end, s.today)
          : resizedText(
              entry.row.num,
              next.end as string,
              workdayCount(toDay((next.start ?? next.end) as string), toDay(next.end as string), m),
              s.today,
            ),
      );
      return true;
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (g) return; // the window listener owns keys while a gesture is live
      if (isTextEntry(e.target)) return;
      if (e.key === 'Escape') {
        if (cells.tip.get()) {
          hideTip();
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (plain && (e.key === '-' || e.key === '_')) {
        view.zoomBy(-1);
        e.preventDefault();
        return;
      }
      if (plain && (e.key === '=' || e.key === '+')) {
        view.zoomBy(1);
        e.preventDefault();
        return;
      }
      if (plain && !e.shiftKey && (e.key === 't' || e.key === 'T')) {
        view.scrollToToday();
        e.preventDefault();
        return;
      }
      const bar = barOf(e.target);
      if (!bar || e.target !== bar) return;
      const id = bar.dataset.barId as string;
      switch (e.key) {
        case 'ArrowUp':
        case 'ArrowDown':
          if (!plain) return;
          focusSibling(bar, e.key === 'ArrowUp' ? -1 : 1);
          e.preventDefault();
          return;
        case 'Enter':
          ctx.current?.onOpenItem(id);
          e.preventDefault();
          return;
        case 'ArrowLeft':
        case 'ArrowRight':
          if (!plain) return;
          if (nudge(id, e.shiftKey ? 'end' : 'move', e.key === 'ArrowLeft' ? -1 : 1))
            e.preventDefault();
          return;
        default:
      }
    };

    // ---- pointer gestures ----------------------------------------------------

    const bodyPoint = (x: number, y: number): { x: number; y: number } => {
      const r = body()?.getBoundingClientRect();
      return { x: x - (r?.left ?? 0), y: y - (r?.top ?? 0) };
    };

    const paint = (gs: Gesture, dates: Dates): void => {
      const c = ctx.current;
      if (!c) return;
      const geom = markGeometry(
        {
          start: dates.start,
          end: dates.end,
          leaf: true,
          level: gs.level,
          milestone: gs.milestone,
        },
        c.axis,
        gs.height,
        c.baselineShown,
      );
      if (!geom) return;
      gs.bar.style.left = `${geom.x}px`;
      if (!gs.milestone) gs.bar.style.width = `${geom.w}px`;
      const chip = root.querySelector<HTMLElement>('.tl-gantt__chip');
      if (chip) {
        const s = dates.start ?? dates.end;
        const e = dates.end ?? dates.start;
        const wd = s && e ? workdayCount(toDay(s), toDay(e), mask()) : null;
        chip.textContent = chipText(dates.start, dates.end, wd, store.getState().today);
        chip.style.left = `${geom.x}px`;
        chip.style.top = `${gs.rowTop + geom.top - 6}px`;
      }
    };

    const restore = (gs: Gesture, animate: boolean): void => {
      const from = gs.bar.offsetLeft;
      gs.bar.style.left = gs.origLeft;
      gs.bar.style.width = gs.origWidth;
      const dx = from - gs.bar.offsetLeft;
      if (animate && dx !== 0 && !prefersReducedMotion() && typeof gs.bar.animate === 'function') {
        gs.bar.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], {
          duration: DRAG_RETURN_MS,
          easing: 'ease-out',
        });
      }
    };

    const setLinkTarget = (gs: Gesture, target: HTMLElement | null): void => {
      if (target === gs.linkTarget) return;
      gs.linkTarget?.removeAttribute('data-link-target');
      gs.linkTarget = target;
      gs.linkOk = false;
      gs.linkReason = '';
      if (target && target !== gs.bar) {
        const s = store.getState();
        const verdict = canDepend(
          s.tree,
          [...s.deps.values()],
          gs.rowId,
          target.dataset.barId as string,
        );
        gs.linkOk = verdict.ok;
        gs.linkReason = verdict.ok ? '' : verdict.reason;
        target.setAttribute('data-link-target', verdict.ok ? 'ok' : 'no');
      }
      if (target && !gs.linkOk) root.setAttribute('data-link-invalid', '');
      else root.removeAttribute('data-link-invalid');
    };

    const update = (): void => {
      const gs = g;
      const c = ctx.current;
      if (!gs || !c) return;
      if (gs.mode === 'link') {
        const el =
          typeof document.elementFromPoint === 'function'
            ? document.elementFromPoint(gs.lastX, gs.lastY)
            : null;
        setLinkTarget(gs, barOf(el));
        const line = root.querySelector('.tl-gantt__rubber line');
        const p = bodyPoint(gs.lastX, gs.lastY);
        line?.setAttribute('x1', String(gs.linkFrom.x));
        line?.setAttribute('y1', String(gs.linkFrom.y));
        line?.setAttribute('x2', String(p.x));
        line?.setAttribute('y2', String(p.y));
        return;
      }
      const dx = gs.lastX - gs.startX + ((scroller.current?.scrollLeft ?? 0) - gs.startScroll);
      const next = dragDates(gs.mode, gs.origin, dayDelta(dx, c.axis.ppd), mask());
      if (sameDates(next, gs.current)) return;
      gs.current = next;
      paint(gs, next);
    };

    const autoScroll = (): void => {
      const gs = g;
      const sc = scroller.current;
      const c = ctx.current;
      if (!gs || !gs.active || !sc || !c) return;
      const r = sc.getBoundingClientRect();
      const step = edgeScroll(gs.lastX, r.left + c.tableWidth, r.right);
      if (step === 0) {
        gs.raf = 0;
        return;
      }
      sc.scrollLeft += step;
      update();
      gs.raf = requestAnimationFrame(autoScroll);
    };

    const begin = (gs: Gesture): void => {
      gs.active = true;
      hideTip();
      store.getState().setDragging(true);
      root.setAttribute('data-gesture', gs.mode === 'link' ? 'link' : 'drag');
      gs.bar.setAttribute('data-dragging', '');
      if (gs.mode === 'link') {
        root.querySelector('.tl-gantt__rubber')?.setAttribute('data-on', '');
        return;
      }
      const origin = root.querySelector<HTMLElement>('.tl-gantt__origin');
      if (origin) {
        origin.style.left = `${gs.bar.offsetLeft}px`;
        origin.style.top = `${gs.rowTop + gs.bar.offsetTop}px`;
        origin.style.width = `${gs.bar.offsetWidth}px`;
        origin.style.height = `${gs.bar.offsetHeight}px`;
        origin.toggleAttribute('data-ms', gs.milestone);
        origin.setAttribute('data-on', '');
      }
      root.querySelector('.tl-gantt__chip')?.setAttribute('data-on', '');
      paint(gs, gs.current);
      announce(`Moving #${gs.num}. Escape cancels.`);
    };

    const finish = (commit: boolean, animateBack: boolean): void => {
      const gs = g;
      if (!gs) return;
      g = null;
      if (gs.raf) cancelAnimationFrame(gs.raf);
      window.removeEventListener('keydown', onWindowKey, true);
      window.removeEventListener('blur', onBlur);
      gs.bar.removeEventListener('lostpointercapture', onLost);
      try {
        if (gs.bar.hasPointerCapture?.(gs.pointerId)) gs.bar.releasePointerCapture(gs.pointerId);
      } catch {
        // Capture already gone.
      }
      if (!gs.active) return;
      root.removeAttribute('data-gesture');
      root.removeAttribute('data-link-invalid');
      gs.bar.removeAttribute('data-dragging');
      for (const sel of ['.tl-gantt__origin', '.tl-gantt__chip', '.tl-gantt__rubber']) {
        root.querySelector(sel)?.removeAttribute('data-on');
      }
      gs.linkTarget?.removeAttribute('data-link-target');
      suppressClick = true;
      setTimeout(() => {
        suppressClick = false;
      }, 0);
      const s = store.getState();
      try {
        if (gs.mode === 'link') {
          if (!commit || !gs.linkTarget || gs.linkTarget === gs.bar) return;
          if (!gs.linkOk) {
            announce(gs.linkReason);
            return;
          }
          const succ = gs.linkTarget.dataset.barId as string;
          const r = s.addDependency(gs.rowId, succ, 'FS', 0);
          const succNum = s.rows.get(succ)?.num;
          announce(r.ok ? `#${gs.num} now comes before #${succNum ?? '?'}.` : r.reason);
          return;
        }
        if (!commit) {
          restore(gs, animateBack);
          announce('Move cancelled.');
          return;
        }
        if (sameDates(gs.current, gs.origin)) {
          restore(gs, false);
          return;
        }
        const r = s.setDates(gs.rowId, gs.current.start, gs.current.end);
        if (!r.ok) {
          restore(gs, true);
          announce(r.reason);
          return;
        }
        const { start, end } = gs.current;
        announce(
          gs.mode === 'move' || end === null
            ? movedText(gs.num, start, end, s.today)
            : resizedText(
                gs.num,
                end,
                workdayCount(toDay(start ?? end), toDay(end), mask()),
                s.today,
              ),
        );
      } finally {
        store.getState().setDragging(false);
      }
    };

    function onWindowKey(e: KeyboardEvent): void {
      if (e.key !== 'Escape' || !g) return;
      e.preventDefault();
      e.stopPropagation();
      finish(false, true);
    }
    function onBlur(): void {
      finish(false, false);
    }
    function onLost(): void {
      finish(false, false);
    }

    const onPointerDown = (e: PointerEvent): void => {
      if (g || e.button !== 0 || e.isPrimary === false) return;
      const bar = barOf(e.target);
      const c = ctx.current;
      if (!bar || !c || !c.canEdit || !bar.hasAttribute('data-editable')) return;
      const rowId = bar.dataset.barId as string;
      const entry = rowEntry(c.model, rowId);
      if (!entry || !entry.leaf) return;
      const handle =
        e.target instanceof Element
          ? e.target.closest('[data-handle]')?.getAttribute('data-handle')
          : null;
      const mode: Gesture['mode'] =
        handle === 'start' || handle === 'end' || handle === 'link' ? handle : 'move';
      const origin = { start: entry.d.start, end: entry.d.end };
      const geom = markGeometry(
        {
          start: origin.start,
          end: origin.end,
          leaf: true,
          level: entry.level,
          milestone: entry.row.milestone,
        },
        c.axis,
        entry.height,
        c.baselineShown,
      );
      g = {
        pointerId: e.pointerId,
        mode,
        rowId,
        num: entry.row.num,
        bar,
        startX: e.clientX,
        startY: e.clientY,
        startScroll: scroller.current?.scrollLeft ?? 0,
        lastX: e.clientX,
        lastY: e.clientY,
        active: false,
        origin,
        current: origin,
        origLeft: bar.style.left,
        origWidth: bar.style.width,
        rowTop: entry.top,
        height: entry.height,
        level: entry.level,
        milestone: entry.row.milestone,
        linkFrom: { x: (geom?.right ?? 0) + 18, y: entry.top + (geom?.cy ?? 16) },
        linkTarget: null,
        linkOk: false,
        linkReason: '',
        raf: 0,
      };
      try {
        bar.setPointerCapture(e.pointerId);
      } catch {
        // No capture (old engine, test DOM): pane-level listeners still see the moves.
      }
      bar.addEventListener('lostpointercapture', onLost);
      window.addEventListener('keydown', onWindowKey, true);
      window.addEventListener('blur', onBlur);
    };
    const onPointerMove = (e: PointerEvent): void => {
      const gs = g;
      if (!gs || e.pointerId !== gs.pointerId) return;
      gs.lastX = e.clientX;
      gs.lastY = e.clientY;
      if (!gs.active) {
        if (
          Math.abs(e.clientX - gs.startX) < DRAG_THRESHOLD &&
          Math.abs(e.clientY - gs.startY) < DRAG_THRESHOLD
        )
          return;
        begin(gs);
      }
      update();
      if (!gs.raf) autoScroll();
    };
    const onPointerUp = (e: PointerEvent): void => {
      if (!g || e.pointerId !== g.pointerId) return;
      finish(true, false);
    };
    const onPointerCancel = (e: PointerEvent): void => {
      if (!g || e.pointerId !== g.pointerId) return;
      finish(false, false);
    };

    // ---- pan -----------------------------------------------------------------

    function cancelGlide(): void {
      if (glideRaf) cancelAnimationFrame(glideRaf);
      glideRaf = 0;
      window.removeEventListener('keydown', cancelGlide, true);
    }

    const startGlide = (v: Velocity): void => {
      cancelGlide();
      let vel = v;
      let elapsed = 0;
      let last: number | null = null;
      window.addEventListener('keydown', cancelGlide, true);
      const step = (now: number): void => {
        const sc = scroller.current;
        if (!sc) return cancelGlide();
        const dt = last === null ? 16 : now - last;
        last = now;
        const r = decayStep(vel, dt);
        const l = sc.scrollLeft;
        const t = sc.scrollTop;
        sc.scrollLeft = l + r.dx;
        sc.scrollTop = t + r.dy;
        const moved = sc.scrollLeft !== l || sc.scrollTop !== t;
        vel = r.next;
        elapsed += Math.min(dt, 32);
        if (!moved || glideDone(vel, elapsed)) return cancelGlide();
        glideRaf = requestAnimationFrame(step);
      };
      glideRaf = requestAnimationFrame(step);
    };

    const endPan = (glide: boolean, at = 0): void => {
      const p = pan;
      if (!p) return;
      pan = null;
      window.removeEventListener('keydown', onPanKey, true);
      window.removeEventListener('blur', onPanBlur);
      root.removeEventListener('lostpointercapture', onPanLost);
      try {
        if (root.hasPointerCapture?.(p.pointerId)) root.releasePointerCapture(p.pointerId);
      } catch {
        // Capture already gone.
      }
      if (!p.active) return;
      root.classList.remove('is-panning');
      suppressClick = true;
      setTimeout(() => {
        suppressClick = false;
      }, 0);
      if (!glide || prefersReducedMotion()) return;
      const v = releaseVelocity(p.samples, at);
      // The pointer moves opposite to the scroll position it drags.
      const scrollV = { vx: -v.vx, vy: -v.vy };
      if (shouldGlide(scrollV)) startGlide(scrollV);
    };

    function onPanKey(e: KeyboardEvent): void {
      if (e.key !== 'Escape' || !pan) return;
      e.preventDefault();
      e.stopPropagation();
      endPan(false);
    }
    function onPanBlur(): void {
      endPan(false);
    }
    function onPanLost(): void {
      endPan(false);
    }

    const onPanDown = (e: PointerEvent): void => {
      cancelGlide();
      if (pan || g || e.isPrimary === false || e.pointerType === 'touch') return;
      if (e.button !== 0 && e.button !== 1) return;
      const el = e.target instanceof Element ? e.target : null;
      const b = body();
      if (!el || !b || !b.contains(el)) return;
      if (e.button === 0) {
        const bar = barOf(el);
        // An editable bar owns the press (move / resize / link).
        if (bar?.hasAttribute('data-editable')) return;
        // Only a control INSIDE the chart owns the press. `closest` walks past the
        // chart to the page, where <main tabindex="-1"> (the shell's focus target)
        // matches [tabindex] and would make every press a press on a control.
        const hit = el.closest(PAN_BLOCKERS);
        if (hit && hit !== bar && b.contains(hit)) return;
      } else {
        e.preventDefault(); // no browser autoscroll
      }
      pan = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        anchorX: e.clientX,
        anchorY: e.clientY,
        anchorLeft: 0,
        anchorTop: 0,
        samples: [],
      };
      window.addEventListener('keydown', onPanKey, true);
      window.addEventListener('blur', onPanBlur);
    };
    const onPanMove = (e: PointerEvent): void => {
      const p = pan;
      const sc = scroller.current;
      if (!p || !sc || e.pointerId !== p.pointerId) return;
      if (!p.active) {
        if (!panStarted(e.clientX - p.startX, e.clientY - p.startY)) return;
        // The pan anchors where it begins, so the 4px of slack is not a jump.
        p.active = true;
        p.anchorX = e.clientX;
        p.anchorY = e.clientY;
        p.anchorLeft = sc.scrollLeft;
        p.anchorTop = sc.scrollTop;
        hideTip();
        root.classList.add('is-panning');
        try {
          root.setPointerCapture(e.pointerId);
        } catch {
          // No capture (old engine, test DOM): the pane still sees the moves.
        }
        root.addEventListener('lostpointercapture', onPanLost);
      }
      p.samples = pushSample(p.samples, { t: e.timeStamp, x: e.clientX, y: e.clientY });
      sc.scrollLeft = p.anchorLeft - (e.clientX - p.anchorX);
      sc.scrollTop = p.anchorTop - (e.clientY - p.anchorY);
    };
    const onPanUp = (e: PointerEvent): void => {
      if (!pan || e.pointerId !== pan.pointerId) return;
      endPan(true, e.timeStamp);
    };
    const onPanCancel = (e: PointerEvent): void => {
      if (!pan || e.pointerId !== pan.pointerId) return;
      endPan(false);
    };
    // A middle press over a bar would otherwise start the browser's autoscroll.
    const onMiddleMouseDown = (e: MouseEvent): void => {
      if (e.button === 1 && body()?.contains(e.target as Node)) e.preventDefault();
    };

    // ---- wheel ---------------------------------------------------------------

    const onWheel = (e: WheelEvent): void => {
      cancelGlide();
      if (cells.tip.get()) hideTip();
      if (!(e.ctrlKey || e.metaKey)) {
        // Sideways wheel and Shift+wheel move the scroller here: its overflow-x is
        // hidden in Split and Gantt (RQ-0011), so the browser no longer does it.
        const sc = scroller.current;
        if (!sc) return;
        const dx = wheelDx(e, Math.max(1, sc.clientWidth - (ctx.current?.tableWidth ?? 0)));
        if (dx === 0) return;
        e.preventDefault();
        sc.scrollLeft += dx;
        return;
      }
      e.preventDefault();
      if (wheelLock || e.deltaY === 0) return;
      wheelLock = true;
      setTimeout(() => {
        wheelLock = false;
      }, 60);
      const c = ctx.current;
      const sc = scroller.current;
      let frac = 0.5;
      if (c && sc) {
        const r = sc.getBoundingClientRect();
        const frame = frameOf(sc, root, c.tableWidth);
        frac = Math.min(1, Math.max(0, (e.clientX - r.left - c.tableWidth) / frame.viewWidth));
      }
      view.zoomBy(e.deltaY < 0 ? 1 : -1, frac);
    };

    root.addEventListener('pointerover', onOver);
    root.addEventListener('pointerout', onOut);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    root.addEventListener('click', onClick, true);
    root.addEventListener('dblclick', onDblClick);
    root.addEventListener('keydown', onKeyDown);
    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointermove', onPointerMove);
    root.addEventListener('pointerup', onPointerUp);
    root.addEventListener('pointercancel', onPointerCancel);
    root.addEventListener('wheel', onWheel, { passive: false });
    root.addEventListener('pointerdown', onPanDown);
    root.addEventListener('pointermove', onPanMove);
    root.addEventListener('pointerup', onPanUp);
    root.addEventListener('pointercancel', onPanCancel);
    root.addEventListener('mousedown', onMiddleMouseDown);
    return () => {
      finish(false, false);
      endPan(false);
      cancelGlide();
      unTipHover();
      clearTimeout(tipTimer);
      clearTimeout(hideTimer);
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('pointerout', onOut);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      root.removeEventListener('click', onClick, true);
      root.removeEventListener('dblclick', onDblClick);
      root.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerup', onPointerUp);
      root.removeEventListener('pointercancel', onPointerCancel);
      root.removeEventListener('wheel', onWheel);
      root.removeEventListener('pointerdown', onPanDown);
      root.removeEventListener('pointermove', onPanMove);
      root.removeEventListener('pointerup', onPanUp);
      root.removeEventListener('pointercancel', onPanCancel);
      root.removeEventListener('mousedown', onMiddleMouseDown);
    };
  }, [pane, scroller, ctx, view, cells, store]);
}
