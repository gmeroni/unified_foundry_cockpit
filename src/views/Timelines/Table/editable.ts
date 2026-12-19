/**
 * Which cells take an editor, and how a click opens it. Pure.
 */

import type { ColumnKey } from '@/state/timelines';
import type { RowEntry } from '../Board/rowModel';

/** Columns that can open an editor on a row, before the container and reader rules. */
export const EDITABLE_COLUMNS: ReadonlySet<ColumnKey> = new Set<ColumnKey>([
  'name',
  'owner',
  'coOwner',
  'status',
  'start',
  'end',
  'pct',
  'effort',
  'tags',
  'ado',
]);

/** Whether this cell takes an editor for this row (writers only; derived values are read-only). */
export function isEditable(col: ColumnKey, entry: RowEntry, canEdit: boolean): boolean {
  if (!canEdit || !EDITABLE_COLUMNS.has(col)) return false;
  if (col === 'start' || col === 'end' || col === 'pct') return entry.leaf;
  if (col === 'effort') return entry.leaf && entry.level >= 2;
  return true;
}

/** Columns whose editor opens at once on a single click (a menu or picker), not on a double click. */
export const CLICK_TO_EDIT: ReadonlySet<ColumnKey> = new Set<ColumnKey>([
  'status',
  'owner',
  'coOwner',
  'effort',
]);
