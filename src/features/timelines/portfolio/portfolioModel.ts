// Pure model of the portfolio timeline: from the portfolio feed (every live
// board's light rows and links) to the ordered lines of the read-only Gantt, the
// axis they sit on, and the links between them. No React.
//
// ONE SUMMARY BAR PER BOARD, derived with the engine from the board's own leaves
// (the server sends rows, not summaries): start is the earliest leaf start, end
// the latest leaf end, % the plain average of leaf %, status "late" when any
// leaf is late. Groups and items sit beneath; in Hierarchy SUB-ITEMS ARE NOT LISTED (their
// dates already shape their item's bar, and 400 boards' worth of level-3 rows
// would bury the board bars the view exists to compare).
//
// FILTERS NARROW LEAVES, THEN CONTAINERS FOLLOW: a leaf passes when it matches
// every active filter (owner, co-owner, derived status; "late" is a status
// here); a group or board shows when any leaf under it passes, and while an
// owner, co-owner or status filter is active its bar, %, status and late roll up
// from the kept leaves only (rollUp: one rule for board, group and item lines; a
// group's own status override is ignored). `narrowed` marks a line whose kept
// leaves are fewer than its total. A board filter
// is plain inclusion. ARCHIVED BOARDS ARE LEFT OUT: the home list owns archive.
//
// COLLAPSE IS BY ID, BOARDS AND GROUPS ALIKE: `collapsed` holds board ids and
// group row ids (both uuids, never colliding). A collapsed board hides its groups
// and items; a collapsed group hides its items and keeps its own line. The Levels
// buttons write the set from `portfolioLevelTree`, a virtual tree over EVERY live
// board (filters ignored) with boards at depth 1, groups at 2 and items at 3, which
// the board's own helpers (Board/levels.ts) read unchanged: level 1 = boards only,
// 2 = + groups, 3 = + items. Items are always leaves there, because sub-items are
// not listed.
//
// THE COLUMN BAND (RQ-0020) prints the board grid's owner, coOwner, status, start,
// end and pct beside each line. `portfolioColumnText` is its one text function: it
// takes a `PColumnSource` (a plain value bag, so a PLine fits it and so does a
// tabular row), and calls the board's own `personText` / `formatPct` / `formatDate`
// so the text matches the board. A board line carries its rolled-up values and, in
// the Owner column, the board's UF Key Contacts (RQ-0018): it has no owner of its own
// (`ownerId` null), so the owner and co-owner filters keep acting on rows only.
//
// TABULAR MODE (RQ-0019) is the second layout: `buildTabularLines` emits one flat row per
// LEAF task (any level 1 to 3, so sub-items ARE listed here), each a PLine plus its
// `path` [project, L1, L2, L3] (ancestors placed by level, empty where the leaf sits
// higher). It ignores collapse and applies the same filters as Hierarchy: a leaf shows
// when it matches every active one. An unfiltered board with no rows gives one row
// holding only its project name; with a row filter on, a board with no match is skipped.
// Because a TabLine is a PLine, the axis, links and windowing read it unchanged.
// `sortTabularLines` orders the filtered rows (stable, empty last).
//
// THE AXIS IS CALENDAR DAYS at a fixed pixel scale, padded to whole weeks, so
// every line shares one x scale and the sticky header never moves a bar.

import { keyContactsOf, TL_STATUSES, TL_STATUS_LABEL } from '@/domain/timelines';
import type { IsoDate, TlPerson, TlRow, TlStatus } from '@/domain/timelines';
import {
  buildTree,
  deriveAll,
  formatDate,
  fromDay,
  isViolated,
  toDay,
} from '@/features/timelines/engine';
import type { DateFormat, TlDerived } from '@/features/timelines/engine';
import type { ColumnKey, PortfolioMode } from '@/features/timelines/state';

export type { PortfolioMode };
import { formatPct, personText } from '../table/columns';
import { colorIndex } from '../gantt/paneModel';
import type { LevelTree } from '../board/levels';

export interface PBoard {
  id: string;
  name: string;
  functionalContactId: string | null;
  backendContactId: string | null;
  frontendContactId: string | null;
  position: number;
  archived: boolean;
  workingDays: number;
}

export interface PRow {
  id: string;
  boardId: string;
  parentId: string | null;
  level: 1 | 2 | 3;
  position: number;
  num: number;
  name: string;
  ownerId: string | null;
  coOwnerId: string | null;
  status: TlStatus;
  statusOverride: TlStatus | null;
  start: IsoDate | null;
  end: IsoDate | null;
  pct: number;
  milestone: boolean;
  /** The group's colour token ('tl-group-3'), as the board stores it. Absent while the API omits it. */
  color?: string | null;
}

export interface PDep {
  boardId: string;
  predId: string;
  succId: string;
  type: 'FS' | 'SS' | 'FF' | 'SF';
  lagDays: number;
}

export interface PortfolioData {
  boards: PBoard[];
  rows: PRow[];
  deps: PDep[];
}

export type StatusFilterValue = TlStatus | 'late';

export interface PortfolioFilter {
  boards: string[];
  owners: string[];
  coOwners: string[];
  statuses: StatusFilterValue[];
}

export const emptyFilter = (): PortfolioFilter => ({
  boards: [],
  owners: [],
  coOwners: [],
  statuses: [],
});

export const isFiltered = (f: PortfolioFilter): boolean =>
  f.boards.length + f.owners.length + f.coOwners.length + f.statuses.length > 0;

export interface PLine {
  key: string;
  kind: 'board' | 'group' | 'item';
  boardId: string;
  rowId: string | null;
  num: number | null;
  name: string;
  start: IsoDate | null;
  end: IsoDate | null;
  pct: number;
  status: TlStatus;
  late: boolean;
  milestone: boolean;
  /** Group and item lines: their own owner. Board lines have none (see `contacts`). */
  ownerId: string | null;
  /** Group and item lines: their own co-owner. Board lines have none. */
  coOwnerId: string | null;
  /** Board lines: the UF Key Contacts in role order, filled roles only. Rows: []. */
  contacts: readonly PContact[];
  /** 1..8: the group hue this line's bar takes. */
  hue: number;
  /** Board and group lines: whether the rows beneath are hidden. Always false on items. */
  collapsed: boolean;
  /** Board lines: groups shown beneath; group lines: items shown beneath; items: 0. */
  childCount: number;
  /** Set when a row filter hides some of this line's leaves: the bar covers `kept` of `total` tasks. */
  narrowed: { kept: number; total: number } | null;
}

interface Roll {
  start: IsoDate | null;
  end: IsoDate | null;
  pct: number;
  status: TlStatus;
  late: boolean;
}

const narrowedOf = (filtered: boolean, kept: number, total: number): PLine['narrowed'] =>
  filtered && kept < total ? { kept, total } : null;

/** Roll a set of leaves up: earliest start, latest end, mean %, status, late when any is. */
function rollUp(leaves: readonly { id: string }[], derived: ReadonlyMap<string, TlDerived>): Roll {
  let start: IsoDate | null = null;
  let end: IsoDate | null = null;
  let pct = 0;
  let late = false;
  let allDone = leaves.length > 0;
  for (const l of leaves) {
    const d = derived.get(l.id) as TlDerived;
    if (d.start !== null && (start === null || d.start < start)) start = d.start;
    if (d.end !== null && (end === null || d.end > end)) end = d.end;
    pct += d.pct;
    late = late || d.late;
    if (d.status !== 'done') allDone = false;
  }
  pct = leaves.length === 0 ? 0 : pct / leaves.length;
  const status: TlStatus =
    leaves.length === 0 || leaves.every((l) => derived.get(l.id)?.status === 'not-started')
      ? 'not-started'
      : allDone
        ? 'done'
        : leaves.every((l) => ['on-hold', 'done'].includes(derived.get(l.id)?.status ?? ''))
          ? 'on-hold'
          : 'in-progress';
  return { start, end, pct, status, late };
}

/** One filled key contact role on a board line. */
export interface PContact {
  label: string;
  personId: string;
}

const contactsOf = (board: PBoard): PContact[] =>
  keyContactsOf(board).map(({ label, personId }) => ({ label, personId }));

/** What a Portfolio column cell reads; a PLine satisfies it. */
export interface PColumnSource {
  ownerId: string | null;
  /** A board line's key contacts: the Owner cell lists them (`ownerId` is null there). */
  contacts?: readonly PContact[];
  coOwnerId: string | null;
  status: TlStatus;
  late: boolean;
  start: IsoDate | null;
  end: IsoDate | null;
  pct: number;
}

export interface PColumnCtx {
  people: ReadonlyMap<string, TlPerson>;
  dateFormat: DateFormat;
}

/**
 * The plain text of one Portfolio band column for one line; '' for no value or for
 * a key the band does not offer. Status adds " \u00b7 Late" as the board's does.
 */
export function portfolioColumnText(
  key: ColumnKey,
  source: PColumnSource,
  ctx: PColumnCtx,
): string {
  switch (key) {
    case 'owner':
      if (source.contacts !== undefined && source.contacts.length > 0) {
        return source.contacts.map((c) => personText(c.personId, ctx.people)).join(', ');
      }
      return personText(source.ownerId, ctx.people);
    case 'coOwner':
      return personText(source.coOwnerId, ctx.people);
    case 'status':
      return source.late
        ? `${TL_STATUS_LABEL[source.status]} \u00b7 Late`
        : TL_STATUS_LABEL[source.status];
    case 'start':
      return formatDate(source.start, ctx.dateFormat);
    case 'end':
      return formatDate(source.end, ctx.dateFormat);
    case 'pct':
      return formatPct(source.pct);
    default:
      return '';
  }
}

const TL_STATUS_ORDER: readonly TlStatus[] = TL_STATUSES;

const asRow = (r: PRow): TlRow => ({
  ...r,
  color: null,
  effortTenths: null,
  tags: [],
  adoId: null,
  adoSnapshot: null,
  legacyId: null,
  updatedRev: 0,
  deletedAt: null,
});

/** FALLBACK ONLY, for rows whose payload carries no `color` at all: the board's own token wins. */
const hueOf = (i: number): number => (i % 8) + 1;

function matchesLeaf(r: PRow, d: TlDerived, f: PortfolioFilter): boolean {
  if (f.owners.length > 0 && !(r.ownerId !== null && f.owners.includes(r.ownerId))) return false;
  if (f.coOwners.length > 0 && !(r.coOwnerId !== null && f.coOwners.includes(r.coOwnerId)))
    return false;
  if (f.statuses.length > 0) {
    const ok = f.statuses.some((s) => (s === 'late' ? d.late : d.status === s));
    if (!ok) return false;
  }
  return true;
}

export function buildPortfolioLines(
  data: PortfolioData,
  filter: PortfolioFilter,
  collapsed: ReadonlySet<string>,
  today: IsoDate,
): PLine[] {
  const out: PLine[] = [];
  const rowFiltered = filter.owners.length + filter.coOwners.length + filter.statuses.length > 0;
  const boards = data.boards
    .filter((b) => !b.archived && (filter.boards.length === 0 || filter.boards.includes(b.id)))
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));

  const rowsByBoard = new Map<string, PRow[]>();
  for (const r of data.rows) {
    const list = rowsByBoard.get(r.boardId);
    if (list) list.push(r);
    else rowsByBoard.set(r.boardId, [r]);
  }

  for (const board of boards) {
    const rows = rowsByBoard.get(board.id) ?? [];
    const tree = buildTree(rows.map(asRow));
    const derived = deriveAll(tree, today, board.workingDays);
    const byId = new Map(rows.map((r) => [r.id, r]));

    const passes = (id: string): boolean => {
      if (!rowFiltered) return true;
      return tree.leavesOf(id).some((l) => {
        const r = byId.get(l.id);
        const d = derived.get(l.id);
        return r !== undefined && d !== undefined && matchesLeaf(r, d, filter);
      });
    };

    const leaves = tree.order.filter((r) => tree.isLeaf(r.id));
    const kept = leaves.filter((l) => {
      const r = byId.get(l.id);
      const d = derived.get(l.id);
      return r !== undefined && d !== undefined && (!rowFiltered || matchesLeaf(r, d, filter));
    });
    if (rowFiltered && kept.length === 0) continue;

    const boardRoll = rollUp(kept, derived);
    const { start, end, pct, status, late } = boardRoll;
    const boardNarrowed = narrowedOf(rowFiltered, kept.length, leaves.length);

    const groups = (tree.children.get(null) ?? []).filter((g) => passes(g.id));
    const isCollapsed = collapsed.has(board.id);
    out.push({
      key: `b:${board.id}`,
      kind: 'board',
      boardId: board.id,
      rowId: null,
      num: null,
      name: board.name,
      start,
      end,
      pct,
      status,
      late,
      milestone: false,
      ownerId: null,
      coOwnerId: null,
      contacts: contactsOf(board),
      hue: 8,
      collapsed: isCollapsed,
      childCount: groups.length,
      narrowed: boardNarrowed,
    });
    if (isCollapsed) continue;

    groups.forEach((g, gi) => {
      const groupColor = (byId.get(g.id) as PRow).color;
      const items = (tree.children.get(g.id) ?? []).filter((item) => passes(item.id));
      const pushRow = (r: TlRow, kind: 'group' | 'item'): void => {
        const d = derived.get(r.id) as TlDerived;
        const src = byId.get(r.id) as PRow;
        // A filtered container rolls up from its kept leaves, as the board line does.
        let roll: Roll | null = null;
        let narrowed: PLine['narrowed'] = null;
        if (rowFiltered && !d.leaf) {
          const all = tree.leavesOf(r.id);
          const keptHere = all.filter((l) => {
            const lr = byId.get(l.id);
            const ld = derived.get(l.id);
            return lr !== undefined && ld !== undefined && matchesLeaf(lr, ld, filter);
          });
          roll = rollUp(keptHere, derived);
          narrowed = narrowedOf(true, keptHere.length, all.length);
        }
        out.push({
          key: `r:${r.id}`,
          kind,
          boardId: board.id,
          rowId: r.id,
          num: r.num,
          name: r.name,
          start: roll ? roll.start : d.start,
          end: roll ? roll.end : d.end,
          pct: roll ? roll.pct : d.pct,
          status: roll ? roll.status : d.status,
          late: roll ? roll.late : d.late,
          milestone: src.milestone && d.leaf,
          ownerId: src.ownerId,
          coOwnerId: src.coOwnerId,
          contacts: [],
          // THE GROUP'S OWN TOKEN, as the board's Gantt reads it (colorIndex: slate when unset),
          // so a group keeps its hue across the board and the portfolio.
          hue: groupColor === undefined ? hueOf(gi) : colorIndex(groupColor),
          collapsed: kind === 'group' && collapsed.has(r.id),
          childCount: kind === 'group' ? items.length : 0,
          narrowed,
        });
      };
      pushRow(g, 'group');
      if (collapsed.has(g.id)) return;
      for (const item of items) pushRow(item, 'item');
    });
  }
  return out;
}

/**
 * The portfolio as a tree for the Levels buttons (Board/levels.ts): every live
 * board at depth 1, its groups at 2, their items at 3, in display order. Filters
 * are ignored, so a level press applies to every board. Archived boards and their
 * rows are left out. Items are always leaves (sub-items are not listed); a board
 * with no groups and a group with no items are leaves too.
 */
export function portfolioLevelTree(data: PortfolioData): LevelTree {
  const order: { id: string; level: number }[] = [];
  const containers = new Set<string>();
  const boards = data.boards
    .filter((b) => !b.archived)
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const rowsByBoard = new Map<string, PRow[]>();
  for (const r of data.rows) {
    const list = rowsByBoard.get(r.boardId);
    if (list) list.push(r);
    else rowsByBoard.set(r.boardId, [r]);
  }
  for (const board of boards) {
    const tree = buildTree((rowsByBoard.get(board.id) ?? []).map(asRow));
    const groups = tree.children.get(null) ?? [];
    order.push({ id: board.id, level: 1 });
    if (groups.length > 0) containers.add(board.id);
    for (const g of groups) {
      const items = tree.children.get(g.id) ?? [];
      order.push({ id: g.id, level: 2 });
      if (items.length > 0) containers.add(g.id);
      for (const item of items) order.push({ id: item.id, level: 3 });
    }
  }
  return { order, isLeaf: (id) => !containers.has(id) };
}

// ---------------------------------------------------------------------------
// Tabular mode (RQ-0019)
// ---------------------------------------------------------------------------

/** One flat row: a leaf's PLine plus its ancestry. A board with no rows is a 'board' row holding its name only. */
export interface TabLine extends PLine {
  /** [project, L1, L2, L3]: '' where the row sits above that level. */
  path: [string, string, string, string];
}

export const TAB_PATH_HEADERS = ['Project', 'L1', 'L2', 'L3'] as const;

export function buildTabularLines(
  data: PortfolioData,
  filter: PortfolioFilter,
  today: IsoDate,
): TabLine[] {
  const out: TabLine[] = [];
  const rowFiltered = filter.owners.length + filter.coOwners.length + filter.statuses.length > 0;
  const boards = data.boards
    .filter((b) => !b.archived && (filter.boards.length === 0 || filter.boards.includes(b.id)))
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
  const rowsByBoard = new Map<string, PRow[]>();
  for (const r of data.rows) {
    const list = rowsByBoard.get(r.boardId);
    if (list) list.push(r);
    else rowsByBoard.set(r.boardId, [r]);
  }

  for (const board of boards) {
    const rows = rowsByBoard.get(board.id) ?? [];
    const tree = buildTree(rows.map(asRow));
    const derived = deriveAll(tree, today, board.workingDays);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const start = out.length;

    for (const l of tree.order) {
      if (!tree.isLeaf(l.id)) continue;
      const r = byId.get(l.id);
      const d = derived.get(l.id);
      if (r === undefined || d === undefined) continue;
      if (rowFiltered && !matchesLeaf(r, d, filter)) continue;
      const path: [string, string, string, string] = [board.name, '', '', ''];
      let cur: PRow | undefined = r;
      let guard = 0;
      while (cur !== undefined && guard++ < 4) {
        path[cur.level] = cur.name;
        cur = cur.parentId === null ? undefined : byId.get(cur.parentId);
      }
      const top = r.parentId === null ? r : topOf(r, byId);
      const color = top.color;
      out.push({
        key: `r:${r.id}`,
        kind: 'item',
        boardId: board.id,
        rowId: r.id,
        num: r.num,
        name: r.name,
        start: d.start,
        end: d.end,
        pct: d.pct,
        status: d.status,
        late: d.late,
        milestone: r.milestone,
        ownerId: r.ownerId,
        coOwnerId: r.coOwnerId,
        contacts: [],
        hue: color === undefined ? hueOf(0) : colorIndex(color),
        collapsed: false,
        childCount: 0,
        narrowed: null,
        path,
      });
    }

    if (out.length === start && !rowFiltered) {
      out.push({
        key: `b:${board.id}`,
        kind: 'board',
        boardId: board.id,
        rowId: null,
        num: null,
        name: board.name,
        start: null,
        end: null,
        pct: 0,
        status: 'not-started',
        late: false,
        milestone: false,
        ownerId: null,
        coOwnerId: null,
        contacts: contactsOf(board),
        hue: 8,
        collapsed: false,
        childCount: 0,
        narrowed: null,
        path: [board.name, '', '', ''],
      });
    }
  }
  return out;
}

function topOf(r: PRow, byId: ReadonlyMap<string, PRow>): PRow {
  let cur = r;
  let guard = 0;
  while (cur.parentId !== null && guard++ < 4) {
    const up = byId.get(cur.parentId);
    if (up === undefined) break;
    cur = up;
  }
  return cur;
}

export type TabSortKey = 'project' | 'owner' | 'start' | 'end' | 'status';
export type TabSortDir = 'asc' | 'desc';

/**
 * The rows ordered by one column. Stable; rows with no value in that column always come
 * last, whichever the direction. Project orders by the project name only, so the rows of
 * one project keep their tree order. A board with no rows has no owner, dates or status
 * of its own to sort by, so it sorts as empty.
 */
export function sortTabularLines(
  lines: readonly TabLine[],
  key: TabSortKey,
  dir: TabSortDir,
  people: ReadonlyMap<string, TlPerson>,
): TabLine[] {
  const value = (l: TabLine): string | number | null => {
    if (key === 'project') return l.path[0].toLowerCase();
    if (l.kind === 'board') return null;
    if (key === 'owner') {
      const t = personText(l.ownerId, people);
      return t === '' ? null : t.toLowerCase();
    }
    if (key === 'start') return l.start;
    if (key === 'end') return l.end;
    return TL_STATUS_ORDER.indexOf(l.status);
  };
  const sign = dir === 'asc' ? 1 : -1;
  return lines
    .map((l, i) => ({ l, i, v: value(l) }))
    .sort((a, b) => {
      if (a.v === null || b.v === null) {
        if (a.v === b.v) return a.i - b.i;
        return a.v === null ? 1 : -1;
      }
      const c = a.v < b.v ? -1 : a.v > b.v ? 1 : 0;
      return c !== 0 ? c * sign : a.i - b.i;
    })
    .map((x) => x.l);
}

// ---------------------------------------------------------------------------
// Axis
// ---------------------------------------------------------------------------

export const PX_PER_DAY = 3;
const MIN_PPD = 2;
const MAX_PPD = 24;

/** Pixels per day that make `days` fill `available` px (clamped; below MIN_PPD the scroller scrolls). */
export function fitPpd(days: number, available: number): number {
  if (days <= 0 || available <= 0) return PX_PER_DAY;
  return Math.min(MAX_PPD, Math.max(MIN_PPD, available / days));
}

export interface PAxis {
  ppd: number;
  /** Day number of the first (Monday) column. */
  day0: number;
  days: number;
  width: number;
  weeks: { x: number; label: string }[];
  months: { x: number; width: number; label: string }[];
  todayX: number | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const mondayOn = (n: number): number => n - ((((n + 3) % 7) + 7) % 7);

/** Axis over the dated lines, padded to whole weeks; null when nothing has a date. */
export function buildPortfolioAxis(
  lines: readonly PLine[],
  today: IsoDate,
  ppd = PX_PER_DAY,
  /** The visible timeline width: a short span runs on to fill it, as the board's axis does. */
  minWidth = 0,
): PAxis | null {
  let min: number | null = null;
  let max: number | null = null;
  for (const l of lines) {
    const s = l.start ?? l.end;
    const e = l.end ?? l.start;
    if (s === null || e === null) continue;
    const a = toDay(s);
    const b = toDay(e);
    if (min === null || a < min) min = a;
    if (max === null || b > max) max = b;
  }
  if (min === null || max === null) return null;
  const day0 = mondayOn(min);
  const days = Math.ceil(Math.max(max - day0 + 1, minWidth / ppd) / 7) * 7;
  const weeks: PAxis['weeks'] = [];
  for (let i = 0; i < days; i += 7) {
    const iso = fromDay(day0 + i);
    weeks.push({ x: i * ppd, label: `${Number(iso.slice(8, 10))}` });
  }
  const months: PAxis['months'] = [];
  let lastKey = '';
  for (let i = 0; i < days; i += 1) {
    const key = fromDay(day0 + i).slice(0, 7);
    if (key === lastKey) {
      months[months.length - 1].width += ppd;
    } else {
      lastKey = key;
      months.push({
        x: i * ppd,
        width: ppd,
        label: `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`,
      });
    }
  }
  const t = toDay(today);
  return {
    ppd,
    day0,
    days,
    width: days * ppd,
    weeks,
    months,
    todayX: t >= day0 && t < day0 + days ? (t - day0) * ppd : null,
  };
}

/** The bar's x and width for a line, or null with no dates. A single date is a one-day bar. */
export function barBox(
  axis: PAxis,
  l: Pick<PLine, 'start' | 'end'>,
  ppd = axis.ppd,
): { x: number; w: number } | null {
  const s = l.start ?? l.end;
  const e = l.end ?? l.start;
  if (s === null || e === null) return null;
  const a = toDay(s);
  const b = Math.max(a, toDay(e));
  return { x: (a - axis.day0) * ppd, w: (b - a + 1) * ppd };
}

export interface PLink {
  key: string;
  /** Pred bar end to succ bar start, row indexes into `lines`. */
  fromRow: number;
  toRow: number;
  x1: number;
  x2: number;
  violated: boolean;
}

/** Links between lines that are both on screen. Board rows carry none. */
export function buildLinks(
  lines: readonly PLine[],
  deps: readonly PDep[],
  axis: PAxis,
  data: PortfolioData,
): PLink[] {
  const index = new Map<string, number>();
  lines.forEach((l, i) => {
    if (l.rowId !== null) index.set(l.rowId, i);
  });
  const mask = new Map(data.boards.map((b) => [b.id, b.workingDays]));
  const out: PLink[] = [];
  deps.forEach((d, n) => {
    const a = index.get(d.predId);
    const b = index.get(d.succId);
    if (a === undefined || b === undefined) return;
    const pa = barBox(axis, lines[a]);
    const sb = barBox(axis, lines[b]);
    if (!pa || !sb) return;
    const violated = isViolated(
      { start: lines[a].start, end: lines[a].end },
      { start: lines[b].start, end: lines[b].end },
      d,
      mask.get(d.boardId),
    );
    out.push({
      key: `${d.predId}>${d.succId}:${n}`,
      fromRow: a,
      toRow: b,
      x1: pa.x + pa.w,
      x2: sb.x,
      violated,
    });
  });
  return out;
}

/** Chunks of `size` line indexes, for windowed rendering. */
export function chunkRanges(count: number, size: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (let from = 0; from < count; from += size)
    out.push({ from, to: Math.min(count, from + size) });
  return out;
}
