'use client';

/**
 * The sticky 56px header block (design.md section 5.3): the label sits on the
 * bottom 32px, the top 24px is empty so the row lines up with the Gantt header's
 * two rows. Sortable headers hold a button named for the column (never "Sort
 * ascending"); the arrow shows only on the sorted column. A funnel button
 * appears on hover and focus, and stays filled while the column is filtered.
 * Widths drag from a 16px hit zone centred on each column's right edge; a 2px grip
 * line shows on header hover (accent while dragging or focused); double-click fits
 * the column to its widest content (the Columns menu holds "Reset column widths").
 *
 * HEADER CELLS ARE GRID STOPS. Row key "h" in the pane's roving model: the sort
 * button (or the cell, for a column that does not sort), the filter button
 * ("{col}#f") and the select-all checkbox are reachable with the arrow keys.
 */

import { useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ChevronIcon } from '@/components/ui';
import type { ColumnKey, SortState } from '@/features/timelines/state';
import { COLUMN_BY_KEY, MAX_COLUMN_W } from './columns';
import type { NavCol } from './gridTypes';

export interface TableHeaderProps {
  cols: ColumnKey[];
  sort: SortState | null;
  filteredColumns: ReadonlySet<ColumnKey>;
  allState: boolean | 'mixed';
  activeCol: NavCol | null;
  canSelect: boolean;
  columnsMenuOpen: boolean;
  registerCell(key: string, el: HTMLElement | null): void;
  getWidth(col: ColumnKey): number;
  onSort(col: ColumnKey): void;
  onFilter(col: ColumnKey, anchor: HTMLElement): void;
  onSelectAll(): void;
  onResize(col: ColumnKey, width: number): void;
  onResizeEnd(col: ColumnKey, width: number): void;
  onResizeFit(col: ColumnKey): void;
  onColumnsMenu(anchor: HTMLElement): void;
}

function Resizer({
  col,
  label,
  getWidth,
  onResize,
  onResizeEnd,
  onResizeFit,
}: {
  col: ColumnKey;
  label: string;
  getWidth(col: ColumnKey): number;
  onResize(col: ColumnKey, width: number): void;
  onResizeEnd(col: ColumnKey, width: number): void;
  onResizeFit(col: ColumnKey): void;
}) {
  const drag = useRef<{ x: number; w: number; last: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const min = COLUMN_BY_KEY.get(col)?.min ?? 48;
  const clamp = (w: number): number => Math.min(MAX_COLUMN_W, Math.max(min, w));

  const onDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const w = getWidth(col);
    drag.current = { x: e.clientX, w, last: w };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // jsdom and some engines lack capture; the listeners below still fire on the element.
    }
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const d = drag.current;
    if (!d) return;
    d.last = clamp(d.w + e.clientX - d.x);
    onResize(col, d.last);
  };
  const onUp = (): void => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    // A press with no drag (a click, or the first half of a double-click) writes
    // nothing: persisting the start width would pin split's compact width into
    // the Table layout's preferences.
    if (d && d.last !== d.w) onResizeEnd(col, d.last);
  };

  return (
    // A pointer and arrow-key resize handle on a header edge; it is not a tab stop.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label}`}
      aria-valuenow={getWidth(col)}
      aria-valuemin={min}
      aria-valuemax={MAX_COLUMN_W}
      tabIndex={-1}
      className={dragging ? 'tl-resizer is-dragging' : 'tl-resizer'}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDoubleClick={() => onResizeFit(col)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          onResizeEnd(col, clamp(getWidth(col) + (e.key === 'ArrowRight' ? 8 : -8)));
        }
      }}
    />
  );
}

export function TableHeader(p: TableHeaderProps) {
  return (
    <div role="row" className="tl-thead" aria-rowindex={1}>
      <div role="columnheader" className="tl-th tl-th--gutter">
        {p.canSelect ? (
          <input
            ref={(el) => {
              p.registerCell('h|gutter', el);
              if (el) el.indeterminate = p.allState === 'mixed';
            }}
            type="checkbox"
            className="tl-check-input"
            aria-label="Select all rows"
            data-nav-row="h"
            data-nav-col="gutter"
            tabIndex={p.activeCol === 'gutter' ? 0 : -1}
            checked={p.allState === true}
            onChange={p.onSelectAll}
          />
        ) : null}
      </div>
      {p.cols.map((col, index) => {
        const d = COLUMN_BY_KEY.get(col);
        if (!d) return null;
        const sorted = p.sort?.column === col ? p.sort.direction : null;
        const filtered = p.filteredColumns.has(col);
        const label = d.label;
        return (
          <div
            key={col}
            role="columnheader"
            aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined}
            ref={(el) => {
              if (!d.sortable) p.registerCell(`h|${col}`, el);
            }}
            tabIndex={!d.sortable && p.activeCol === col ? 0 : d.sortable ? undefined : -1}
            data-nav-row={d.sortable ? undefined : 'h'}
            data-nav-col={d.sortable ? undefined : col}
            // Earlier columns stack higher, so a column's resize zone (which overhangs its
            // right neighbour) is not painted over by that neighbour. Frozen cells sit above all.
            style={{ '--tl-z': p.cols.length - index } as CSSProperties}
            className={`tl-th tl-th--${col}${d.align === 'right' ? ' is-right' : ''}${filtered ? ' is-filtered' : ''}`}
          >
            {d.sortable ? (
              <button
                ref={(el) => p.registerCell(`h|${col}`, el)}
                type="button"
                className="tl-th__label focus-ring-inset"
                title={label}
                data-nav-row="h"
                data-nav-col={col}
                tabIndex={p.activeCol === col ? 0 : -1}
                onClick={() => p.onSort(col)}
              >
                <span>{label}</span>
                {sorted ? <ChevronIcon dir={sorted === 'asc' ? 'up' : 'down'} size={12} /> : null}
              </button>
            ) : (
              <span className="tl-th__label" title={label}>
                {label}
              </span>
            )}
            {d.filterable ? (
              <button
                ref={(el) => p.registerCell(`h|${col}#f`, el)}
                type="button"
                className={`tl-th__filter focus-ring-inset${filtered ? ' is-on' : ''}`}
                aria-label={filtered ? `Filter ${label}, active` : `Filter ${label}`}
                aria-haspopup="dialog"
                data-nav-row="h"
                data-nav-col={`${col}#f`}
                tabIndex={p.activeCol === `${col}#f` ? 0 : -1}
                onClick={(e) => p.onFilter(col, e.currentTarget)}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M2.5 3h11L9.5 8.2V13l-3-1.5V8.2z"
                    fill={filtered ? 'currentColor' : 'none'}
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            ) : null}
            <Resizer
              col={col}
              label={label}
              getWidth={p.getWidth}
              onResize={p.onResize}
              onResizeEnd={p.onResizeEnd}
              onResizeFit={p.onResizeFit}
            />
          </div>
        );
      })}
      <div role="columnheader" className="tl-th tl-th--menu">
        <button
          type="button"
          tabIndex={-1}
          className="tl-rowmenu focus-ring-inset"
          aria-label="Columns"
          aria-haspopup="menu"
          aria-expanded={p.columnsMenuOpen}
          onClick={(e) => p.onColumnsMenu(e.currentTarget)}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path
              d="M2.5 3h11v10h-11zM6.2 3v10M9.8 3v10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}
