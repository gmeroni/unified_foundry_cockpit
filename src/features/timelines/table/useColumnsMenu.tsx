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
import { ColumnsMenu } from './ColumnsMenu';

export interface UseColumnsMenuOptions {
  hidden: readonly ColumnKey[];
  columnWidths: Partial<Record<ColumnKey, number>>;
  cockpit: boolean;
  onChange(hidden: ColumnKey[]): void;
  onResetWidths(): void;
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
      canReset={Object.keys(o.columnWidths).length > 0}
      onResetWidths={o.onResetWidths}
      onClose={close}
    />
  ) : null;
  return { open, isOpen: anchor !== null, menu };
}
