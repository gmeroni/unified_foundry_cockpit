/**
 * The Gantt pane's derivations that are not geometry: which group colour a row
 * wears, where each visible mark anchors its arrows, how a hidden endpoint
 * resolves, and the facts the tooltip shows. Pure functions over the row model
 * and the store state, so GanttPane.tsx stays a renderer.
 *
 * THE PANE CONTEXT IS A REF, READ BY EVENT HANDLERS. Pointer, key, wheel and
 * scroll-memory handlers are native listeners attached once (no per-row React
 * handlers, no re-subscription per render); they read the latest props from
 * `PaneCtx`, which the pane refreshes in a layout effect after every render.
 */

import type { IsoDate, TlPerson, TlStatus } from '@/domain/timelines';
import { MON_TO_FRI } from '@/domain/timelines';
import { depLimit, toDay, variance, workdays } from '@/engine/timelines';
import type { BoardState, ViewPrefs } from '@/state/timelines';
import type { RowEntry, RowModel } from '../Board/rowModel';
import type { Anchor } from './arrows';
import type { Axis } from './axis';
import type { TooltipFacts } from './describe';
import { markGeometry } from './geometry';

export interface PaneCtx {
  model: RowModel;
  axis: Axis;
  prefs: ViewPrefs;
  setPrefs(patch: Partial<ViewPrefs>): void;
  canEdit: boolean;
  tableWidth: number;
  onOpenItem(rowId: string): void;
  baselineShown: boolean;
  ready: boolean;
}

export const STATUS_CLASS: Readonly<Record<TlStatus, string>> = {
  'not-started': 'todo',
  'in-progress': 'prog',
  done: 'done',
  'on-hold': 'hold',
};

/** A group colour token name ('tl-group-3', or a bare '3') to 1–8; slate (8) otherwise. */
export function colorIndex(color: string | null | undefined): number {
  if (!color) return 8;
  const m = /(?:^|group-?)([1-8])$/.exec(color.trim());
  return m ? Number(m[1]) : 8;
}

export function rowEntry(model: RowModel, rowId: string): RowEntry | null {
  const i = model.indexOf.get(rowId);
  const e = i === undefined ? undefined : model.entries[i];
  return e && e.kind === 'row' ? e : null;
}

/** Each visible row's mark anchors in body coordinates, in display order. */
export function buildAnchors(
  model: RowModel,
  axis: Pick<Axis, 'start' | 'ppd'>,
  withBaseline: boolean,
): Map<string, Anchor> {
  const out = new Map<string, Anchor>();
  for (const e of model.entries) {
    if (e.kind !== 'row') continue;
    const g = markGeometry(
      {
        start: e.d.start,
        end: e.d.end,
        leaf: e.leaf,
        level: e.level,
        milestone: e.leaf && e.row.milestone,
      },
      axis,
      e.height,
      withBaseline,
    );
    if (!g) continue;
    out.set(e.row.id, {
      left: g.left,
      right: g.right,
      y: e.top + g.cy,
      rowTop: e.top,
      rowBottom: e.top + e.height,
    });
  }
  return out;
}

/**
 * Where an arrow endpoint is drawn. A visible row draws at its own mark (or
 * nowhere if it has no dates). A row hidden while a filter is on is filtered
 * out: no arrow. Otherwise it is hidden by a collapse and attaches to its
 * nearest visible ancestor's bracket (design.md §4.5).
 */
export function resolveEndpoint(
  rowId: string,
  model: RowModel,
  anchors: ReadonlyMap<string, Anchor>,
  ancestorsOf: (id: string) => readonly { id: string }[],
): { rowId: string; anchor: Anchor } | null {
  const own = anchors.get(rowId);
  if (own) return { rowId, anchor: own };
  if (model.indexOf.has(rowId) || model.filterActive) return null;
  for (const a of ancestorsOf(rowId)) {
    if (!model.indexOf.has(a.id)) continue;
    const anchor = anchors.get(a.id);
    return anchor ? { rowId: a.id, anchor } : null;
  }
  return null;
}

type TipState = Pick<
  BoardState,
  | 'rows'
  | 'deps'
  | 'derived'
  | 'violated'
  | 'critical'
  | 'baselineRows'
  | 'baselines'
  | 'tree'
  | 'today'
  | 'board'
>;

/** Everything the tooltip says about one row, or null when it has no mark. */
export function tipFacts(
  rowId: string,
  model: RowModel,
  s: TipState,
  people: ReadonlyMap<string, TlPerson>,
  baselineId: string | null,
): TooltipFacts | null {
  const entry = rowEntry(model, rowId);
  if (!entry) return null;
  const { row, d } = entry;
  const mask = s.board?.workingDays ?? MON_TO_FRI;
  const end: IsoDate | null = d.end ?? d.start;
  const lateBy =
    d.late && end !== null ? Math.max(0, workdays(toDay(end), toDay(s.today), mask)) : null;

  let baseline: TooltipFacts['baseline'] = null;
  if (baselineId !== null && s.baselineRows) {
    const meta = s.baselines.find((b) => b.id === baselineId);
    const v = variance(d, s.baselineRows.get(rowId), mask);
    if (meta && v.endDeltaDays !== null) baseline = { name: meta.name, delta: v.endDeltaDays };
  }

  const notMet: { pred: number; days: number }[] = [];
  for (const dep of s.deps.values()) {
    if (dep.succId !== rowId || !s.violated.has(dep.id)) continue;
    const pd = s.derived.get(dep.predId);
    const pred = s.rows.get(dep.predId);
    if (!pd || !pred) continue;
    const limit = depLimit(pd, dep, mask);
    const compared = dep.type[1] === 'S' ? (d.start ?? d.end) : (d.end ?? d.start);
    if (limit === null || compared === null) continue;
    notMet.push({ pred: pred.num, days: Math.max(1, workdays(toDay(compared), limit, mask)) });
  }

  let done: number | undefined;
  let total: number | undefined;
  if (!entry.leaf) {
    const leaves = s.tree.leavesOf(rowId).filter((l) => l.id !== rowId);
    total = leaves.length;
    done = leaves.filter((l) => model.derived.get(l.id)?.status === 'done').length;
  }

  const name = (id: string | null): string | null => (id ? (people.get(id)?.name ?? null) : null);
  return {
    kind: !entry.leaf ? 'summary' : row.milestone ? 'milestone' : 'bar',
    num: row.num,
    name: row.name,
    start: d.start,
    end: d.end,
    workingDays: d.durationDays,
    status: d.status,
    pct: d.pct,
    owner: name(row.ownerId),
    coOwner: name(row.coOwnerId),
    late: d.late,
    critical: s.critical?.has(rowId) ?? false,
    lateBy,
    baseline,
    notMet,
    done,
    total,
  };
}
