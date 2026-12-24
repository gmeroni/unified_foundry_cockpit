'use client';

/**
 * The Columns show/hide menu (design.md section 5.2): a checkbox row per
 * toggleable column. ID and Name are frozen and not listed. Changes apply live.
 * Below the list, "Show default columns" puts back the factory set (disabled
 * while it is already showing) and "Reset column widths" drops every width the
 * person set.
 *
 * THE PORTFOLIO REUSES IT (RQ-0020). `columns` replaces the offered list and
 * `defaultHidden` the factory set; the reset-widths row shows only when
 * `onResetWidths` is passed. With none of the three the menu is the board's.
 *
 * ONE MENU PER BOARD, SEVERAL TRIGGERS (RQ-0007). `useColumnsMenu`
 * (useColumnsMenu.tsx) holds the open state and renders the menu; the board frame calls it once and hands `open` to
 * the toolbar's Columns button, the board "⋯" menu and the table header's corner
 * icon. Focus goes back to whichever trigger opened it (Popup restores the
 * element that had focus when it mounted).
 */

import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { DEFAULT_HIDDEN_COLUMNS } from '@/features/timelines/state';
import type { ColumnKey } from '@/features/timelines/state';
import { Popup } from '../ui/Popup';
import type { PopupAnchor } from '../ui/Popup';
import { toggleableColumns } from './columns';
import type { ColumnDef } from './columns';

export interface ColumnsMenuProps {
  anchor: PopupAnchor;
  hidden: readonly ColumnKey[];
  cockpit: boolean;
  onChange(hidden: ColumnKey[]): void;
  /** The columns to offer; the board's toggleable set when absent. */
  columns?: readonly ColumnDef[];
  /** The factory hidden set; the board's when absent. */
  defaultHidden?: readonly ColumnKey[];
  /** Any column has a stored width (the reset item is disabled otherwise). */
  canReset?: boolean;
  /** The "Reset column widths" row is shown only when this is passed. */
  onResetWidths?(): void;
  onClose(): void;
}

export function ColumnsMenu({
  anchor,
  hidden,
  cockpit,
  onChange,
  columns,
  defaultHidden = DEFAULT_HIDDEN_COLUMNS,
  canReset = false,
  onResetWidths,
  onClose,
}: ColumnsMenuProps) {
  const cols = columns ?? toggleableColumns({ cockpit });
  const off = new Set(hidden);
  const defaultOff = new Set<ColumnKey>(defaultHidden);
  const isDefault = cols.every((c) => off.has(c.key) === defaultOff.has(c.key));
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const [active, setActive] = useState(0);

  const toggle = (key: ColumnKey): void => {
    const next = new Set(off);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange([...next]);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const last = cols.length + (onResetWidths ? 1 : 0);
    const move = (i: number): void => {
      const k = Math.max(0, Math.min(last, i));
      setActive(k);
      refs.current[k]?.focus();
    };
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(active + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(active - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      move(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      move(last);
    }
  };

  return (
    <Popup
      anchor={anchor}
      onClose={onClose}
      role="menu"
      label="Columns"
      className="tl-menu"
      width={220}
    >
      {/* The row buttons are the interactive elements; this wrapper only routes keys. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div className="tl-menu__list" onKeyDown={onKeyDown}>
        {cols.map((c, i) => (
          <button
            key={c.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="menuitemcheckbox"
            aria-checked={!off.has(c.key)}
            tabIndex={i === active ? 0 : -1}
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus={i === 0}
            className="tl-menu__item focus-ring-inset"
            onClick={() => toggle(c.key)}
          >
            <span className={'tl-check' + (!off.has(c.key) ? ' is-on' : '')} aria-hidden="true">
              {!off.has(c.key) ? (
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
            <span className="tl-menu__text">{c.label}</span>
          </button>
        ))}
        <button
          ref={(el) => {
            refs.current[cols.length] = el;
          }}
          type="button"
          role="menuitem"
          tabIndex={active === cols.length ? 0 : -1}
          aria-disabled={isDefault || undefined}
          className="tl-menu__item tl-menu__item--sep focus-ring-inset"
          onClick={() => {
            if (isDefault) return;
            onChange([...defaultHidden]);
          }}
        >
          <span className="tl-menu__text">Show default columns</span>
        </button>
        {onResetWidths ? (
          <button
            ref={(el) => {
              refs.current[cols.length + 1] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={active === cols.length + 1 ? 0 : -1}
            aria-disabled={!canReset || undefined}
            className="tl-menu__item focus-ring-inset"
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
