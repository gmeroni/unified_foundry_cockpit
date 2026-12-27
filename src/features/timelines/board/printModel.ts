// The print header's words (RQ-0013, design.md §4.9): what selection produced
// this page. Pure: the person's live view prefs, the board name, the people map
// and "now" in, header lines out. BoardPrintHeader renders them; the board menu's
// "Print / Export PDF…" uses `fileName` as the document title while it prints.
//
// IT DESCRIBES THE SCREEN, NOT A CONFIGURATION. Every line reads the same prefs
// the row model and the panes read (viewPrefs.ts, plan D15), so the header cannot
// claim a filter the rows do not show:
//   - columns are `visibleColumns` in the person's order with their labels (DevOps
//     only for cockpit readers). Split prints ID and Name beside the Gantt and
//     Gantt prints Name beside it, as the panes do, and `columnsNote` says so;
//   - the level reuses `shownLevel`, over collapsed ids that still name a
//     container, so a stale id from a deleted row does not turn "Level 1" into
//     "Custom". UNDER A FILTER COLLAPSE IS IGNORED (rowModel.ts, plan §3.5): every
//     matching row shows, and the line says that instead of a level it does not
//     honour;
//   - filters are `filterParts`, the same phrases as the filtered-empty state.
//
// TIME IS THE WORKSPACE'S ZONE (Europe/Rome by default), the date in the person's
// format; the file name uses ISO so it sorts.

import type { TlPerson } from '@/domain/timelines';
import { formatDate, isFilterActive } from '@/features/timelines/engine';
import type { DateFormat, TlFilter, TlTree } from '@/features/timelines/engine';
import type { ColumnKey, SortState, ViewMode } from '@/features/timelines/state';
import { COLUMN_BY_KEY, visibleColumns } from '../table/columns';
import { filterParts } from '../table/filterValues';
import { plural } from '../ui/toastModel';
import { shownLevel } from './levels';

export interface PrintInput {
  boardName: string;
  now: Date;
  /** IANA zone the export time is told in; the workspace's (Europe/Rome). */
  timeZone: string;
  dateFormat: DateFormat;
  view: ViewMode;
  filter: TlFilter;
  people: ReadonlyMap<string, TlPerson>;
  hiddenColumns: readonly ColumnKey[];
  /** The person's column order (table/columnOrder.ts); catalogue order when absent or empty. */
  columnOrder?: readonly ColumnKey[];
  cockpit: boolean;
  collapsed: readonly string[];
  tree: TlTree;
  sort: SortState | null;
}

export interface PrintSummary {
  title: string;
  /** "22/12/26 17:05": the person's date format, 24-hour time in `timeZone`. */
  exportedAt: string;
  view: string;
  /** One phrase per filter, or ["No filters"]. */
  filters: string[];
  /** Column labels in screen order. */
  columns: string[];
  /** Why the list is shorter than the Columns menu (Split, Gantt), else null. */
  columnsNote: string | null;
  levels: string;
  sort: string;
  /** "<board> - yyyy-mm-dd", safe as a file name. */
  fileName: string;
}

const VIEW_LABEL: Record<ViewMode, string> = { table: 'Table', split: 'Split', gantt: 'Gantt' };

/** yyyy-mm-dd and HH:mm of an instant in `timeZone`; the UTC reading if the zone is unknown. */
export function zonedParts(now: Date, timeZone: string): { day: string; time: string } {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const get = (t: Intl.DateTimeFormatPartTypes): string =>
      parts.find((p) => p.type === t)?.value ?? '';
    return {
      day: `${get('year')}-${get('month')}-${get('day')}`,
      time: `${get('hour')}:${get('minute')}`,
    };
  } catch {
    const iso = now.toISOString();
    return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
  }
}

/**
 * A board name as a file-name stem: characters Windows, macOS and the browsers'
 * save dialogs refuse become spaces, runs of space collapse, at most 100 chars.
 */
export function safeFileStem(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return cleaned.slice(0, 100).trim() || 'Board';
}

/** "<board> - yyyy-mm-dd": the PDF file name Chromium and Edge take from the document title. */
export function printFileName(boardName: string, now: Date, timeZone: string): string {
  return `${safeFileStem(boardName.trim() || 'Untitled board')} - ${zonedParts(now, timeZone).day}`;
}

function levelsLine(input: PrintInput): string {
  if (isFilterActive(input.filter))
    return 'All matching rows shown (collapse is off while a filter is on)';
  const { tree } = input;
  const live = input.collapsed.filter((id) => tree.byId.has(id) && !tree.isLeaf(id));
  const level = shownLevel(tree, live);
  if (level === 1) return 'Level 1 shown';
  if (level === 2) return 'Levels 1-2 shown';
  if (level === 3) return 'All levels shown';
  return `Custom collapse (${plural(live.length, 'row')} collapsed)`;
}

function columnsOf(input: PrintInput): { columns: ColumnKey[]; note: string | null } {
  if (input.view === 'split')
    return { columns: ['num', 'name'], note: 'beside the Gantt; Table view prints every column' };
  if (input.view === 'gantt')
    return { columns: ['name'], note: 'beside the Gantt; Table view prints every column' };
  return {
    columns: visibleColumns(input.hiddenColumns, {
      cockpit: input.cockpit,
      order: input.columnOrder,
    }),
    note: null,
  };
}

export function printSummary(input: PrintInput): PrintSummary {
  const title = input.boardName.trim() || 'Untitled board';
  const { day, time } = zonedParts(input.now, input.timeZone);
  const filters = filterParts(input.filter, input.people, input.dateFormat);
  const { columns, note } = columnsOf(input);
  const sort = input.sort
    ? `${COLUMN_BY_KEY.get(input.sort.column)?.label ?? input.sort.column}, ${
        input.sort.direction === 'asc' ? 'ascending' : 'descending'
      }`
    : 'Board order';
  return {
    title,
    exportedAt: `${formatDate(day, input.dateFormat)} ${time}`,
    view: VIEW_LABEL[input.view],
    filters: filters.length > 0 ? filters : ['No filters'],
    columns: columns.map((k) => COLUMN_BY_KEY.get(k)?.label ?? k),
    columnsNote: note,
    levels: levelsLine(input),
    sort,
    fileName: printFileName(title, input.now, input.timeZone),
  };
}
