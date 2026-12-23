/**
 * Types shared by the table's cell, row and editor components. No runtime code.
 */

import type { TlPerson, TlRowEditable } from '@/domain/timelines';
import type { ColourMode, DateFormat } from '@/features/timelines/engine';
import type { ColumnKey, CommandResult } from '@/features/timelines/state';
import type { PredecessorItem } from './columns';

/** What a roving-tabindex stop can be: the gutter, a data column, or a header's filter button. */
export type NavCol = 'gutter' | ColumnKey | `${ColumnKey}#f`;

/** How an editor ended; `blur` means focus already went elsewhere, so the grid must not take it back. */
export type EditOutcome = 'commit' | 'cancel' | 'next' | 'prev' | 'blur';

export interface GridCtx {
  canEdit: boolean;
  dateFormat: DateFormat;
  mask: number;
  people: ReadonlyMap<string, TlPerson>;
  adoBaseUrl: string | null;
  /** The workspace's ADO iteration path pattern; the Sprint cell's title is the filled path. */
  iterationPattern: string | null;
  filterText: string;
  predsOf: ReadonlyMap<string, PredecessorItem[]>;
  /** Outgoing links per row: the rows that depend on it, by their num (the Successors column). */
  succsOf: ReadonlyMap<string, PredecessorItem[]>;
  /** Total leaves under a row, for the group's " · N". */
  leafCount: ReadonlyMap<string, number>;
  tagSuggestions: readonly string[];
  /** Split layout: the Status cell is 144px, so Late and the Auto prefix drop to icon / hidden text. */
  compactStatus?: boolean;
  /** The person's Colour by mode: 'status' tints the Status cell's icon (RQ-0006). */
  colourBy?: ColourMode;
  /** Set one field; a refusal is announced and shown on the cell by the pane. */
  commit<K extends keyof TlRowEditable>(
    rowId: string,
    col: ColumnKey,
    field: K,
    value: TlRowEditable[K],
  ): CommandResult;
  /** Show a validation refusal that never reached the store. */
  refuse(rowId: string, col: ColumnKey, reason: string): void;
  clearError(): void;
  /** The row already using this ADO id, if any. */
  adoOwner(id: number, exceptRowId: string): { num: number; name: string } | null;
  openItem(rowId: string): void;
  toggleCollapsed(rowId: string): void;
}
