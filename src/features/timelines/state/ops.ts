// Command -> op-batch builders for the board store: every rule a person's edit
// must obey lives here, pure, so it is written once and tested once. A builder
// takes the current state and returns either a refusal (one plain sentence) or
// the batch: `ops`, the `inverse` that undoes them, how many rows the dependency
// cascade moved and how many dependencies were cleaned away.
//
// RULES, NOT PLUMBING. The engine (src/features/timelines/engine) owns the calendar, the
// cascade, the dependency checks and the numbering; this file only decides WHEN
// to call them and what a field edit couples to what. Nothing here re-derives a
// working-day count or a topological order.
//
// BUILT AGAINST A SCRATCH COPY. A Builder applies each op to a private copy of
// the state as it is pushed (apply.ts), so a later step sees the earlier ones:
// the third row of a paste finds the slot the second took, and the dependency
// clean-up runs against the tree the batch will leave behind, not the one it
// started from. The scratch copy is also what the store adopts, so the optimistic
// state is exactly what the builders reasoned about.
//
// THE INVERSE COMES FROM apply.ts, per op. A delete's inverse restores the rows
// and re-creates the links the delete took with it; a create's inverse is a
// delete (the id is the client's, so a redo restores the same row).
//
// REFUSALS ARE SENTENCES FOR A TOAST. Date, depth, effort and container rules are
// the plan's §3.4; the weekend sentence is verbatim from the planning tool this
// replaces. A refusal never half-applies: no ops are returned.
//
// STRUCTURE EDITS CLEAN DEPENDENCIES. After a move, indent, outdent, delete or
// paste, cleanDeps drops links that became illegal (a row and its own ancestor,
// a loop) and the count is reported, because a silent loss of a link is the one
// edit a planner cannot spot afterwards.
//
// FIELD EDITS DO NOT FILL BLANKS AND DO NOT RE-STATUS. Completed is not forced
// back when % drops; "In progress, 0%" is left alone. Only the two couplings
// §3.4 names exist: % 100 -> Completed, and To start or % 0 -> 0%.

import type {
  IsoDate,
  FieldPatch,
  TlBoardOp,
  TlDepStrictness,
  TlDepType,
  TlLevel,
  TlRow,
  TlRowCreate,
  TlRowEditable,
} from '@/domain/timelines';
import { EFFORT_TENTHS_SCALE } from '@/domain/timelines';
import {
  addWork,
  buildTree,
  canDepend,
  cascade,
  cleanDeps,
  fromDay,
  isWorkingDay,
  lowestFreeNum,
  POSITION_STEP,
  positionBetween,
  toDay,
  workdayCount,
  workdays,
} from '@/features/timelines/engine';
import type { TlTree } from '@/features/timelines/engine';
import { applyOp, flattenInverses, liveNums, placementOf, subtreeOf } from './apply';
import type { Entities } from './apply';

export interface OpsContext {
  state: Entities;
  /** Tree of `state.rows`; the store keeps it current, builders never rebuild it for a read. */
  tree: TlTree;
  newId: () => string;
  /** ISO instant, stamped on local deletes and baselines. */
  now: string;
  rev: number;
}

export interface Built {
  ok: true;
  ops: TlBoardOp[];
  /** inverses[i] undoes ops[i]. */
  inverses: TlBoardOp[][];
  /** All inverses, last op first: the batch that undoes this one. */
  inverse: TlBoardOp[];
  /** The state after the ops: what the store adopts optimistically. */
  state: Entities;
  cascadeMoved: number;
  /** The rows the cascade moved: dates before, link distance from the edit. */
  cascaded: CascadeInfo[];
  /** Set when a start edit pushed the row's own end to keep its duration. */
  endShifted: { rowId: string; end: IsoDate; days: number } | null;
  depsRemoved: number;
  createdIds: string[];
}

export interface CascadeInfo {
  id: string;
  from: readonly [IsoDate | null, IsoDate | null];
  depth: number;
}

export interface Refusal {
  ok: false;
  reason: string;
}

export type BuildResult = Built | Refusal;

const refuse = (reason: string): Refusal => ({ ok: false, reason });

export const REFUSAL = {
  gone: 'That row no longer exists.',
  weekend: 'Saturdays and Sundays cannot be selected',
  badDate: 'That date is not valid.',
  endBeforeStart: 'The end date cannot be before the start date.',
  container: 'This value is calculated from its sub-items and cannot be set directly.',
  effortLevel: 'Effort can only be set on items and sub-items.',
  effortScale: 'Effort must be 0, 0.5 or a whole number of days up to 30.',
  pct: 'Progress must be a whole number from 0 to 100 in steps of 5.',
  depth: 'Rows can be nested three levels deep at most.',
  milestone: 'Only a row without sub-items can be a milestone.',
  name: 'A row needs a name.',
  readOnly: 'You have read-only access to this board.',
} as const;

// ---------------------------------------------------------------------------
// Builder: pushes ops onto a scratch copy and records their inverses
// ---------------------------------------------------------------------------

interface Builder {
  ctx: OpsContext;
  state: Entities;
  ops: TlBoardOp[];
  inverses: TlBoardOp[][];
  removed: number;
  created: string[];
  push(op: TlBoardOp): void;
}

function newBuilder(ctx: OpsContext): Builder {
  const state: Entities = {
    board: ctx.state.board,
    rows: new Map(ctx.state.rows),
    deps: new Map(ctx.state.deps),
    trash: new Map(ctx.state.trash),
    baselines: [...ctx.state.baselines],
    links: [...ctx.state.links],
  };
  const b: Builder = {
    ctx,
    state,
    ops: [],
    inverses: [],
    removed: 0,
    created: [],
    push(op) {
      const fx = applyOp(state, op, { now: ctx.now, rev: ctx.rev });
      b.ops.push(op);
      b.inverses.push(fx.inverse);
      b.removed += fx.dropped.length;
    },
  };
  return b;
}

function finish(
  b: Builder,
  cascaded: CascadeInfo[] = [],
  endShifted: Built['endShifted'] = null,
): Built {
  return {
    ok: true,
    ops: b.ops,
    inverses: b.inverses,
    inverse: flattenInverses(b.inverses),
    state: b.state,
    cascadeMoved: cascaded.length,
    cascaded,
    endShifted,
    depsRemoved: b.removed,
    createdIds: b.created,
  };
}

/** Drops links the batch made illegal and counts them. */
function cleanUp(b: Builder): void {
  const tree = buildTree([...b.state.rows.values()]);
  const { dropped } = cleanDeps(tree, [...b.state.deps.values()]);
  for (const d of dropped) b.push({ kind: 'dep.delete', id: d.id });
  b.removed += dropped.length;
}

/** Runs raw ops (undo, redo) through a builder to get their inverses; no rules applied. */
export function buildRaw(ctx: OpsContext, ops: readonly TlBoardOp[]): Built {
  const b = newBuilder(ctx);
  for (const op of ops) b.push(op);
  return finish(b);
}

// ---------------------------------------------------------------------------
// Field rules
// ---------------------------------------------------------------------------

export function isValidDate(iso: unknown): iso is IsoDate {
  return typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) && fromDay(toDay(iso)) === iso;
}

function sameValue(a: unknown, b: unknown): boolean {
  return Array.isArray(a) && Array.isArray(b) ? JSON.stringify(a) === JSON.stringify(b) : a === b;
}

interface FieldEnv {
  mask: number;
  rows: ReadonlyMap<string, TlRow>;
  rowId: string | null;
}

type Step = { ok: true; set: Partial<TlRowEditable> } | Refusal;

function normaliseTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tags) {
    const v = t.trim();
    if (v === '' || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
  }
  return out;
}

function dateStep(
  working: TlRow,
  field: 'start' | 'end',
  value: IsoDate | null,
  env: FieldEnv,
): Step {
  if (value === null) return { ok: true, set: { [field]: null } as Partial<TlRowEditable> };
  if (!isValidDate(value)) return refuse(REFUSAL.badDate);
  if (!isWorkingDay(toDay(value), env.mask)) return refuse(REFUSAL.weekend);
  // A milestone is a single date: the first edit of either end collapses the range.
  if (working.milestone) return { ok: true, set: { start: value, end: value } };
  if (field === 'end') {
    if (working.start !== null && value < working.start) return refuse(REFUSAL.endBeforeStart);
    return { ok: true, set: { end: value } };
  }
  if (working.end !== null && value > working.end) {
    const len =
      working.start === null
        ? 1
        : Math.max(1, workdayCount(toDay(working.start), toDay(working.end), env.mask));
    return {
      ok: true,
      set: { start: value, end: fromDay(addWork(toDay(value), len - 1, env.mask)) },
    };
  }
  return { ok: true, set: { start: value } };
}

function fieldStep(
  working: TlRow,
  leaf: boolean,
  field: keyof TlRowEditable,
  value: unknown,
  env: FieldEnv,
): Step {
  switch (field) {
    case 'name': {
      const name = String(value).trim();
      return name === '' ? refuse(REFUSAL.name) : { ok: true, set: { name } };
    }
    case 'start':
    case 'end':
      if (!leaf) return refuse(REFUSAL.container);
      return dateStep(working, field, value as IsoDate | null, env);
    case 'pct': {
      if (!leaf) return refuse(REFUSAL.container);
      const n = value as number;
      if (!Number.isInteger(n) || n < 0 || n > 100 || n % 5 !== 0) return refuse(REFUSAL.pct);
      return { ok: true, set: n === 100 ? { pct: 100, status: 'done' } : { pct: n } };
    }
    case 'status': {
      if (!leaf) return refuse(REFUSAL.container);
      return value === 'not-started'
        ? { ok: true, set: { status: 'not-started', pct: 0 } }
        : { ok: true, set: { status: value as TlRow['status'] } };
    }
    case 'effortTenths': {
      if (working.level === 1) return refuse(REFUSAL.effortLevel);
      if (!leaf) return refuse(REFUSAL.container);
      if (value === null) return { ok: true, set: { effortTenths: null } };
      if (!EFFORT_TENTHS_SCALE.includes(value as number)) return refuse(REFUSAL.effortScale);
      return { ok: true, set: { effortTenths: value as number } };
    }
    case 'milestone':
      if (value === true && !leaf) return refuse(REFUSAL.milestone);
      return { ok: true, set: { milestone: value === true } };
    case 'tags':
      return { ok: true, set: { tags: normaliseTags(value as string[]) } };
    case 'adoId': {
      if (value === null) return { ok: true, set: { adoId: null } };
      const n = value as number;
      if (!Number.isInteger(n) || n <= 0) return refuse('A DevOps id is a positive whole number.');
      for (const r of env.rows.values()) {
        if (r.id !== env.rowId && r.adoId === n) {
          return refuse(`DevOps id ${n} is already used by #${r.num}.`);
        }
      }
      return { ok: true, set: { adoId: n } };
    }
    default:
      return { ok: true, set: { [field]: value } as Partial<TlRowEditable> };
  }
}

/** Folds `fields` onto a working copy of the row, one at a time, so couplings compose. */
export function computeRowPatch(
  env: FieldEnv,
  row: TlRow,
  leaf: boolean,
  fields: Partial<TlRowEditable>,
): { patch: Partial<TlRowEditable>; refusals: string[] } {
  let working: TlRow = row;
  const patch: Partial<TlRowEditable> = {};
  const refusals: string[] = [];
  for (const k of Object.keys(fields) as (keyof TlRowEditable)[]) {
    const step = fieldStep(working, leaf, k, fields[k], env);
    if (!step.ok) {
      refusals.push(step.reason);
      continue;
    }
    working = { ...working, ...step.set };
    Object.assign(patch, step.set);
  }
  return { patch, refusals };
}

function rowUpdateOp(row: TlRow, patch: Partial<TlRowEditable>): TlBoardOp | null {
  const fields: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(patch) as (keyof TlRowEditable)[]) {
    if (!sameValue(row[k], patch[k])) fields[k] = { from: row[k], to: patch[k] };
  }
  if (Object.keys(fields).length === 0) return null;
  return { kind: 'row.update', id: row.id, fields: fields as FieldPatch<TlRowEditable> };
}

interface DateChange {
  id: string;
  start: IsoDate | null;
  end: IsoDate | null;
}

/** The row.update ops the board's dependency mode adds after these date changes. */
function cascadeOps(
  ctx: OpsContext,
  changed: DateChange[],
): { ops: TlBoardOp[]; info: CascadeInfo[] } {
  const board = ctx.state.board;
  if (!board || board.dependencyMode === 'none' || changed.length === 0) {
    return { ops: [], info: [] };
  }
  const { patches } = cascade({
    tree: ctx.tree,
    deps: [...ctx.state.deps.values()],
    mode: board.dependencyMode,
    mask: board.workingDays,
    changed,
  });
  // DEPTH IS LINK DISTANCE FROM THE EDIT, for the ripple's stagger. Patches
  // arrive in the engine's order; a successor seen before its predecessor
  // falls back to 1, which only shortens its delay.
  const deps = [...ctx.state.deps.values()];
  const depth = new Map<string, number>(changed.map((c) => [c.id, 0]));
  const out: TlBoardOp[] = [];
  const info: CascadeInfo[] = [];
  for (const p of patches) {
    const row = ctx.state.rows.get(p.id);
    if (!row) continue;
    const op = rowUpdateOp(row, { start: p.start, end: p.end });
    if (!op) continue;
    let d = 1;
    for (const dep of deps) {
      if (dep.succId !== p.id) continue;
      const pd = depth.get(dep.predId);
      if (pd !== undefined) d = Math.max(d, pd + 1);
    }
    depth.set(p.id, d);
    out.push(op);
    info.push({ id: row.id, from: [row.start, row.end], depth: d });
  }
  return { ops: out, info };
}

function envOf(ctx: OpsContext, rowId: string | null): FieldEnv {
  return { mask: ctx.state.board?.workingDays ?? 31, rows: ctx.state.rows, rowId };
}

/** Edits several fields of several rows; cascades once for all the date changes. */
function editRows(
  ctx: OpsContext,
  ids: readonly string[],
  fields: Partial<TlRowEditable>,
  skipRefused: boolean,
): BuildResult {
  const b = newBuilder(ctx);
  const changed: DateChange[] = [];
  const refusals: string[] = [];
  const seen = new Set<string>();
  let endShifted: Built['endShifted'] = null;
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const row = ctx.state.rows.get(id);
    if (!row) {
      if (!skipRefused) return refuse(REFUSAL.gone);
      continue;
    }
    const { patch, refusals: r } = computeRowPatch(
      envOf(ctx, id),
      row,
      ctx.tree.isLeaf(id),
      fields,
    );
    refusals.push(...r);
    if (r.length > 0 && !skipRefused) return refuse(r[0]);
    const op = rowUpdateOp(row, patch);
    if (!op) continue;
    b.push(op);
    if (
      ids.length === 1 &&
      'start' in fields &&
      !('end' in fields) &&
      patch.end !== undefined &&
      patch.end !== null &&
      row.end !== null &&
      patch.end !== row.end
    ) {
      endShifted = {
        rowId: id,
        end: patch.end,
        days: workdays(toDay(row.end), toDay(patch.end), ctx.state.board?.workingDays ?? 31),
      };
    }
    if ('start' in patch || 'end' in patch) {
      changed.push({
        id,
        start: patch.start !== undefined ? patch.start : row.start,
        end: patch.end !== undefined ? patch.end : row.end,
      });
    }
  }
  if (b.ops.length === 0 && refusals.length > 0) return refuse(refusals[0]);
  const cas = cascadeOps(ctx, changed);
  for (const op of cas.ops) b.push(op);
  return finish(b, cas.info, endShifted);
}

export function buildUpdateField<K extends keyof TlRowEditable>(
  ctx: OpsContext,
  rowId: string,
  field: K,
  value: TlRowEditable[K],
): BuildResult {
  return editRows(ctx, [rowId], { [field]: value } as Partial<TlRowEditable>, false);
}

export function buildBulkSet(
  ctx: OpsContext,
  ids: readonly string[],
  fields: Partial<TlRowEditable>,
): BuildResult {
  if (ids.length === 0) return refuse('Select at least one row.');
  return editRows(ctx, ids, fields, true);
}

/**
 * Bulk "Add tag" (selection bar): each row keeps its tags and gains the new ones,
 * case-insensitively deduplicated, in one undo step. `bulkSet` cannot do this: it
 * writes one value to every row, which would replace tags.
 */
export function buildAddTags(
  ctx: OpsContext,
  ids: readonly string[],
  tags: readonly string[],
): BuildResult {
  if (ids.length === 0) return refuse('Select at least one row.');
  const add = normaliseTags(tags);
  if (add.length === 0) return refuse('Type a tag to add.');
  const b = newBuilder(ctx);
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const row = ctx.state.rows.get(id);
    if (!row) continue;
    const { patch } = computeRowPatch(envOf(ctx, id), row, ctx.tree.isLeaf(id), {
      tags: normaliseTags([...row.tags, ...add]),
    });
    const op = rowUpdateOp(row, patch);
    if (op) b.push(op);
  }
  return finish(b);
}

export function buildSetDates(
  ctx: OpsContext,
  rowId: string,
  start: IsoDate | null,
  end: IsoDate | null,
): BuildResult {
  const row = ctx.state.rows.get(rowId);
  if (!row) return refuse(REFUSAL.gone);
  if (!ctx.tree.isLeaf(rowId)) return refuse(REFUSAL.container);
  const mask = ctx.state.board?.workingDays ?? 31;
  for (const d of [start, end]) {
    if (d === null) continue;
    if (!isValidDate(d)) return refuse(REFUSAL.badDate);
    if (!isWorkingDay(toDay(d), mask)) return refuse(REFUSAL.weekend);
  }
  if (start !== null && end !== null && end < start) return refuse(REFUSAL.endBeforeStart);
  let s = start;
  let e = end;
  if (row.milestone) {
    s = e = end ?? start;
  }
  const b = newBuilder(ctx);
  const op = rowUpdateOp(row, { start: s, end: e });
  if (!op) return finish(b);
  b.push(op);
  const cas = cascadeOps(ctx, [{ id: rowId, start: s, end: e }]);
  for (const x of cas.ops) b.push(x);
  return finish(b, cas.info);
}

export function buildShiftDates(
  ctx: OpsContext,
  ids: readonly string[],
  workingDays: number,
): BuildResult {
  if (!Number.isInteger(workingDays)) return refuse('Shift by a whole number of working days.');
  const mask = ctx.state.board?.workingDays ?? 31;
  const leaves = new Map<string, TlRow>();
  for (const id of ids) for (const l of ctx.tree.leavesOf(id)) leaves.set(l.id, l);
  const b = newBuilder(ctx);
  const changed: DateChange[] = [];
  if (workingDays !== 0) {
    for (const l of leaves.values()) {
      if (l.start === null && l.end === null) continue;
      const move = (iso: IsoDate | null): IsoDate | null =>
        iso === null ? null : fromDay(addWork(toDay(iso), workingDays, mask));
      const patch = { start: move(l.start), end: move(l.end) };
      const op = rowUpdateOp(l, patch);
      if (!op) continue;
      b.push(op);
      changed.push({ id: l.id, ...patch });
    }
  }
  if (changed.length === 0) return refuse('There are no dated rows to shift.');
  const cas = cascadeOps(ctx, changed);
  for (const x of cas.ops) b.push(x);
  return finish(b, cas.info);
}

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------

function sortedSiblings(
  rows: ReadonlyMap<string, TlRow>,
  parentId: string | null,
  exclude: ReadonlySet<string>,
): TlRow[] {
  const out = [...rows.values()].filter((r) => r.parentId === parentId && !exclude.has(r.id));
  out.sort((a, c) => a.position - c.position || a.num - c.num || (a.id < c.id ? -1 : 1));
  return out;
}

/** The position for index `index` among the siblings, renumbering them (as moves) if no gap is left. */
function slot(
  b: Builder,
  parentId: string | null,
  index: number,
  exclude: ReadonlySet<string> = new Set(),
): number {
  const sibs = sortedSiblings(b.state.rows, parentId, exclude);
  const at = Math.max(0, Math.min(index, sibs.length));
  const before = at > 0 ? sibs[at - 1].position : null;
  const after = at < sibs.length ? sibs[at].position : null;
  const p = positionBetween(before, after);
  if (p !== null) return p;
  sibs.forEach((s, i) => {
    const position = (i < at ? i + 1 : i + 2) * POSITION_STEP;
    if (position === s.position) return;
    b.push({
      kind: 'row.move',
      id: s.id,
      from: placementOf(s),
      to: { ...placementOf(s), position },
    });
  });
  return (at + 1) * POSITION_STEP;
}

/** Index to insert at: after `afterId`; null = first; undefined = last. */
function indexAfter(sibs: readonly TlRow[], afterId: string | null | undefined): number {
  if (afterId === undefined) return sibs.length;
  if (afterId === null) return 0;
  const i = sibs.findIndex((s) => s.id === afterId);
  return i < 0 ? sibs.length : i + 1;
}

function parentLevel(state: Entities, parentId: string | null): number | null {
  if (parentId === null) return 0;
  return state.rows.get(parentId)?.level ?? null;
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

const DEFAULT_NAME: Record<TlLevel, string> = { 1: 'New group', 2: 'New item', 3: 'New sub-item' };

export function buildAddRow(
  ctx: OpsContext,
  input: {
    parentId: string | null;
    level: TlLevel;
    afterId?: string | null;
    name?: string;
    fields?: Partial<TlRowEditable>;
  },
): BuildResult {
  const { parentId, level } = input;
  if (level > 3) return refuse(REFUSAL.depth);
  if ((level === 1) !== (parentId === null)) return refuse(REFUSAL.depth);
  const pl = parentLevel(ctx.state, parentId);
  if (pl === null) return refuse(REFUSAL.gone);
  if (pl + 1 !== level) return refuse(REFUSAL.depth);

  const b = newBuilder(ctx);
  const id = ctx.newId();
  const base: TlRow = {
    id,
    boardId: ctx.state.board?.id ?? '',
    parentId,
    level,
    position: 0,
    num: 0,
    name: (input.name ?? '').trim() || DEFAULT_NAME[level],
    color: null,
    ownerId: null,
    coOwnerId: null,
    status: 'not-started',
    statusOverride: null,
    start: null,
    end: null,
    pct: 0,
    effortTenths: null,
    milestone: false,
    tags: [],
    adoId: null,
    adoSnapshot: null,
    legacyId: null,
    updatedRev: ctx.rev,
    deletedAt: null,
  };
  const { patch, refusals } = computeRowPatch(envOf(ctx, null), base, true, input.fields ?? {});
  if (refusals.length > 0) return refuse(refusals[0]);

  const sibs = sortedSiblings(b.state.rows, parentId, new Set());
  const position = slot(b, parentId, indexAfter(sibs, input.afterId));
  const create: TlRowCreate = {
    id,
    parentId,
    level,
    position,
    num: lowestFreeNum(liveNums(b.state)),
    name: base.name,
    ...patch,
  };
  b.push({ kind: 'row.create', row: create });
  b.created.push(id);
  return finish(b);
}

function subtreeHeight(ctx: OpsContext, id: string): number {
  const row = ctx.state.rows.get(id);
  if (!row) return 0;
  let max: number = row.level;
  for (const d of ctx.tree.descendantsOf(id)) max = Math.max(max, d.level);
  return max - row.level;
}

export function buildMoveRow(
  ctx: OpsContext,
  rowId: string,
  target: { parentId: string | null; level: TlLevel; beforeId?: string | null },
): BuildResult {
  const row = ctx.state.rows.get(rowId);
  if (!row) return refuse(REFUSAL.gone);
  const { parentId, level } = target;
  if ((level === 1) !== (parentId === null)) return refuse(REFUSAL.depth);
  const pl = parentLevel(ctx.state, parentId);
  if (pl === null) return refuse(REFUSAL.gone);
  if (pl + 1 !== level) return refuse(REFUSAL.depth);
  if (
    parentId !== null &&
    (parentId === rowId || ctx.tree.descendantsOf(rowId).some((d) => d.id === parentId))
  ) {
    return refuse('A row cannot be moved inside itself.');
  }
  if (level + subtreeHeight(ctx, rowId) > 3) return refuse(REFUSAL.depth);

  const b = newBuilder(ctx);
  const exclude = new Set([rowId]);
  const sibs = sortedSiblings(b.state.rows, parentId, exclude);
  let index = sibs.length;
  if (target.beforeId !== undefined && target.beforeId !== null) {
    const i = sibs.findIndex((s) => s.id === target.beforeId);
    if (i >= 0) index = i;
  }
  const position = slot(b, parentId, index, exclude);
  const to = { parentId, level, position };
  const from = placementOf(row);
  if (from.parentId === to.parentId && from.level === to.level && from.position === to.position) {
    return finish(b);
  }
  b.push({ kind: 'row.move', id: rowId, from, to });
  cleanUp(b);
  return finish(b);
}

export function buildMoveUp(ctx: OpsContext, rowId: string): BuildResult {
  const row = ctx.state.rows.get(rowId);
  if (!row) return refuse(REFUSAL.gone);
  const sibs = sortedSiblings(ctx.state.rows, row.parentId, new Set());
  const i = sibs.findIndex((s) => s.id === rowId);
  if (i <= 0) return refuse('This row is already first.');
  return buildMoveRow(ctx, rowId, {
    parentId: row.parentId,
    level: row.level,
    beforeId: sibs[i - 1].id,
  });
}

export function buildMoveDown(ctx: OpsContext, rowId: string): BuildResult {
  const row = ctx.state.rows.get(rowId);
  if (!row) return refuse(REFUSAL.gone);
  const sibs = sortedSiblings(ctx.state.rows, row.parentId, new Set());
  const i = sibs.findIndex((s) => s.id === rowId);
  if (i < 0 || i >= sibs.length - 1) return refuse('This row is already last.');
  return buildMoveRow(ctx, rowId, {
    parentId: row.parentId,
    level: row.level,
    beforeId: sibs[i + 2]?.id ?? null,
  });
}

export function buildIndent(ctx: OpsContext, rowId: string): BuildResult {
  const row = ctx.state.rows.get(rowId);
  if (!row) return refuse(REFUSAL.gone);
  const sibs = sortedSiblings(ctx.state.rows, row.parentId, new Set());
  const i = sibs.findIndex((s) => s.id === rowId);
  if (i <= 0) return refuse('There is no row above to nest this one under.');
  if (row.level + 1 + subtreeHeight(ctx, rowId) > 3) return refuse(REFUSAL.depth);
  return buildMoveRow(ctx, rowId, {
    parentId: sibs[i - 1].id,
    level: (row.level + 1) as TlLevel,
  });
}

export function buildOutdent(ctx: OpsContext, rowId: string): BuildResult {
  const row = ctx.state.rows.get(rowId);
  if (!row) return refuse(REFUSAL.gone);
  if (row.level === 1 || row.parentId === null)
    return refuse('This row is already at the top level.');
  const parent = ctx.state.rows.get(row.parentId);
  if (!parent) return refuse(REFUSAL.gone);
  const uncles = sortedSiblings(ctx.state.rows, parent.parentId, new Set());
  const next = uncles[uncles.findIndex((s) => s.id === parent.id) + 1];
  return buildMoveRow(ctx, rowId, {
    parentId: parent.parentId,
    level: (row.level - 1) as TlLevel,
    beforeId: next?.id ?? null,
  });
}

/** The ids with duplicates, missing rows and rows under another selected row removed, in display order. */
export function topLevelIds(ctx: OpsContext, ids: readonly string[]): string[] {
  const set = new Set(ids.filter((id) => ctx.tree.byId.has(id)));
  const out: string[] = [];
  for (const row of ctx.tree.order) {
    if (!set.has(row.id)) continue;
    if (ctx.tree.ancestorsOf(row.id).some((a) => set.has(a.id))) continue;
    out.push(row.id);
  }
  return out;
}

export function buildDeleteRows(ctx: OpsContext, ids: readonly string[]): BuildResult {
  const tops = topLevelIds(ctx, ids);
  if (tops.length === 0) return refuse('Select at least one row to delete.');
  const b = newBuilder(ctx);
  for (const id of tops) b.push({ kind: 'row.delete', id });
  cleanUp(b);
  return finish(b);
}

export function buildRestoreRows(ctx: OpsContext, ids: readonly string[]): BuildResult {
  const b = newBuilder(ctx);
  for (const id of new Set(ids)) {
    if (b.state.trash.has(id)) b.push({ kind: 'row.restore', id });
  }
  if (b.ops.length === 0) return refuse('There is nothing to restore.');
  cleanUp(b);
  return finish(b);
}

// ---------------------------------------------------------------------------
// Copies: duplicate and paste share one instantiate()
// ---------------------------------------------------------------------------

/** One row of a clipboard payload; `key` is the id it had where it was copied. */
export interface ClipRow {
  key: string;
  /** The key of its parent when that parent is in the payload, else null (a root). */
  parentKey: string | null;
  level: TlLevel;
  name: string;
  color: string | null;
  ownerId: string | null;
  coOwnerId: string | null;
  status: TlRow['status'];
  statusOverride: TlRow['statusOverride'];
  start: IsoDate | null;
  end: IsoDate | null;
  pct: number;
  effortTenths: number | null;
  milestone: boolean;
  tags: string[];
  adoId: number | null;
}

export interface ClipDep {
  predId: string;
  succId: string;
  type: TlDepType;
  lagDays: number;
  /** Absent or null = follow the board. */
  strictness?: TlDepStrictness | null;
}

export function clipRowOf(row: TlRow, parentKey: string | null): ClipRow {
  return {
    key: row.id,
    parentKey,
    level: row.level,
    name: row.name,
    color: row.color,
    ownerId: row.ownerId,
    coOwnerId: row.coOwnerId,
    status: row.status,
    statusOverride: row.statusOverride,
    start: row.start,
    end: row.end,
    pct: row.pct,
    effortTenths: row.effortTenths,
    milestone: row.milestone,
    tags: [...row.tags],
    adoId: row.adoId,
  };
}

interface Place {
  parentId: string | null;
  level: TlLevel;
  afterId: string | null | undefined;
}

/** Tallest chain of rows in the payload, in levels (1 = roots only). */
export function clipHeight(rows: readonly ClipRow[]): number {
  const depth = new Map<string, number>();
  let max = 0;
  for (const r of rows) {
    const d = r.parentKey === null ? 1 : (depth.get(r.parentKey) ?? 0) + 1;
    depth.set(r.key, d);
    max = Math.max(max, d);
  }
  return max;
}

function instantiate(
  b: Builder,
  rows: readonly ClipRow[],
  deps: readonly ClipDep[],
  placeFor: (rootKey: string, previousRootId: string | null) => Place,
  opts: { keepAdo: boolean; copySuffix: boolean },
): void {
  const idMap = new Map<string, string>();
  const levelOf = new Map<string, number>();
  let previousRoot: string | null = null;
  const takenAdo = new Set<number>();
  for (const r of b.state.rows.values()) if (r.adoId !== null) takenAdo.add(r.adoId);

  for (const r of rows) {
    const id = b.ctx.newId();
    idMap.set(r.key, id);
    let parentId: string | null;
    let level: TlLevel;
    let position: number;
    if (r.parentKey === null) {
      const place = placeFor(r.key, previousRoot);
      parentId = place.parentId;
      level = place.level;
      const sibs = sortedSiblings(b.state.rows, parentId, new Set());
      position = slot(b, parentId, indexAfter(sibs, place.afterId));
      previousRoot = id;
    } else {
      parentId = idMap.get(r.parentKey) ?? null;
      level = ((levelOf.get(r.parentKey) ?? 0) + 1) as TlLevel;
      position = slot(b, parentId, Number.MAX_SAFE_INTEGER);
    }
    levelOf.set(r.key, level);
    const keepAdo = opts.keepAdo && r.adoId !== null && !takenAdo.has(r.adoId);
    if (keepAdo && r.adoId !== null) takenAdo.add(r.adoId);
    b.push({
      kind: 'row.create',
      row: {
        id,
        parentId,
        level,
        position,
        num: lowestFreeNum(liveNums(b.state)),
        name: opts.copySuffix && r.parentKey === null ? `${r.name} (copy)` : r.name,
        color: r.color,
        ownerId: r.ownerId,
        coOwnerId: r.coOwnerId,
        status: r.status,
        statusOverride: r.statusOverride,
        start: r.start,
        end: r.end,
        pct: r.pct,
        effortTenths: level === 1 ? null : r.effortTenths,
        milestone: r.milestone,
        tags: [...r.tags],
        adoId: keepAdo ? r.adoId : null,
      },
    });
    b.created.push(id);
  }

  for (const d of deps) {
    const pred = idMap.get(d.predId);
    const succ = idMap.get(d.succId);
    if (pred === undefined || succ === undefined) continue;
    b.push({
      kind: 'dep.create',
      dep: {
        id: b.ctx.newId(),
        predId: pred,
        succId: succ,
        type: d.type,
        lagDays: d.lagDays,
        strictness: d.strictness ?? null,
      },
    });
  }
}

export function buildDuplicateRows(ctx: OpsContext, ids: readonly string[]): BuildResult {
  const tops = topLevelIds(ctx, ids);
  if (tops.length === 0) return refuse('Select at least one row to duplicate.');
  const inSet = new Set<string>();
  for (const t of tops) for (const r of subtreeOf(ctx.state.rows, t)) inSet.add(r.id);
  const rows: ClipRow[] = [];
  for (const r of ctx.tree.order) {
    if (!inSet.has(r.id)) continue;
    const parentKey = r.parentId !== null && inSet.has(r.parentId) ? r.parentId : null;
    rows.push(clipRowOf(r, parentKey));
  }
  const deps: ClipDep[] = [...ctx.state.deps.values()]
    .filter((d) => inSet.has(d.predId) && inSet.has(d.succId))
    .map((d) => ({
      predId: d.predId,
      succId: d.succId,
      type: d.type,
      lagDays: d.lagDays,
      strictness: d.strictness,
    }));

  const b = newBuilder(ctx);
  instantiate(
    b,
    rows,
    deps,
    (key) => {
      const orig = ctx.state.rows.get(key) as TlRow;
      return { parentId: orig.parentId, level: orig.level, afterId: orig.id };
    },
    { keepAdo: false, copySuffix: true },
  );
  return finish(b);
}

export function buildPaste(
  ctx: OpsContext,
  payload: { rows: readonly ClipRow[]; deps: readonly ClipDep[] },
  targetId: string | null,
  opts: { cutIds?: readonly string[]; keepAdo?: boolean } = {},
): BuildResult {
  if (payload.rows.length === 0) return refuse('There is nothing to paste.');
  const target = targetId === null ? null : (ctx.state.rows.get(targetId) ?? null);
  if (targetId !== null && target === null) return refuse(REFUSAL.gone);

  const cutTops = topLevelIds(ctx, opts.cutIds ?? []);
  const cutAll = new Set<string>();
  for (const t of cutTops) for (const r of subtreeOf(ctx.state.rows, t)) cutAll.add(r.id);
  if (target !== null && cutAll.has(target.id) && cutTops.length > 0) {
    // Pasting after a row that the cut removes is fine, but never INSIDE the cut subtree.
    const inside = ctx.tree.ancestorsOf(target.id).some((a) => cutTops.includes(a.id));
    if (inside) return refuse('Rows cannot be pasted inside themselves.');
  }

  // Levels shift to fit: the roots take the target's level, or the nearest
  // shallower one where the tallest subtree would pass level 3.
  const height = clipHeight(payload.rows);
  let level: TlLevel = (target?.level ?? 1) as TlLevel;
  while (level + height - 1 > 3 && level > 1) level = (level - 1) as TlLevel;
  if (level + height - 1 > 3) return refuse(REFUSAL.depth);

  let anchor: TlRow | null = target;
  while (anchor !== null && anchor.level > level) {
    anchor = anchor.parentId === null ? null : (ctx.state.rows.get(anchor.parentId) ?? null);
  }
  const parentId = anchor?.parentId ?? null;
  // The anchor may itself be a cut row: fall back to the previous surviving sibling.
  let afterId: string | null | undefined = anchor === null ? undefined : anchor.id;
  if (anchor !== null && cutAll.has(anchor.id)) {
    const all = sortedSiblings(ctx.state.rows, parentId, new Set());
    const at = all.findIndex((s) => s.id === (anchor as TlRow).id);
    const prev = all
      .slice(0, Math.max(0, at))
      .reverse()
      .find((s) => !cutAll.has(s.id));
    afterId = prev ? prev.id : null;
  }

  const b = newBuilder(ctx);
  for (const id of cutTops) b.push({ kind: 'row.delete', id });
  instantiate(
    b,
    payload.rows,
    payload.deps,
    (_key, previousRootId) => ({
      parentId,
      level,
      afterId: previousRootId ?? afterId,
    }),
    { keepAdo: opts.keepAdo === true, copySuffix: false },
  );
  cleanUp(b);
  return finish(b);
}

/** Rows and internal-and-external links of the subtrees under `ids`, ready for the clipboard. */
export function collectClip(
  ctx: OpsContext,
  ids: readonly string[],
): { rows: ClipRow[]; deps: ClipDep[] } | null {
  const tops = topLevelIds(ctx, ids);
  if (tops.length === 0) return null;
  const inSet = new Set<string>();
  for (const t of tops) for (const r of subtreeOf(ctx.state.rows, t)) inSet.add(r.id);
  const rows: ClipRow[] = [];
  for (const r of ctx.tree.order) {
    if (!inSet.has(r.id)) continue;
    rows.push(clipRowOf(r, r.parentId !== null && inSet.has(r.parentId) ? r.parentId : null));
  }
  const deps = [...ctx.state.deps.values()]
    .filter((d) => inSet.has(d.predId) || inSet.has(d.succId))
    .map((d) => ({
      predId: d.predId,
      succId: d.succId,
      type: d.type,
      lagDays: d.lagDays,
      strictness: d.strictness,
    }));
  return { rows, deps };
}

// ---------------------------------------------------------------------------
// Dependencies
// ---------------------------------------------------------------------------

export function buildAddDependency(
  ctx: OpsContext,
  predId: string,
  succId: string,
  type: TlDepType = 'FS',
  lagDays = 0,
  strictness?: TlDepStrictness,
): BuildResult {
  if (!Number.isInteger(lagDays)) return refuse('Lag is a whole number of working days.');
  const deps = [...ctx.state.deps.values()];
  const ok = canDepend(ctx.tree, deps, predId, succId);
  if (!ok.ok) return refuse(ok.reason);
  const b = newBuilder(ctx);
  // An explicit value is stored, so the link keeps behaving as it was made even
  // if the board's default changes later. A record-only board has no default.
  const mode = ctx.state.board?.dependencyMode ?? 'flexible';
  const chosen: TlDepStrictness = strictness ?? (mode === 'strict' ? 'strict' : 'flexible');
  b.push({
    kind: 'dep.create',
    dep: { id: ctx.newId(), predId, succId, type, lagDays, strictness: chosen },
  });
  return finish(b);
}

export function buildUpdateDependency(
  ctx: OpsContext,
  depId: string,
  fields: { type?: TlDepType; lagDays?: number; strictness?: TlDepStrictness | null },
): BuildResult {
  const dep = ctx.state.deps.get(depId);
  if (!dep) return refuse('That link no longer exists.');
  if (fields.lagDays !== undefined && !Number.isInteger(fields.lagDays)) {
    return refuse('Lag is a whole number of working days.');
  }
  const patch: Record<string, { from: unknown; to: unknown }> = {};
  if (fields.type !== undefined && fields.type !== dep.type) {
    patch.type = { from: dep.type, to: fields.type };
  }
  if (fields.lagDays !== undefined && fields.lagDays !== dep.lagDays) {
    patch.lagDays = { from: dep.lagDays, to: fields.lagDays };
  }
  if (fields.strictness !== undefined && fields.strictness !== dep.strictness) {
    patch.strictness = { from: dep.strictness, to: fields.strictness };
  }
  const b = newBuilder(ctx);
  if (Object.keys(patch).length > 0) {
    b.push({
      kind: 'dep.update',
      id: depId,
      fields: patch as FieldPatch<{
        type: TlDepType;
        lagDays: number;
        strictness: TlDepStrictness | null;
      }>,
    });
  }
  return finish(b);
}

export function buildRemoveDependency(ctx: OpsContext, depId: string): BuildResult {
  if (!ctx.state.deps.has(depId)) return refuse('That link no longer exists.');
  const b = newBuilder(ctx);
  b.push({ kind: 'dep.delete', id: depId });
  return finish(b);
}

/** Builds a batch from ops the caller already vetted (board, baseline and link ops). */
export function buildPlain(ctx: OpsContext, ops: readonly TlBoardOp[]): BuildResult {
  return buildRaw(ctx, ops);
}
