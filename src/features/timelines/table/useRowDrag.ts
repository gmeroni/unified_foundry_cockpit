'use client';

/**
 * Row drag by the grip (design.md section 5.8): pointer events, one pointer, a
 * 4px threshold, Esc cancels, auto-scroll within 32px of the scroller's edges.
 *
 * THE MARKER IS DRAWN WITHOUT RENDERING. Pointer moves are frequent and the
 * marker is one line, so the hook writes custom properties and a data attribute
 * on the grid body (`--drop-y`, `--drop-x`, `data-drop`) and the stylesheet draws
 * it with `::before`. React state changes only when the drag starts and ends.
 *
 * THE STORE DECIDES. `resolveDrop` predicts the outcome so the marker and cursor
 * can show a refusal while hovering; on release the hook still calls the store's
 * `moveRow`, which applies its own rules, and shows whatever it answers.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { announce } from '@/lib/announce';
import type { TlTree } from '@/features/timelines/engine';
import { timelinesEvents } from '@/features/timelines/state';
import type { CommandResult } from '@/features/timelines/state';
import type { RowModel } from '../board/rowModel';
import { dropZone, resolveDrop } from './dropZone';
import type { DropResolution } from './dropZone';

export interface RowDragOptions {
  model: RowModel;
  tree: TlTree;
  bodyRef: RefObject<HTMLDivElement | null>;
  move(
    rowId: string,
    target: { parentId: string | null; level: 1 | 2 | 3; beforeId?: string | null },
  ): CommandResult;
  setDragging(on: boolean): void;
}

export interface RowDragApi {
  dragId: string | null;
  start(e: ReactPointerEvent<HTMLElement>, rowId: string): void;
}

const THRESHOLD = 4;
const EDGE = 32;
const INDENT = 16;

/** Index of the entry whose box holds `y` (px from the body's top), or -1. */
export function entryAt(model: RowModel, y: number): number {
  const es = model.entries;
  let lo = 0;
  let hi = es.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const e = es[mid];
    if (y < e.top) hi = mid - 1;
    else if (y >= e.top + e.height) lo = mid + 1;
    else return mid;
  }
  return -1;
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  let n: HTMLElement | null = el;
  while (n) {
    const o = getComputedStyle(n).overflowY;
    if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight) return n;
    n = n.parentElement;
  }
  return null;
}

export function useRowDrag(opts: RowDragOptions): RowDragApi {
  const [dragId, setDragId] = useState<string | null>(null);
  const latest = useRef(opts);
  useEffect(() => {
    latest.current = opts;
  });
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanup.current?.(), []);

  const start = useCallback((e: ReactPointerEvent<HTMLElement>, rowId: string): void => {
    if (e.button !== 0 || !e.isPrimary || cleanup.current) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const pointerId = e.pointerId;
    let active = false;
    let res: DropResolution = { kind: 'noop' };
    let px = sx;
    let py = sy;
    let raf = 0;
    const target = e.currentTarget;
    try {
      target.setPointerCapture(pointerId);
    } catch {
      // Not supported here; window listeners carry the drag.
    }

    const body = (): HTMLDivElement | null => latest.current.bodyRef.current;
    const setMarker = (): void => {
      const b = body();
      if (!b) return;
      const { model, tree } = latest.current;
      const r = b.getBoundingClientRect();
      const idx = entryAt(model, py - r.top);
      const entry = idx >= 0 ? model.entries[idx] : null;
      if (!entry || entry.kind !== 'row') {
        res = { kind: 'noop' };
        b.setAttribute('data-drop', 'none');
        return;
      }
      const zone = dropZone(py - r.top - entry.top, entry.height);
      res = resolveDrop(tree, rowId, entry.row.id, zone, entry.expanded);
      if (res.kind === 'ok') {
        const level = res.target.level;
        const y = zone === 'above' ? entry.top : entry.top + entry.height;
        b.style.setProperty('--drop-y', `${y}px`);
        b.style.setProperty('--drop-x', `${(level - 1) * INDENT}px`);
        b.setAttribute('data-drop', zone === 'inside' ? 'inside' : 'line');
      } else if (res.kind === 'refused') {
        b.setAttribute('data-drop', 'refused');
      } else {
        b.setAttribute('data-drop', 'none');
      }
    };

    const tick = (): void => {
      raf = 0;
      if (!active) return;
      const sp = scrollParent(body());
      if (sp) {
        const r = sp.getBoundingClientRect();
        const top = r.top + 56;
        if (py < top + EDGE) sp.scrollTop -= Math.min(16, (top + EDGE - py) / 2 + 2);
        else if (py > r.bottom - EDGE)
          sp.scrollTop += Math.min(16, (py - (r.bottom - EDGE)) / 2 + 2);
        setMarker();
        if (py < top + EDGE || py > r.bottom - EDGE) raf = requestAnimationFrame(tick);
      }
    };

    // THE COUNT BADGE IS ONE FIXED NODE MADE FOR THE DRAG and removed with it, so
    // following the pointer costs no render.
    let badgeEl: HTMLDivElement | null = null;
    const moveBadge = (): void => {
      if (badgeEl) badgeEl.style.transform = `translate(${px + 14}px, ${py + 14}px)`;
    };

    const finish = (apply: boolean): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKey, true);
      if (raf) cancelAnimationFrame(raf);
      try {
        target.releasePointerCapture(pointerId);
      } catch {
        // Already released.
      }
      cleanup.current = null;
      badgeEl?.remove();
      badgeEl = null;
      const b = body();
      b?.removeAttribute('data-drop');
      if (active) {
        latest.current.setDragging(false);
        setDragId(null);
        const { tree, model } = latest.current;
        const row = tree.byId.get(rowId);
        if (!apply) {
          announce('Move cancelled.');
        } else if (res.kind === 'ok' && row) {
          const out = latest.current.move(rowId, res.target);
          if (out.ok) {
            const after = latest.current.tree.byId.get(rowId);
            const parent = after?.parentId ? latest.current.tree.byId.get(after.parentId) : null;
            const sibs = latest.current.tree.children.get(after?.parentId ?? null) ?? [];
            const i = sibs.findIndex((s) => s.id === rowId) + 1;
            announce(
              `Moved #${row.num} into ${parent ? parent.name : 'the board'}, position ${i} of ${sibs.length}.`,
            );
          } else {
            announce(out.reason);
            timelinesEvents.emit({ kind: 'rejected', reason: out.reason });
          }
        } else if (res.kind === 'refused') {
          announce(res.reason);
          timelinesEvents.emit({ kind: 'rejected', reason: res.reason });
        }
        void model;
      }
    };

    function onMove(ev: PointerEvent): void {
      if (ev.pointerId !== pointerId) return;
      px = ev.clientX;
      py = ev.clientY;
      if (!active) {
        if (Math.hypot(px - sx, py - sy) < THRESHOLD) return;
        active = true;
        const { tree } = latest.current;
        const row = tree.byId.get(rowId);
        const n = tree.descendantsOf(rowId).length;
        latest.current.setDragging(true);
        setDragId(rowId);
        const host = body();
        if (n > 0 && host) {
          badgeEl = document.createElement('div');
          badgeEl.className = 'tl-drag-badge';
          badgeEl.setAttribute('aria-hidden', 'true');
          badgeEl.textContent = `+${n} ${n === 1 ? 'sub-item' : 'sub-items'}`;
          host.appendChild(badgeEl);
        }
        announce(`Moving #${row?.num ?? ''}. Escape cancels.`);
      }
      setMarker();
      moveBadge();
      if (!raf) raf = requestAnimationFrame(tick);
    }
    function onUp(ev: PointerEvent): void {
      if (ev.pointerId !== pointerId) return;
      finish(true);
    }
    function onCancel(ev: PointerEvent): void {
      if (ev.pointerId !== pointerId) return;
      finish(false);
    }
    function onKey(ev: KeyboardEvent): void {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        finish(false);
      }
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
    cleanup.current = () => finish(false);
  }, []);

  return { dragId, start };
}
