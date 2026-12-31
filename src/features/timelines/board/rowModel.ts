/**
 * The board's row model: the one ordered list of rows that the table pane and
 * the Gantt pane both render, with each entry's kind, height and top offset.
 *
 * ONE LIST, TWO PANES. Rows align across the panes by construction: both map
 * over these entries at these heights inside one scroller (design.md §3.3),
 * so neither pane may add, drop or reorder a row on its own. A pane that has
 * nothing to draw for an entry (the Gantt for an add row) still renders an
 * empty box of `height`.
 *
 * FILTERS RECOMPUTE ROLL-UPS. Under a filter a container shows when any of its
 * leaves matches, collapse is ignored, and container values are derived from
 * the visible leaves only (plan §3.5), so `derived` here is not the store's
 * `derived` while a filter is on. Panes read values from `entry.d`, never from
 * the store directly.
 *
 * SORT IS PER SIBLING LIST. Each level sorts among its siblings and parents stay
 * above their children; blanks go last in both directions (plan §3.5).
 *
 * PURE. `buildRowModel` takes plain inputs and is tested on its own; the hook
 * only gathers them from the stores and memoises.
 */

import type { IsoDate, TlLevel, TlPerson, TlRow, TlStatus } from '@/domain/timelines';
import {
  compareValues,
  deriveAll,
  isFilterActive,
  leafMatches,
  rowSprintDate,
} from '@/features/timelines/engine';
import type { TlDerived, TlFilter, TlTree } from '@/features/timelines/engine';
import type { ColumnKey, SortState } from '@/features/timelines/state';

export const ROW_H = 32;
export const GROUP_H = 36;

export interface Rollup {
  start: IsoDate | null;
  end: IsoDate | null;
  /** Plain average over visible leaves, or null with none. */
  pct: number | null;
  effortTenths: number | null;
  counts: Record<TlStatus, number>;
  late: number;
  leaves: number;
}

interface EntryBase {
  /** Stable React key, unique across kinds. */
  key: string;
  top: number;
  height: number;
}

export interface RowEntry extends EntryBase {
  kind: 'row';
  row: TlRow;
  d: TlDerived;
  level: TlLevel;
  leaf: boolean;
  hasChildren: boolean;
  /** Children shown (always true while a filter is active). */
  expanded: boolean;
  /** 1-based position among visible siblings, and their count (aria-posinset/setsize). */
  posinset: number;
  setsize: number;
  /** The level-1 ancestor (itself for a group): its colour drives the bar. */
  groupId: string;
}

export interface AddEntry extends EntryBase {
  kind: 'add';
  groupId: string;
}

export interface FooterEntry extends EntryBase {
  kind: 'footer';
  groupId: string;
  rollup: Rollup;
}

export interface AddGroupEntry extends EntryBase {
  kind: 'add-group';
}

export type Entry = RowEntry | AddEntry | FooterEntry | AddGroupEntry;

/** Entry minus `top`, distributed over the union so each kind keeps its fields. */
type WithoutTop<T> = T extends unknown ? Omit<T, 'top'> : never;

export interface RowModel {
  entries: Entry[];
  /** Row id → index into `entries`. */
  indexOf: ReadonlyMap<string, number>;
  totalHeight: number;
  /** Values the panes show: filtered roll-ups while a filter is active. */
  derived: ReadonlyMap<string, TlDerived>;
  filterActive: boolean;
  /** Visible leaves / all leaves, for "14 of 120 rows shown". */
  shownLeaves: number;
  totalLeaves: number;
}

export interface RowModelInput {
  tree: TlTree;
  derived: ReadonlyMap<string, TlDerived>;
  people: ReadonlyMap<string, TlPerson>;
  today: IsoDate;
  workingDays: number;
  filter: TlFilter;
  collapsed: ReadonlySet<string>;
  sort: SortState | null;
  /** Writers get add rows and the add-group row. */
  canEdit: boolean;
}

const STATUS_ORDER: Record<TlStatus, number> = {
  'not-started': 0,
  'in-progress': 1,
  'on-hold': 2,
  done: 3,
};

/** The value a column sorts by. Blank (null/'') sorts last in both directions. */
export function sortValue(
  row: TlRow,
  d: TlDerived,
  column: ColumnKey,
  people: ReadonlyMap<string, TlPerson>,
): unknown {
  switch (column) {
    case 'num':
      return row.num;
    case 'name':
      return row.name;
    case 'owner':
      return people.get(row.ownerId ?? '')?.name ?? null;
    case 'coOwner':
      return people.get(row.coOwnerId ?? '')?.name ?? null;
    case 'status':
      return STATUS_ORDER[d.status];
    case 'start':
      return d.start;
    case 'end':
      return d.end ?? d.start;
    case 'sprint':
      return rowSprintDate(d);
    case 'duration':
      return d.durationDays;
    case 'daysLeft':
      return d.daysLeft;
    case 'pct':
      return d.pct;
    case 'effort':
      return d.effortTenths;
    case 'tags':
      return row.tags.length > 0 ? row.tags.join(';') : null;
    case 'ado':
      return row.adoId;
    case 'predecessors':
    case 'successors':
    case 'devops':
      return null;
  }
}

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || v === '';
}

function emptyCounts(): Record<TlStatus, number> {
  return { 'not-started': 0, 'in-progress': 0, 'on-hold': 0, done: 0 };
}

function rollupOf(leaves: readonly TlRow[], derived: ReadonlyMap<string, TlDerived>): Rollup {
  const counts = emptyCounts();
  let start: IsoDate | null = null;
  let end: IsoDate | null = null;
  let pctSum = 0;
  let effort = 0;
  let late = 0;
  for (const leaf of leaves) {
    const d = derived.get(leaf.id);
    if (!d) continue;
    counts[d.status] += 1;
    if (d.late) late += 1;
    pctSum += d.pct;
    if (d.effortTenths !== null && d.effortTenths > 0) effort += d.effortTenths;
    if (d.start !== null && (start === null || d.start < start)) start = d.start;
    if (d.end !== null && (end === null || d.end > end)) end = d.end;
  }
  return {
    start,
    end,
    pct: leaves.length > 0 ? Math.round(pctSum / leaves.length) : null,
    effortTenths: effort > 0 ? effort : null,
    counts,
    late,
    leaves: leaves.length,
  };
}

/** Filter, derived values and sibling order: what buildRowModel and boardRows share. */
function orderingOf(input: RowModelInput) {
  const { tree, people, filter, sort } = input;
  const filterActive = isFilterActive(filter);
  const peopleMap = people as Map<string, TlPerson>;

  const matches = (row: TlRow): boolean => {
    const d = input.derived.get(row.id);
    return d !== undefined && leafMatches(row, d, filter, peopleMap);
  };
  const derived: ReadonlyMap<string, TlDerived> = filterActive
    ? deriveAll(tree, input.today, input.workingDays, matches)
    : input.derived;

  const shows = (row: TlRow): boolean =>
    !filterActive || (tree.isLeaf(row.id) ? matches(row) : tree.leavesOf(row.id).some(matches));

  const ordered = (parentId: string | null): TlRow[] => {
    const kids = (tree.children.get(parentId) ?? []).filter(shows);
    if (!sort) return kids;
    const dir = sort.direction === 'asc' ? 1 : -1;
    return [...kids].sort((a, b) => {
      const da = derived.get(a.id);
      const db = derived.get(b.id);
      if (!da || !db) return 0;
      const va = sortValue(a, da, sort.column, people);
      const vb = sortValue(b, db, sort.column, people);
      const ba = isBlank(va);
      const bb = isBlank(vb);
      if (ba || bb) return ba && bb ? a.position - b.position : ba ? 1 : -1;
      return compareValues(va, vb) * dir || a.position - b.position;
    });
  };
  return { filterActive, derived, shows, ordered };
}

/**
 * Every row the board has, in board order, collapsed groups included: the rows
 * the filter shows, sorted as the table sorts, walked depth-first. In-app find
 * (findModel.ts) searches this, not the entries, so it reaches rows that a
 * collapsed group or the row window leaves out.
 */
export function boardRows(input: RowModelInput): { row: TlRow; d: TlDerived }[] {
  const { derived, ordered } = orderingOf(input);
  const out: { row: TlRow; d: TlDerived }[] = [];
  const walk = (parentId: string | null): void => {
    for (const row of ordered(parentId)) {
      const d = derived.get(row.id);
      if (!d) continue;
      out.push({ row, d });
      walk(row.id);
    }
  };
  walk(null);
  return out;
}

export function buildRowModel(input: RowModelInput): RowModel {
  const { tree, collapsed, canEdit } = input;
  const { filterActive, derived, shows, ordered } = orderingOf(input);

  const entries: Entry[] = [];
  const indexOf = new Map<string, number>();
  let top = 0;
  const push = (e: WithoutTop<Entry>): void => {
    const entry = { ...e, top } as Entry;
    if (entry.kind === 'row') indexOf.set(entry.row.id, entries.length);
    entries.push(entry);
    top += e.height;
  };

  const walk = (parentId: string | null, groupId: string | null): void => {
    const kids = ordered(parentId);
    kids.forEach((row, i) => {
      const leaf = tree.isLeaf(row.id);
      const hasChildren = !leaf;
      const expanded = hasChildren && (filterActive || !collapsed.has(row.id));
      const gid = groupId ?? row.id;
      const d = derived.get(row.id);
      if (!d) return;
      push({
        kind: 'row',
        key: `r:${row.id}`,
        height: row.level === 1 ? GROUP_H : ROW_H,
        row,
        d,
        level: row.level,
        leaf,
        hasChildren,
        expanded,
        posinset: i + 1,
        setsize: kids.length,
        groupId: gid,
      });
      if (expanded) walk(row.id, gid);
      if (row.level === 1 && (expanded || leaf)) {
        if (canEdit) push({ kind: 'add', key: `a:${row.id}`, height: ROW_H, groupId: row.id });
        const visibleLeaves = tree.leavesOf(row.id).filter((l) => l.id !== row.id && shows(l));
        push({
          kind: 'footer',
          key: `f:${row.id}`,
          height: ROW_H,
          groupId: row.id,
          rollup: rollupOf(visibleLeaves, derived),
        });
      }
    });
  };
  walk(null, null);
  if (canEdit) push({ kind: 'add-group', key: 'add-group', height: ROW_H });

  let totalLeaves = 0;
  let shownLeaves = 0;
  for (const row of tree.order) {
    if (!tree.isLeaf(row.id) || row.level === 1) continue;
    totalLeaves += 1;
    if (shows(row)) shownLeaves += 1;
  }

  return { entries, indexOf, totalHeight: top, derived, filterActive, shownLeaves, totalLeaves };
}
