/**
 * The table's column catalogue and the pure helpers around it: which columns
 * show, how wide, how many fit a split pane, and how values read as text
 * (design.md section 5.2 and 11.4).
 *
 * FROZEN COLUMNS ARE NOT OPTIONAL. ID and Name always show (they, with the gutter,
 * are the sticky-left block); the Columns menu offers the rest. DevOps is for
 * cockpit readers only, so it is dropped when the viewer is not one, whatever
 * their prefs say.
 */

import { EFFORT_TENTHS_SCALE } from '@/domain/timelines';
import type { TlDepType } from '@/domain/timelines';
import type { ColumnKey } from '@/state/timelines';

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

/** In default visible order (section 5.2); the Columns menu lists them in this order. */
export const COLUMNS: readonly ColumnDef[] = [
  def('num', 'ID', 56, 48, 'left', { frozen: true }),
  def('name', 'Name', 280, 160, 'left', { frozen: true }),
  def('owner', 'Owner', 136, 104, 'left', { filterable: true }),
  def('status', 'Status', 132, 112, 'left', { filterable: true }),
  def('start', 'Start', 96, 88, 'left', { filterable: true }),
  def('end', 'End', 96, 88, 'left', { filterable: true }),
  def('pct', '% done', 80, 72, 'right', { filterable: true }),
  def('effort', 'Effort MD', 88, 72, 'right', { filterable: true }),
  def('duration', 'Duration', 80, 64, 'right'),
  def('daysLeft', 'Days left', 88, 72, 'right'),
  def('coOwner', 'Co-owner', 136, 104, 'left', { filterable: true }),
  def('predecessors', 'Predecessors', 136, 96, 'left', { sortable: false }),
  def('tags', 'Tags', 160, 96, 'left', { filterable: true }),
  def('ado', 'ADO', 88, 72, 'right'),
  def('sprint', 'Sprint', 104, 88),
  def('devops', 'DevOps', 136, 104, 'left', { sortable: false }),
];

export const COLUMN_BY_KEY: ReadonlyMap<ColumnKey, ColumnDef> = new Map(
  COLUMNS.map((c) => [c.key, c]),
);

export const GUTTER_W = 48;
export const MENU_W = 32;
export const MAX_COLUMN_W = 800;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** The columns to show, in catalogue order. */
export function visibleColumns(
  hidden: readonly ColumnKey[],
  opts: { cockpit: boolean },
): ColumnKey[] {
  const off = new Set(hidden);
  return COLUMNS.filter((c) => {
    if (c.frozen) return true;
    if (c.key === 'devops' && !opts.cockpit) return false;
    return !off.has(c.key);
  }).map((c) => c.key);
}

/** Columns the Columns menu may toggle (everything but the frozen two, DevOps only for cockpit readers). */
export function toggleableColumns(opts: { cockpit: boolean }): ColumnDef[] {
  return COLUMNS.filter((c) => !c.frozen && (c.key !== 'devops' || opts.cockpit));
}

export function columnWidth(key: ColumnKey, widths: Partial<Record<ColumnKey, number>>): number {
  const d = COLUMN_BY_KEY.get(key);
  if (!d) return 96;
  return clamp(widths[key] ?? d.width, d.min, MAX_COLUMN_W);
}

export interface FitResult {
  shown: ColumnKey[];
  /** Columns the person turned on that did not fit. */
  hiddenCount: number;
  /** Name column width after fitting (it gives way first, down to its minimum). */
  nameWidth: number;
  /** Width of the whole row: gutter + columns + menu. */
  total: number;
}

/**
 * Fit the visible columns into `available` px. Frozen columns always show; the
 * others are taken in order until the next one does not fit.
 */
export function fitColumns(
  cols: readonly ColumnKey[],
  widths: Partial<Record<ColumnKey, number>>,
  available: number,
): FitResult {
  const nameMin = COLUMN_BY_KEY.get('name')?.min ?? 160;
  const numW = columnWidth('num', widths);
  let nameW = columnWidth('name', widths);
  const fixed = GUTTER_W + MENU_W + numW;
  nameW = Math.max(nameMin, Math.min(nameW, available - fixed));
  let used = fixed + nameW;
  const shown: ColumnKey[] = ['num', 'name'];
  let hiddenCount = 0;
  let full = false;
  for (const k of cols) {
    if (k === 'num' || k === 'name') continue;
    const w = columnWidth(k, widths);
    if (!full && used + w <= available) {
      shown.push(k);
      used += w;
    } else {
      full = true;
      hiddenCount += 1;
    }
  }
  return { shown, hiddenCount, nameWidth: nameW, total: used };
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
