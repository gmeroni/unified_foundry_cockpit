'use client';

/**
 * The Columns menu (design.md section 5.2): which columns show, and in what order.
 * ID and Name are frozen and not listed. Changes apply live.
 *
 * TWO GROUPS. "Shown" lists the columns that show, top to bottom in the order they
 * read left to right; "Hidden" lists the rest in catalogue order. A click moves a
 * column between the groups: switched on, it joins the END of Shown (and of the grid),
 * so no other column moves (columnOrder.ts says why). Focus stays on the item it moved.
 *
 * REORDER: drag a Shown row by its grip, or Alt+Up / Alt+Down on the focused row
 * (the keyboard twin every drag has, as the estimate rows' grip). The rows reorder
 * live under the pointer and the move is committed on release; each move is
 * announced as "{column}, position {n} of {total}". The grip is pointer-only and
 * aria-hidden: the menu item carries `aria-keyshortcuts` instead.
 *
 * Below the groups, "Show default columns" puts back the factory set in catalogue
 * order (disabled while the same columns show in the same order) and "Reset column
 * widths" drops every width the person set.
 *
 * THE PORTFOLIO REUSES IT (RQ-0020). `columns` replaces the offered list and
 * `defaultLayout` the factory set; the reset-widths row shows only when
 * `onResetWidths` is passed. "Show default columns" always writes an EMPTY order,
 * which is how a caller tells it from an arrangement (every other change writes
 * the whole order).
 *
 * ONE MENU PER BOARD, SEVERAL TRIGGERS (RQ-0007). `useColumnsMenu`
 * (useColumnsMenu.tsx) holds the open state and renders the menu; the board frame calls it once and hands `open` to
 * the toolbar's Columns button, the board "⋯" menu and the table header's corner
 * icon. Focus goes back to whichever trigger opened it (Popup restores the
 * element that had focus when it mounted).
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { GripIcon } from '@/components/ui';
import { announce } from '@/lib/announce';
import { DEFAULT_HIDDEN_COLUMNS } from '@/features/timelines/state';
import type { ColumnKey } from '@/features/timelines/state';
import { Popup } from '../ui/Popup';
import type { PopupAnchor } from '../ui/Popup';
import { toggleableColumns } from './columns';
import type { ColumnDef } from './columns';
import { moveShown, sameShown, setShown, shownKeys } from './columnOrder';
import type { ColumnLayout, StoredLayout } from './columnOrder';

export interface ColumnsMenuProps {
  anchor: PopupAnchor;
  /** What is off and the person's order. */
  layout: ColumnLayout;
  cockpit: boolean;
  onChange(next: StoredLayout): void;
  /** The columns to offer, in catalogue order; the board's toggleable set when absent. */
  columns?: readonly ColumnDef[];
  /** What "Show default columns" restores and compares with; the board's factory set when absent. */
  defaultLayout?: ColumnLayout;
  /** Any column has a stored width (the reset item is disabled otherwise). */
  canReset?: boolean;
  /** The "Reset column widths" row is shown only when this is passed. */
  onResetWidths?(): void;
  onClose(): void;
}

interface Drag {
  key: ColumnKey;
  /** Where the row would land among the shown columns. */
  index: number;
}

const DEFAULT_ID = '#default';
/** Within this many px of the menu's top or bottom edge, a drag scrolls the list. */
const SCROLL_EDGE = 32;
const RESET_ID = '#reset';
const BOARD_DEFAULT: ColumnLayout = { hidden: DEFAULT_HIDDEN_COLUMNS, order: [] };

/** `list` with `key` moved to `index` (the live preview while a row is dragged). */
function previewOrder(list: readonly ColumnKey[], key: ColumnKey, index: number): ColumnKey[] {
  const out = list.filter((k) => k !== key);
  out.splice(index, 0, key);
  return out;
}

function CheckGlyph({ on }: { on: boolean }) {
  return (
    <span className={'tl-check' + (on ? ' is-on' : '')} aria-hidden="true">
      {on ? (
        <svg width="12" height="12" viewBox="0 0 16 16">
          <path
            d="M3.5 8.5l3 3 6-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
    </span>
  );
}

export function ColumnsMenu({
  anchor,
  layout,
  cockpit,
  onChange,
  columns,
  defaultLayout = BOARD_DEFAULT,
  canReset = false,
  onResetWidths,
  onClose,
}: ColumnsMenuProps) {
  const uid = useId();
  const cols = columns ?? toggleableColumns({ cockpit });
  const keys = cols.map((c) => c.key);
  const byKey = new Map(cols.map((c) => [c.key, c]));
  const shown = shownKeys(keys, layout);
  const off = new Set(layout.hidden);
  const hiddenKeys = keys.filter((k) => off.has(k));
  const isDefault = sameShown(keys, layout, defaultLayout);

  const [drag, setDrag] = useState<Drag | null>(null);
  const shownView = drag ? previewOrder(shown, drag.key, drag.index) : shown;
  const ids: string[] = [
    ...shownView,
    ...hiddenKeys,
    DEFAULT_ID,
    ...(onResetWidths ? [RESET_ID] : []),
  ];

  const refs = useRef(new Map<string, HTMLElement | null>());
  const [active, setActive] = useState<string>(ids[0] ?? DEFAULT_ID);
  const activeId = ids.includes(active) ? active : (ids[0] ?? DEFAULT_ID);
  // Focus follows an item the menu just moved: React moves the keyed element, which
  // can blur it.
  const refocus = useRef<string | null>(null);
  // Opening focuses the first item. Not `autoFocus`: an item that changes group is
  // remounted, and autoFocus would pull focus to it on every such move.
  const first = useRef(ids[0]);
  useLayoutEffect(() => {
    if (first.current !== undefined) refs.current.get(first.current)?.focus();
  }, []);
  useLayoutEffect(() => {
    const id = refocus.current;
    if (id === null) return;
    refocus.current = null;
    refs.current.get(id)?.focus();
  });

  const labelOf = (k: ColumnKey): string => byKey.get(k)?.label ?? k;
  const focusItem = (id: string): void => {
    setActive(id);
    refocus.current = id;
  };

  const toggle = (key: ColumnKey): void => {
    onChange(setShown(keys, layout, key, off.has(key)));
    focusItem(key);
  };

  const move = (key: ColumnKey, index: number): void => {
    const next = moveShown(keys, layout, key, index);
    if (!next) return;
    onChange(next);
    const at = shownKeys(keys, next).indexOf(key);
    announce(`${labelOf(key)}, position ${at + 1} of ${shown.length}`);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const i = ids.indexOf(activeId);
    const go = (n: number): void => {
      const id = ids[Math.max(0, Math.min(ids.length - 1, n))];
      if (id === undefined) return;
      setActive(id);
      refs.current.get(id)?.focus();
    };
    if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const key = activeId as ColumnKey;
      const at = shown.indexOf(key);
      if (at < 0) return;
      move(key, at + (e.key === 'ArrowDown' ? 1 : -1));
      focusItem(key);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      go(i + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      go(i - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      go(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      go(ids.length - 1);
    }
  };

  // ---- drag ------------------------------------------------------------------
  // State renders the preview; the ref is what the pointer and auto-scroll handlers read,
  // so the animation frame never sees a stale drag.
  const dragRef = useRef<Drag | null>(null);
  const shownRef = useRef(shown);
  const pointerY = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    shownRef.current = shown;
  });
  const updateDrag = useCallback((d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  }, []);
  // The new index is how many of the OTHER shown rows sit above the pointer. Their
  // relative order never changes during a drag, so this cannot oscillate.
  const track = useCallback(
    (y: number) => {
      pointerY.current = y;
      const d = dragRef.current;
      if (!d) return;
      let index = 0;
      for (const k of shownRef.current) {
        if (k === d.key) continue;
        const r = refs.current.get(k)?.getBoundingClientRect();
        if (r && y > r.top + r.height / 2) index += 1;
      }
      if (index !== d.index) updateDrag({ key: d.key, index });
    },
    [updateDrag],
  );
  // The pointer is followed on the window, not through capture on the grip: the live
  // preview re-inserts the rows, and a captured element that is re-inserted loses the
  // capture, so the move and the release would land elsewhere. Near the menu's top or
  // bottom edge the list scrolls while the pointer is held there.
  const dragging = drag !== null;
  const endRef = useRef<(commit: boolean) => void>(() => {});
  useLayoutEffect(() => {
    endRef.current = (commit) => {
      const d = dragRef.current;
      updateDrag(null);
      if (!d || !commit) return;
      move(d.key, d.index);
      focusItem(d.key);
    };
  });
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent): void => track(e.clientY);
    const onUp = (): void => endRef.current(true);
    const onCancel = (): void => endRef.current(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    let raf = 0;
    const tick = (): void => {
      const box = listRef.current?.closest<HTMLElement>('.tl-popup');
      if (box) {
        const r = box.getBoundingClientRect();
        const y = pointerY.current;
        const step = y < r.top + SCROLL_EDGE ? -8 : y > r.bottom - SCROLL_EDGE ? 8 : 0;
        const was = box.scrollTop;
        if (step !== 0) box.scrollTop = was + step;
        if (box.scrollTop !== was) track(y);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [dragging, track]);

  const onGripDown = (e: ReactPointerEvent<HTMLSpanElement>, key: ColumnKey): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setActive(key);
    pointerY.current = e.clientY;
    updateDrag({ key, index: shown.indexOf(key) });
  };
  const item = (key: ColumnKey) => {
    const on = !off.has(key);
    const lifted = drag?.key === key;
    return (
      <div
        key={key}
        role="none"
        className={`tl-menu__row${on ? ' is-movable' : ''}${lifted ? ' is-dragging' : ''}`}
      >
        <button
          ref={(el) => {
            refs.current.set(key, el);
          }}
          type="button"
          role="menuitemcheckbox"
          aria-checked={on}
          aria-keyshortcuts={on && shown.length > 1 ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
          tabIndex={key === activeId ? 0 : -1}
          className="tl-menu__item focus-ring-inset"
          onClick={() => toggle(key)}
          onFocus={() => setActive(key)}
        >
          <CheckGlyph on={on} />
          <span className="tl-menu__text">{labelOf(key)}</span>
        </button>
        {on && shown.length > 1 ? (
          // Pointer-only: the keyboard twin is Alt+Up / Alt+Down on the item beside it.
          <span
            className="tl-menu__grip"
            aria-hidden="true"
            title="Drag to reorder, or Alt+↑/↓"
            onPointerDown={(e) => onGripDown(e, key)}
          >
            <GripIcon size={14} />
          </span>
        ) : null}
      </div>
    );
  };

  return (
    <Popup
      anchor={anchor}
      onClose={onClose}
      role="menu"
      label="Columns"
      className="tl-menu tl-menu--columns"
      width={232}
    >
      {/* The row buttons are the interactive elements; this wrapper only routes keys. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div ref={listRef} className="tl-menu__list" onKeyDown={onKeyDown}>
        {shownView.length > 0 ? (
          <div role="group" aria-labelledby={`${uid}-shown`} className="tl-menu__group">
            <div id={`${uid}-shown`} role="presentation" className="tl-menu__grouplabel">
              Shown
            </div>
            {shownView.map(item)}
          </div>
        ) : null}
        {hiddenKeys.length > 0 ? (
          <div role="group" aria-labelledby={`${uid}-hidden`} className="tl-menu__group">
            <div id={`${uid}-hidden`} role="presentation" className="tl-menu__grouplabel">
              Hidden
            </div>
            {hiddenKeys.map(item)}
          </div>
        ) : null}
        <div role="separator" className="tl-menu__sep" />
        <button
          ref={(el) => {
            refs.current.set(DEFAULT_ID, el);
          }}
          type="button"
          role="menuitem"
          tabIndex={activeId === DEFAULT_ID ? 0 : -1}
          aria-disabled={isDefault || undefined}
          className="tl-menu__item focus-ring-inset"
          onFocus={() => setActive(DEFAULT_ID)}
          onClick={() => {
            if (isDefault) return;
            onChange({ hidden: [...defaultLayout.hidden], order: [] });
          }}
        >
          <span className="tl-menu__text">Show default columns</span>
        </button>
        {onResetWidths ? (
          <button
            ref={(el) => {
              refs.current.set(RESET_ID, el);
            }}
            type="button"
            role="menuitem"
            tabIndex={activeId === RESET_ID ? 0 : -1}
            aria-disabled={!canReset || undefined}
            className="tl-menu__item focus-ring-inset"
            onFocus={() => setActive(RESET_ID)}
            onClick={() => {
              if (!canReset) return;
              onResetWidths();
              onClose();
            }}
          >
            <span className="tl-menu__text">Reset column widths</span>
          </button>
        ) : null}
      </div>
    </Popup>
  );
}
