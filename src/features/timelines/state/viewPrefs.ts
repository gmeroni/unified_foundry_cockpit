// Per-user view preferences, stored in localStorage and validated on every read,
// plus the URL form of a filter. Pure: no React, no window; the storage is passed
// in. useViewPrefs.ts is the thin hook over it.
//
// NOT SHARED DATA (plan D15). Collapse state, column widths, zoom, the last
// filter and the date format are one person's view of a board, so they live in
// the browser keyed `tl:{sub}:{boardId}` (and `tl:{sub}:prefs` across boards) and
// never touch the server. The planning tool this replaces shared `collapsed`
// between users; that is a known bug, not a feature.
//
// VALIDATE ON READ, ALWAYS. localStorage outlives the code that wrote it: a
// column renamed in a release, a hand-edited value, a zoom of 40. Every field is
// checked and falls back to its default on its own, so one bad field costs that
// field and not the person's whole layout. Unknown columns are dropped, zoom is
// clamped to 0.4..8 and the split width to 160..640; a colourBy that is not
// one of the three modes (or absent, from before RQ-0006) reads as 'status'.
//
// THE URL FILTER WINS. A link carrying filter parameters is a deliberate act (a
// colleague sent it), the stored filter is a habit. resolveInitialFilter picks
// the URL's whenever it carries any, and pruneFilter then drops people who no
// longer exist so a restored filter never shows an empty board for a reason the
// person cannot see.
//
// A NEW COLUMN STARTS HIDDEN FOR EVERYONE WHO ALREADY CHOSE. `hiddenColumns` lists
// what is OFF, so a column added in a release would appear for every stored
// layout. `columnsVersion` records the catalogue a stored list was chosen
// against (none = 1), and COLUMNS_ADDED names what each version introduced: on
// read, a list from an older version gets those keys appended. A later column
// bumps COLUMNS_VERSION and adds one entry; nothing else changes.
//
// THE PORTFOLIO MODE (RQ-0019) is `portfolioMode`: 'hierarchy' unless the stored value is
// exactly 'tabular', so records written before it existed read as hierarchy.
//
// THE PORTFOLIO'S SCALE is `portfolioScale`, a scale and zoom checked like the board's, or
// null for Fit (the default, and what an unknown value reads as).
//
// THE PORTFOLIO'S COLUMNS (RQ-0020) are one more per-user list in UserPrefs,
// `portfolioHiddenColumns`, in the same "list what is off" form and sanitised
// against `PORTFOLIO_COLUMN_KEYS` (owner, coOwner, status, start, end, pct). The
// factory set hides all six; a record without the field reads as the factory set.
//
// COLUMN ORDER IS ONE MORE LIST PER SURFACE (`columnOrder` per board,
// `portfolioColumnOrder` and `lastColumns.order` per person): known keys, deduplicated, in
// the person's order; anything else is dropped and a missing list reads as [] (catalogue
// order). table/columnOrder.ts owns what the list means.
//
// THE LAST CHOICE CARRIES ACROSS BOARDS (RQ-0007). Picking columns on one board
// also stores the set in UserPrefs (`lastColumns`), and a board with no stored
// prefs starts from it rather than from the factory default. A board the person
// has stored prefs for keeps its own set.

import { TL_STATUSES } from '@/domain/timelines';
import { isColourMode } from '@/features/timelines/engine';
import type { DateFormat, TlFilter } from '@/features/timelines/engine';
import type { ColumnKey, SortState, TimeScale, UserPrefs, ViewMode, ViewPrefs } from './types';

export const COLUMN_KEYS: readonly ColumnKey[] = [
  'num',
  'name',
  'owner',
  'coOwner',
  'status',
  'start',
  'end',
  'duration',
  'daysLeft',
  'pct',
  'effort',
  'predecessors',
  'successors',
  'tags',
  'ado',
  'sprint',
  'devops',
];

const VIEWS: readonly ViewMode[] = ['split', 'table', 'gantt'];
const SCALES: readonly TimeScale[] = ['day', 'week', 'month', 'quarter', 'year'];
const DATE_FORMATS: readonly DateFormat[] = ['dmy2', 'dmy', 'dMy', 'dMy2', 'mdy', 'iso'];

/** The column catalogue version this build writes. */
export const COLUMNS_VERSION = 2;

/** The columns each catalogue version introduced; they start hidden for older stored lists. */
export const COLUMNS_ADDED: readonly { version: number; key: ColumnKey }[] = [
  { version: 2, key: 'successors' },
];

/** The factory hidden set: what a person with no stored choice does not see. */
export const DEFAULT_HIDDEN_COLUMNS: readonly ColumnKey[] = ['ado', 'devops', 'successors'];

/** The board columns the Portfolio band can show (RQ-0020), in the order its menu lists them. */
export const PORTFOLIO_COLUMN_KEYS: readonly ColumnKey[] = [
  'owner',
  'coOwner',
  'status',
  'start',
  'end',
  'pct',
];

/** The Portfolio factory set: every band column off, so the view reads as it always did. */
export const DEFAULT_PORTFOLIO_HIDDEN: readonly ColumnKey[] = [...PORTFOLIO_COLUMN_KEYS];

export const ZOOM_MIN = 0.4;
export const ZOOM_MAX = 8;
export const SPLIT_MIN = 160;
// The widest any viewport allows (960 from 2560 px). The view clamps lower by
// viewport; storing the larger value keeps a wide-screen choice across screens.
export const SPLIT_MAX = 960;

export function defaultViewPrefs(): ViewPrefs {
  return {
    view: 'split',
    scale: 'week',
    zoom: 1,
    splitWidth: null,
    hiddenColumns: [...DEFAULT_HIDDEN_COLUMNS],
    columnsVersion: COLUMNS_VERSION,
    columnOrder: [],
    columnWidths: {},
    collapsed: [],
    filter: {},
    sort: null,
    showDependencies: true,
    showCritical: false,
    colourBy: 'status',
    baselineId: null,
    scroll: {},
  };
}

export function defaultUserPrefs(): UserPrefs {
  return {
    dateFormat: 'dmy2',
    portfolioCollapsed: [],
    portfolioMode: 'hierarchy',
    portfolioHiddenColumns: [...DEFAULT_PORTFOLIO_HIDDEN],
    portfolioColumnOrder: [],
    lastColumns: null,
    timeMachineExpanded: false,
    portfolioScale: null,
  };
}

export const viewPrefsKey = (sub: string, boardId: string): string => `tl:${sub}:${boardId}`;
export const userPrefsKey = (sub: string): string => `tl:${sub}:prefs`;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

const isColumn = (v: unknown): v is ColumnKey => COLUMN_KEYS.includes(v as ColumnKey);

/** A stored column order: known keys only, first occurrence wins; a non-list reads as []. */
export function sanitizeColumnOrder(raw: unknown): ColumnKey[] {
  return Array.isArray(raw) ? [...new Set(raw.filter(isColumn))] : [];
}

/** The starting columns for a board with nothing stored: the person's last choice elsewhere. */
export interface ColumnsFallback {
  hidden: readonly ColumnKey[];
  order?: readonly ColumnKey[];
}

/**
 * A stored hidden list, validated and brought up to COLUMNS_VERSION: unknown keys
 * dropped, duplicates dropped, and every column added after `version` appended.
 * A missing or junk version counts as 1, the catalogue before versioning.
 */
export function upgradeHiddenColumns(hidden: readonly unknown[], version: unknown): ColumnKey[] {
  const from =
    typeof version === 'number' && Number.isInteger(version) && version >= 1 ? version : 1;
  const out = new Set(hidden.filter(isColumn));
  for (const a of COLUMNS_ADDED) if (a.version > from) out.add(a.key);
  return [...out];
}

function sanitizeFilter(raw: unknown): TlFilter {
  if (!isRecord(raw)) return {};
  const out: TlFilter = {};
  if (typeof raw.text === 'string' && raw.text.trim() !== '') out.text = raw.text;
  const owners = strings(raw.owners);
  if (owners.length > 0) out.owners = owners;
  const coOwners = strings(raw.coOwners);
  if (coOwners.length > 0) out.coOwners = coOwners;
  const statuses = strings(raw.statuses).filter(
    (s): s is NonNullable<TlFilter['statuses']>[number] =>
      s === 'late' || (TL_STATUSES as readonly string[]).includes(s),
  );
  if (statuses.length > 0) out.statuses = statuses;
  if (isRecord(raw.columns)) {
    const columns: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(raw.columns)) {
      const vals = strings(v);
      if (vals.length > 0) columns[k] = vals;
    }
    if (Object.keys(columns).length > 0) out.columns = columns;
  }
  return out;
}

/** Keeps finite, non-negative offsets under short keys; at most 50 entries. */
function sanitizeScroll(raw: unknown): Partial<Record<string, number>> {
  const out: Partial<Record<string, number>> = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  let n = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (n >= 50) break;
    if (k.length > 40 || typeof v !== 'number' || !Number.isFinite(v) || v < 0) continue;
    out[k] = Math.round(v);
    n += 1;
  }
  return out;
}

/**
 * `fallback` is the starting column set and order when nothing is stored for the
 * board (the person's last choice elsewhere); a stored record ignores it.
 */
export function sanitizeViewPrefs(raw: unknown, fallback?: ColumnsFallback | null): ViewPrefs {
  const d = defaultViewPrefs();
  if (!isRecord(raw))
    return fallback
      ? {
          ...d,
          hiddenColumns: [...fallback.hidden],
          columnOrder: sanitizeColumnOrder(fallback.order),
        }
      : d;

  const widths: Partial<Record<ColumnKey, number>> = {};
  if (isRecord(raw.columnWidths)) {
    for (const [k, v] of Object.entries(raw.columnWidths)) {
      if (isColumn(k) && typeof v === 'number' && Number.isFinite(v)) widths[k] = clamp(v, 40, 800);
    }
  }
  let sort: SortState | null = null;
  if (
    isRecord(raw.sort) &&
    isColumn(raw.sort.column) &&
    (raw.sort.direction === 'asc' || raw.sort.direction === 'desc')
  ) {
    sort = { column: raw.sort.column, direction: raw.sort.direction };
  }
  const zoom =
    typeof raw.zoom === 'number' && Number.isFinite(raw.zoom)
      ? clamp(raw.zoom, ZOOM_MIN, ZOOM_MAX)
      : d.zoom;
  const split =
    typeof raw.splitWidth === 'number' && Number.isFinite(raw.splitWidth)
      ? clamp(raw.splitWidth, SPLIT_MIN, SPLIT_MAX)
      : null;

  return {
    view: VIEWS.includes(raw.view as ViewMode) ? (raw.view as ViewMode) : d.view,
    scale: SCALES.includes(raw.scale as TimeScale) ? (raw.scale as TimeScale) : d.scale,
    zoom,
    splitWidth: split,
    hiddenColumns: Array.isArray(raw.hiddenColumns)
      ? upgradeHiddenColumns(raw.hiddenColumns, raw.columnsVersion)
      : d.hiddenColumns,
    columnsVersion: COLUMNS_VERSION,
    columnOrder: sanitizeColumnOrder(raw.columnOrder),
    columnWidths: widths,
    collapsed: strings(raw.collapsed),
    filter: sanitizeFilter(raw.filter),
    sort,
    showDependencies:
      typeof raw.showDependencies === 'boolean' ? raw.showDependencies : d.showDependencies,
    showCritical: typeof raw.showCritical === 'boolean' ? raw.showCritical : d.showCritical,
    colourBy: isColourMode(raw.colourBy) ? raw.colourBy : d.colourBy,
    baselineId: typeof raw.baselineId === 'string' ? raw.baselineId : null,
    scroll: sanitizeScroll(raw.scroll),
  };
}

export function sanitizeUserPrefs(raw: unknown): UserPrefs {
  const d = defaultUserPrefs();
  if (!isRecord(raw)) return d;
  return {
    dateFormat: DATE_FORMATS.includes(raw.dateFormat as DateFormat)
      ? (raw.dateFormat as DateFormat)
      : d.dateFormat,
    portfolioCollapsed: strings(raw.portfolioCollapsed),
    portfolioMode: raw.portfolioMode === 'tabular' ? 'tabular' : 'hierarchy',
    portfolioHiddenColumns: Array.isArray(raw.portfolioHiddenColumns)
      ? PORTFOLIO_COLUMN_KEYS.filter((k) => (raw.portfolioHiddenColumns as unknown[]).includes(k))
      : d.portfolioHiddenColumns,
    portfolioColumnOrder: sanitizeColumnOrder(raw.portfolioColumnOrder).filter((k) =>
      PORTFOLIO_COLUMN_KEYS.includes(k),
    ),
    lastColumns:
      isRecord(raw.lastColumns) && Array.isArray(raw.lastColumns.hidden)
        ? {
            hidden: upgradeHiddenColumns(raw.lastColumns.hidden, raw.lastColumns.version),
            order: sanitizeColumnOrder(raw.lastColumns.order),
            version: COLUMNS_VERSION,
          }
        : null,
    timeMachineExpanded: raw.timeMachineExpanded === true,
    portfolioScale: sanitizePortfolioScale(raw.portfolioScale),
  };
}

/** A stored Portfolio scale, or null (Fit) when it is absent or not a known scale and zoom. */
function sanitizePortfolioScale(raw: unknown): UserPrefs['portfolioScale'] {
  if (!isRecord(raw) || !SCALES.includes(raw.scale as TimeScale)) return null;
  if (typeof raw.zoom !== 'number' || !Number.isFinite(raw.zoom)) return null;
  return { scale: raw.scale as TimeScale, zoom: clamp(raw.zoom, ZOOM_MIN, ZOOM_MAX) };
}

export interface PrefsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function readJson(storage: PrefsStorage | null, key: string): unknown {
  if (!storage) return null;
  try {
    const text = storage.getItem(key);
    return text === null ? null : (JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

function writeJson(storage: PrefsStorage | null, key: string, value: unknown): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or private mode: the preference lasts for this page only.
  }
}

/** The board's stored prefs; with none stored, the columns start from `fallback`. */
export const loadViewPrefs = (
  storage: PrefsStorage | null,
  sub: string,
  boardId: string,
  fallback?: ColumnsFallback | null,
): ViewPrefs => sanitizeViewPrefs(readJson(storage, viewPrefsKey(sub, boardId)), fallback);

export const saveViewPrefs = (
  storage: PrefsStorage | null,
  sub: string,
  boardId: string,
  prefs: ViewPrefs,
): void => writeJson(storage, viewPrefsKey(sub, boardId), prefs);

export const loadUserPrefs = (storage: PrefsStorage | null, sub: string): UserPrefs =>
  sanitizeUserPrefs(readJson(storage, userPrefsKey(sub)));

export const saveUserPrefs = (storage: PrefsStorage | null, sub: string, prefs: UserPrefs): void =>
  writeJson(storage, userPrefsKey(sub), prefs);

// ---------------------------------------------------------------------------
// The filter in the URL
// ---------------------------------------------------------------------------
//   q=text   owner=<id> (repeated; empty = unassigned)   coowner=<id>
//   status=<status|late> (repeated)   col.<key>=<value> (repeated)

const COL_PREFIX = 'col.';

/** The filter's parameters merged into `base` (its own filter parameters replaced). */
export function filterToSearchParams(filter: TlFilter, base?: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  if (base) {
    for (const [k, v] of base) {
      if (
        k === 'q' ||
        k === 'owner' ||
        k === 'coowner' ||
        k === 'status' ||
        k.startsWith(COL_PREFIX)
      )
        continue;
      out.append(k, v);
    }
  }
  if ((filter.text ?? '').trim() !== '') out.set('q', filter.text as string);
  for (const o of filter.owners ?? []) out.append('owner', o);
  for (const o of filter.coOwners ?? []) out.append('coowner', o);
  for (const s of filter.statuses ?? []) out.append('status', s);
  for (const [key, vals] of Object.entries(filter.columns ?? {})) {
    for (const v of vals) out.append(`${COL_PREFIX}${key}`, v);
  }
  return out;
}

export function hasFilterParams(params: URLSearchParams): boolean {
  for (const k of params.keys()) {
    if (k === 'q' || k === 'owner' || k === 'coowner' || k === 'status' || k.startsWith(COL_PREFIX))
      return true;
  }
  return false;
}

export function filterFromSearchParams(params: URLSearchParams): TlFilter {
  const raw: Record<string, unknown> = {};
  const q = params.get('q');
  if (q !== null) raw.text = q;
  raw.owners = params.getAll('owner');
  raw.coOwners = params.getAll('coowner');
  raw.statuses = params.getAll('status');
  const columns: Record<string, string[]> = {};
  for (const [k, v] of params) {
    if (!k.startsWith(COL_PREFIX)) continue;
    const key = k.slice(COL_PREFIX.length);
    (columns[key] ??= []).push(v);
  }
  raw.columns = columns;
  return sanitizeFilter(raw);
}

/** The URL's filter when it carries any parameters, else the stored one. */
export function resolveInitialFilter(params: URLSearchParams | null, stored: TlFilter): TlFilter {
  return params && hasFilterParams(params) ? filterFromSearchParams(params) : stored;
}

/** Drops owners that are neither "unassigned" nor a person that still exists. */
export function pruneFilter(filter: TlFilter, knownPersonIds: ReadonlySet<string>): TlFilter {
  const keep = (ids: string[] | undefined): string[] | undefined => {
    const k = (ids ?? []).filter((id) => id === '' || knownPersonIds.has(id));
    return k.length > 0 ? k : undefined;
  };
  const out: TlFilter = { ...filter };
  const owners = keep(filter.owners);
  const coOwners = keep(filter.coOwners);
  if (owners) out.owners = owners;
  else delete out.owners;
  if (coOwners) out.coOwners = coOwners;
  else delete out.coOwners;
  return out;
}
