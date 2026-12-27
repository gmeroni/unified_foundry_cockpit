/**
 * The table's column catalogue and the pure helpers around it: which columns
 * show, how wide, how the split pane scrolls them, and how values read as text
 * (design.md section 5.2 and 11.4).
 *
 * DEFAULT WIDTHS FIT THEIR FULL HEADER LABEL. A header cell is padding + label +
 * sort chevron + filter button, so "% done" and "Effort MD" need more than their
 * values do. Status fits icon + "In progress" + the Late chip.
 *
 * FROZEN COLUMNS ARE NOT OPTIONAL. ID and Name always show (they, with the gutter,
 * are the sticky-left block); the Columns menu offers the rest. DevOps is for
 * cockpit readers only, so it is dropped when the viewer is not one, whatever
 * their prefs say.
 *
 * THE ORDER IS THE PERSON'S. ID and Name stay first; the rest follow
 * `ViewPrefs.columnOrder` (columnOrder.ts), catalogue order until they arrange them.
 *
 * THE PORTFOLIO BAND (RQ-0020) reuses the catalogue's owner, coOwner, status, start,
 * end and pct definitions (`portfolioColumns`, `bandWidth`); its cell text is
 * `portfolioColumnText` in portfolio/portfolioModel.ts, built on `personText` and
 * `formatPct` from here.
 *
 * THE CATALOGUE IS THE SHARED COLUMN DEFINITION, for views and exports alike. A
 * consumer that renders the person's columns without the React cells (the PDF
 * export of a selection) needs only `visibleColumns(prefs.hiddenColumns, …)` (with
 * `order: prefs.columnOrder`) for the set and order, `COLUMN_BY_KEY` for the labels and
 * `columnText` for each
 * value. Widths stay screen-only. `columnText` is plain text for every key, and
 * the cells' accessible names use it, so what is read out and what is exported
 * cannot drift apart.
 */

import { EFFORT_TENTHS_SCALE, TL_STATUS_LABEL } from '@/domain/timelines';
import type { TlDepType, TlPerson, TlRow } from '@/domain/timelines';
import { formatDate, sprintLabel } from '@/features/timelines/engine';
import type { DateFormat, TlDerived } from '@/features/timelines/engine';
import { PORTFOLIO_COLUMN_KEYS } from '@/features/timelines/state';
import type { ColumnKey } from '@/features/timelines/state';
import { shownKeys } from './columnOrder';

export interface ColumnDef {
  key: ColumnKey;
  label: string;
  width: number;
  min: number;
  align: 'left' | 'right';
  sortable: boolean;
  /** Has a ColumnFilterMenu. */
  filterable: boolean;
  frozen: boolean;
}

const def = (
  key: ColumnKey,
  label: string,
  width: number,
  min: number,
  align: 'left' | 'right' = 'left',
  o: Partial<Pick<ColumnDef, 'sortable' | 'filterable' | 'frozen'>> = {},
): ColumnDef => ({
  key,
  label,
  width,
  min,
  align,
  sortable: o.sortable ?? true,
  filterable: o.filterable ?? false,
  frozen: o.frozen ?? false,
});

/** Catalogue order (section 5.2): the default column order, and the order of the Columns menu's Hidden list. */
export const COLUMNS: readonly ColumnDef[] = [
  def('num', 'ID', 56, 48, 'left', { frozen: true }),
  def('name', 'Name', 280, 160, 'left', { frozen: true }),
  def('owner', 'Owner', 136, 104, 'left', { filterable: true }),
  def('status', 'Status', 176, 112, 'left', { filterable: true }),
  def('start', 'Start', 96, 88, 'left', { filterable: true }),
  def('end', 'End', 96, 88, 'left', { filterable: true }),
  def('pct', '% done', 104, 72, 'right', { filterable: true }),
  def('effort', 'Effort MD', 124, 72, 'right', { filterable: true }),
  def('duration', 'Duration', 96, 64, 'right'),
  def('daysLeft', 'Days left', 104, 72, 'right'),
  def('coOwner', 'Co-owner', 144, 104, 'left', { filterable: true }),
  def('predecessors', 'Dependencies', 148, 96, 'left', { sortable: false }),
  def('successors', 'Successors', 148, 96, 'left', { sortable: false }),
  def('tags', 'Tags', 160, 96, 'left', { filterable: true }),
  def('ado', 'ADO', 88, 72, 'right'),
  def('sprint', 'Sprint', 104, 88),
  def('devops', 'DevOps', 136, 104, 'left', { sortable: false }),
];

export const COLUMN_BY_KEY: ReadonlyMap<ColumnKey, ColumnDef> = new Map(
  COLUMNS.map((c) => [c.key, c]),
);

/**
 * Compact widths the split pane uses until the person resizes a column. The split
 * pane is at most 45% of the board (the Gantt keeps 55%), so Name starts at 232
 * rather than 280 and Owner / Status / End are tightened; the Status word
 * ellipsises before the Late chip does.
 */
export const SPLIT_COMPACT: Partial<Record<ColumnKey, number>> = {
  name: 232,
  owner: 108,
  status: 144,
  start: 88,
  end: 88,
};

export const GUTTER_W = 48;
export const MENU_W = 32;
export const MAX_COLUMN_W = 800;
/** Room the split pane always leaves to the scrolling columns, so Name cannot eat the whole pane. */
export const SPLIT_SCROLL_RESERVE = 120;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** The columns to show: ID and Name, then the rest in the person's `order` (catalogue order when empty). */
export function visibleColumns(
  hidden: readonly ColumnKey[],
  opts: { cockpit: boolean; order?: readonly ColumnKey[] },
): ColumnKey[] {
  const frozen = COLUMNS.filter((c) => c.frozen).map((c) => c.key);
  const keys = toggleableColumns(opts).map((c) => c.key);
  return [...frozen, ...shownKeys(keys, { hidden, order: opts.order ?? [] })];
}

/** Columns the Columns menu may toggle (everything but the frozen two, DevOps only for cockpit readers). */
export function toggleableColumns(opts: { cockpit: boolean }): ColumnDef[] {
  return COLUMNS.filter((c) => !c.frozen && (c.key !== 'devops' || opts.cockpit));
}

/**
 * The Portfolio band's columns (RQ-0020): the board catalogue's own definitions for
 * `PORTFOLIO_COLUMN_KEYS`, so labels, widths and alignment match the board grid.
 */
export function portfolioColumns(): ColumnDef[] {
  return PORTFOLIO_COLUMN_KEYS.map((k) => COLUMN_BY_KEY.get(k) as ColumnDef);
}

/** The width of the Portfolio band for the shown columns: the sum of their catalogue widths. */
export function bandWidth(visible: readonly ColumnDef[]): number {
  return visible.reduce((s, c) => s + c.width, 0);
}

export function columnWidth(key: ColumnKey, widths: Partial<Record<ColumnKey, number>>): number {
  const d = COLUMN_BY_KEY.get(key);
  if (!d) return 96;
  return clamp(widths[key] ?? d.width, d.min, MAX_COLUMN_W);
}

export interface FitResult {
  shown: ColumnKey[];
  /** Always 0: no layout drops columns (the split pane scrolls them instead). */
  hiddenCount: number;
  /** Name column width. */
  nameWidth: number;
  /** Width of the whole row: gutter + columns + menu. */
  total: number;
}

export interface SplitFit {
  /** Name width in px (its wanted width, held back so the scrolling columns keep a window). */
  nameWidth: number;
  /** True when nothing travels: Name then grows to fill the pane. */
  fills: boolean;
  /** Gutter + ID + Name: the block that never moves. */
  frozenW: number;
  /** The window the scrolling columns show through (pane width minus the frozen block). */
  viewW: number;
  /** Width of the scrolling columns plus the row-menu column: the proxy scrollbar's spacer. */
  scrollW: number;
  /** How far the scrolling columns can travel (0 when nothing scrolls). */
  maxTx: number;
}

/**
 * The split pane keeps EVERY visible column. Gutter, ID and Name are frozen; the
 * rest (and the row-menu column) slide under one custom property, `--tl-tx`,
 * driven by a proxy scrollbar (TablePane). Name keeps its wanted width unless that
 * would leave the scrolling columns less than SPLIT_SCROLL_RESERVE px of window.
 * When everything fits there is no travel and Name takes the spare room.
 */
export function splitLayout(
  cols: readonly ColumnKey[],
  widths: Partial<Record<ColumnKey, number>>,
  available: number,
): SplitFit {
  const nameMin = COLUMN_BY_KEY.get('name')?.min ?? 160;
  const wantedName = columnWidth('name', widths);
  const base = GUTTER_W + columnWidth('num', widths);
  const scrollW =
    MENU_W +
    cols.reduce((s, k) => (k === 'num' || k === 'name' ? s : s + columnWidth(k, widths)), 0);
  if (base + wantedName + scrollW <= available) {
    return {
      nameWidth: wantedName,
      fills: true,
      frozenW: base + wantedName,
      viewW: available - base - wantedName,
      scrollW,
      maxTx: 0,
    };
  }
  const cap = Math.max(nameMin, available - base - SPLIT_SCROLL_RESERVE);
  const nameWidth = Math.min(wantedName, cap);
  const frozenW = base + nameWidth;
  const viewW = Math.max(0, available - frozenW);
  const maxTx = Math.max(0, scrollW - viewW);
  return { nameWidth, fills: maxTx === 0, frozenW, viewW, scrollW, maxTx };
}

/**
 * How far the proxy scrollbar must move so a focused scrolling cell sits inside
 * the window. `left` and `right` are the cell's edges in pane coordinates NOW
 * (after the current translation). Positive = scroll right. A cell wider than the
 * window aligns its left edge.
 */
export function revealDelta(left: number, right: number, frozenW: number, paneW: number): number {
  if (left < frozenW) return left - frozenW;
  if (right > paneW) return Math.min(right - paneW, left - frozenW);
  return 0;
}

/** A measured content width as a column width: a little air, then the column's own bounds. */
export function autoFitWidth(col: ColumnKey, measured: number): number {
  const lo = COLUMN_BY_KEY.get(col)?.min ?? 48;
  return clamp(Math.ceil(measured) + 2, lo, MAX_COLUMN_W);
}

/** Gantt-only layout: the gutter and a Name column that fills the pane. */
export function nameOnly(available: number): FitResult {
  const nameMin = COLUMN_BY_KEY.get('name')?.min ?? 160;
  const nameW = Math.max(nameMin, available - GUTTER_W - MENU_W);
  return { shown: ['name'], hiddenCount: 0, nameWidth: nameW, total: GUTTER_W + nameW + MENU_W };
}

/** Full row width for the Table layout, where nothing is dropped. */
export function totalWidth(
  shown: readonly ColumnKey[],
  widths: Partial<Record<ColumnKey, number>>,
): number {
  return GUTTER_W + MENU_W + shown.reduce((s, k) => s + columnWidth(k, widths), 0);
}

// ---------------------------------------------------------------------------
// Value text
// ---------------------------------------------------------------------------

export function formatDuration(days: number | null): string {
  return days === null ? '' : `${days} d`;
}

/** "12 d", or "−3 d" with `late` set (the cell adds the word and the late ink). */
export function formatDaysLeft(days: number | null): { text: string; late: boolean } {
  if (days === null) return { text: '', late: false };
  if (days < 0) return { text: `\u2212${Math.abs(days)} d`, late: true };
  return { text: `${days} d`, late: false };
}

export function formatPct(pct: number): string {
  return `${Math.round(pct)}%`;
}

/** Effort in man-days from tenths: 5 -> "0.5", 30 -> "3", null -> "". */
export function formatEffort(tenths: number | null): string {
  if (tenths === null) return '';
  const md = tenths / 10;
  return Number.isInteger(md) ? String(md) : md.toFixed(1);
}

export interface EffortOption {
  value: string;
  label: string;
}

/** "No estimate", 0, 0.5, 1..30; a stored value off the scale is kept so it displays. */
export function effortOptions(current: number | null): EffortOption[] {
  const opts: EffortOption[] = [{ value: '', label: 'No estimate' }];
  const scale = [...EFFORT_TENTHS_SCALE];
  if (current !== null && !scale.includes(current)) {
    scale.push(current);
    scale.sort((a, b) => a - b);
  }
  for (const t of scale) opts.push({ value: String(t), label: formatEffort(t) });
  return opts;
}

export function parseEffortValue(v: string): number | null {
  return v === '' ? null : Number(v);
}

/** Round a typed percentage to the nearest 5 and clamp to 0..100; null when not a number. */
export function snapPct(raw: number): number | null {
  if (!Number.isFinite(raw)) return null;
  return clamp(Math.round(raw / 5) * 5, 0, 100);
}

export function stepPct(current: number, delta: number): number {
  return clamp(Math.round((current + delta) / 5) * 5, 0, 100);
}

export interface PredecessorItem {
  num: number;
  type: TlDepType;
  lagDays: number;
  violated: boolean;
  /** The link's effective strictness is 'strict': the cell shows a lock after it. */
  strict: boolean;
}

/** "#4 FS", "#4 FS +2", "#4 FS \u22122". */
export function dependencyText(p: Pick<PredecessorItem, 'num' | 'type' | 'lagDays'>): string {
  const lag =
    p.lagDays === 0 ? '' : p.lagDays > 0 ? ` +${p.lagDays}` : ` \u2212${Math.abs(p.lagDays)}`;
  return `#${p.num} ${p.type}${lag}`;
}

/** The cell's visible list and the overflow count: "#4 FS, #7 SS" then "+2". */
export function predecessorSummary(
  items: readonly PredecessorItem[],
  max = 2,
): { shown: PredecessorItem[]; more: number } {
  return { shown: items.slice(0, max), more: Math.max(0, items.length - max) };
}

export function adoUrl(base: string | null, id: number | null): string | null {
  if (!base || id === null) return null;
  return `${base.replace(/\/+$/, '')}/_workitems/edit/${id}`;
}

export const MAX_TAGS = 50;

/** Tags from a semicolon list: trimmed, empties dropped, duplicates (any case) dropped. */
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(';')) {
    const t = part.trim();
    const k = t.toLowerCase();
    if (t === '' || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

/** ADO text to a whole number; '' is "no id"; anything else non-numeric is null (refused). */
export function parseAdo(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  if (!/^\d{1,9}$/.test(t)) return undefined;
  return Number(t);
}

/** Wrap matches of `needle` in a list of segments for <mark>; case-insensitive. */
export function highlightSegments(text: string, needle: string): { text: string; hit: boolean }[] {
  const n = needle.trim();
  if (n === '') return [{ text, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  const lower = text.toLowerCase();
  const q = n.toLowerCase();
  let i = 0;
  for (;;) {
    const at = lower.indexOf(q, i);
    if (at < 0) break;
    if (at > i) out.push({ text: text.slice(i, at), hit: false });
    out.push({ text: text.slice(at, at + q.length), hit: true });
    i = at + q.length;
  }
  if (i < text.length) out.push({ text: text.slice(i), hit: false });
  return out;
}

const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayMonth(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MON_EN[m - 1]}`;
}

/** The roll-up's date span: "12 Jan \u2013 30 Apr"; the year is added to each end when they differ. */
export function formatSpan(start: string | null, end: string | null): string {
  if (!start && !end) return '';
  if (start && end) {
    const crosses = start.slice(0, 4) !== end.slice(0, 4);
    return crosses
      ? `${dayMonth(start)} ${start.slice(0, 4)} \u2013 ${dayMonth(end)} ${end.slice(0, 4)}`
      : `${dayMonth(start)} \u2013 ${dayMonth(end)}`;
  }
  return dayMonth((start ?? end) as string);
}

// ---------------------------------------------------------------------------
// A column's value as plain text
// ---------------------------------------------------------------------------

/** What `columnText` reads besides the row: GridCtx satisfies it. */
export interface ColumnTextCtx {
  people: ReadonlyMap<string, TlPerson>;
  dateFormat: DateFormat;
  /** Incoming links per row id (the Dependencies column). */
  predsOf: ReadonlyMap<string, readonly PredecessorItem[]>;
  /** Outgoing links per row id: the rows that depend on it (the Successors column). */
  succsOf: ReadonlyMap<string, readonly PredecessorItem[]>;
}

/** The row and its derived values; a RowEntry satisfies it. */
export interface ColumnTextEntry {
  row: TlRow;
  d: TlDerived;
}

export function personText(id: string | null, people: ReadonlyMap<string, TlPerson>): string {
  if (!id) return '';
  const p = people.get(id);
  return p ? p.name.trim() || p.name : 'Former user';
}

/**
 * The plain text of one column for one row: what the cell shows, with no markup.
 * Empty string for no value. A container's dates, percent, effort and status are
 * the derived values in `entry.d`, exactly as its cells print them. Status adds
 * " · Late" and Days left adds " late" where the cell shows the late mark;
 * dependency lists are complete (no "+N"), tags are joined by "; ".
 */
export function columnText(key: ColumnKey, entry: ColumnTextEntry, ctx: ColumnTextCtx): string {
  const { row, d } = entry;
  switch (key) {
    case 'num':
      return `#${row.num}`;
    case 'name':
      return row.name;
    case 'owner':
      return personText(row.ownerId, ctx.people);
    case 'coOwner':
      return personText(row.coOwnerId, ctx.people);
    case 'status':
      return d.late ? `${TL_STATUS_LABEL[d.status]} \u00b7 Late` : TL_STATUS_LABEL[d.status];
    case 'start':
      return formatDate(d.start, ctx.dateFormat);
    case 'end':
      return formatDate(d.end, ctx.dateFormat);
    case 'duration':
      return formatDuration(d.durationDays);
    case 'daysLeft': {
      if (d.status === 'done') return '';
      const dl = formatDaysLeft(d.daysLeft);
      return dl.late ? `${dl.text} late` : dl.text;
    }
    case 'pct':
      return formatPct(d.pct);
    case 'effort':
      return formatEffort(d.effortTenths);
    case 'predecessors':
      return (ctx.predsOf.get(row.id) ?? []).map(dependencyText).join(', ');
    case 'successors':
      return (ctx.succsOf.get(row.id) ?? []).map(dependencyText).join(', ');
    case 'tags':
      return row.tags.join('; ');
    case 'ado':
      return row.adoId === null ? '' : String(row.adoId);
    case 'sprint':
      return sprintLabel(d.end ?? d.start) ?? '';
    case 'devops':
      // The cell renders nothing yet (design.md section 5.2 reserves it).
      return '';
  }
}
