'use client';

/**
 * The open state of the board's one Columns menu (ColumnsMenu.tsx), for the
 * frame that mounts it: `open(anchor)` for every trigger, `isOpen` for their
 * aria-expanded, and `menu` to render once inside `.tl-root`. Opening from the
 * trigger that is already the anchor closes it, so a button toggles.
 */

import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import type { ColumnKey } from '@/features/timelines/state';
import type { PopupAnchor } from '../ui/Popup';
import type { ColumnDef } from './columns';
import { ColumnsMenu } from './ColumnsMenu';

export interface UseColumnsMenuOptions {
  hidden: readonly ColumnKey[];
  /** Absent on the Portfolio, which has no widths to reset. */
  columnWidths?: Partial<Record<ColumnKey, number>>;
  cockpit: boolean;
  /** The Portfolio's six columns and its factory set; the board's when absent (RQ-0020). */
  columns?: readonly ColumnDef[];
  defaultHidden?: readonly ColumnKey[];
  onChange(hidden: ColumnKey[]): void;
  /** Without it the menu has no "Reset column widths" row. */
  onResetWidths?(): void;
}

export interface ColumnsMenuApi {
  /** Open the menu at this trigger; the same trigger again closes it. */
  open(anchor: PopupAnchor): void;
  isOpen: boolean;
  /** The menu while open, else null: render it once, anywhere inside `.tl-root`. */
  menu: ReactNode;
}

export function useColumnsMenu(o: UseColumnsMenuOptions): ColumnsMenuApi {
  const [anchor, setAnchor] = useState<PopupAnchor | null>(null);
  const open = useCallback((a: PopupAnchor) => setAnchor((prev) => (prev === a ? null : a)), []);
  const close = useCallback(() => setAnchor(null), []);
  const menu = anchor ? (
    <ColumnsMenu
      anchor={anchor}
      hidden={o.hidden}
      cockpit={o.cockpit}
      onChange={o.onChange}
      columns={o.columns}
      defaultHidden={o.defaultHidden}
      canReset={Object.keys(o.columnWidths ?? {}).length > 0}
      onResetWidths={o.onResetWidths}
      onClose={close}
    />
  ) : null;
  return { open, isOpen: anchor !== null, menu };
}
