// Applies ops (the local, optimistic side) and change-feed entries (the remote
// side) to the normalized board state, and works out each op's inverse. Pure: no
// fetch, no clock, no store. boardStore.ts owns the timing; this file owns what a
// change MEANS.
//
// ONE FUNCTION PER OP KIND, AND IT DERIVES THE INVERSE. applyOp mutates a
// scratch copy and returns the ops that would undo exactly what it just did,
// computed against the state it saw. Undo, redo, rollback of a rejected op and
// the builders in ops.ts all use that one result, so "what undoes this" is
// defined once and cannot drift from "what this does".
//
// TRASH, NOT DELETION. `rows` holds live rows only (the BoardState contract).
// A deleted subtree moves to `trash`, because the inverse of a delete is a
// row.restore and the client must be able to bring the rows back without a
// round trip. The server removes a deleted row's dependencies and does not bring
// them back, so a delete's inverse is a restore FOLLOWED BY the dep.create ops
// for the links the delete took with it.
//
// FIELD-LEVEL MERGE (applyChanges). A remote create or restore replaces an
// entity with the server's `after`; an update or move takes from `after` only
// the fields the change names. Either way the fields in `skip` are left alone: the fields a local batch has
// pending or in flight. Those keep the local value and the change goes on a held
// list, re-applied when the batch resolves, minus the fields our own batch won.
// Without that, a poll landing mid-save would flicker an edit back to its old
// value and the user's next keystroke would conflict with their own save.
//
// KEYS. A field is named `row:<id>:<field>`, `dep:<id>:<field>`, `board:<field>`;
// `$` stands for the whole entity (create, delete, restore) and `place` for the
// move triple (parentId, level, position). Links and baselines are always whole.

import type {
  FieldPatch,
  TlBaselineMeta,
  TlBoard,
  TlBoardOp,
  TlBoardPayload,
  TlChange,
  TlDependency,
  TlOpResult,
  TlPlacement,
  TlQuotationLink,
  TlRow,
} from '@/domain/timelines';
import { lowestFreeNum } from '@/features/timelines/engine';

export interface Entities {
  board: TlBoard | null;
  /** Live rows only. */
  rows: Map<string, TlRow>;
  deps: Map<string, TlDependency>;
  /** Soft-deleted rows, kept so a restore (undo) needs no round trip. */
  trash: Map<string, TlRow>;
  baselines: TlBaselineMeta[];
  links: TlQuotationLink[];
}

export function emptyEntities(): Entities {
  return {
    board: null,
    rows: new Map(),
    deps: new Map(),
    trash: new Map(),
    baselines: [],
    links: [],
  };
}

export function entitiesFromPayload(p: TlBoardPayload): Entities {
  const e = emptyEntities();
  e.board = p.board;
  for (const r of p.rows) (r.deletedAt === null ? e.rows : e.trash).set(r.id, r);
  for (const d of p.deps) e.deps.set(d.id, d);
  e.baselines = [...p.baselines];
  e.links = [...p.links];
  return e;
}

/** Copies the containers; the entities inside are replaced, never mutated, so they are shared. */
export function cloneEntities(e: Entities): Entities {
  return {
    board: e.board,
    rows: new Map(e.rows),
    deps: new Map(e.deps),
    trash: new Map(e.trash),
    baselines: [...e.baselines],
    links: [...e.links],
  };
}

export interface ApplyCtx {
  /** ISO instant stamped on deletions, archives and baselines. */
  now: string;
  /** The board rev stamped on rows a local op touches. */
  rev: number;
}

export interface OpEffect {
  /** Ops that undo this op, in the order to apply them. */
  inverse: TlBoardOp[];
  /** Dependencies this op removed as a side effect (a delete takes its links with it). */
  dropped: TlDependency[];
}

const NOTHING: OpEffect = { inverse: [], dropped: [] };

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

type Loose = Record<string, unknown>;

export function patchObject<T extends object>(obj: T, fields: object): T {
  const out = { ...obj } as unknown as Loose;
  for (const [k, v] of Object.entries(fields) as [string, { to: unknown } | undefined][]) {
    if (v) out[k] = v.to;
  }
  return out as T;
}

export function invertPatch<T extends object>(fields: FieldPatch<T>): FieldPatch<T> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(fields) as [string, { from: unknown; to: unknown }][]) {
    out[k] = { from: v.to, to: v.from };
  }
  return out as FieldPatch<T>;
}

export function placementOf(r: TlRow): TlPlacement {
  return { parentId: r.parentId, level: r.level, position: r.position };
}

function childrenIndex(rows: ReadonlyMap<string, TlRow>): Map<string | null, TlRow[]> {
  const idx = new Map<string | null, TlRow[]>();
  for (const r of rows.values()) {
    const list = idx.get(r.parentId);
    if (list) list.push(r);
    else idx.set(r.parentId, [r]);
  }
  return idx;
}

/** `id` and every row under it, in the given map. */
export function subtreeOf(rows: ReadonlyMap<string, TlRow>, id: string): TlRow[] {
  const root = rows.get(id);
  if (!root) return [];
  const idx = childrenIndex(rows);
  const out: TlRow[] = [];
  const walk = (r: TlRow): void => {
    out.push(r);
    for (const c of idx.get(r.id) ?? []) walk(c);
  };
  walk(root);
  return out;
}

export function liveNums(e: Entities): number[] {
  return [...e.rows.values()].map((r) => r.num);
}

function removeDepsTouching(e: Entities, ids: ReadonlySet<string>): TlDependency[] {
  const dropped: TlDependency[] = [];
  for (const d of e.deps.values()) {
    if (ids.has(d.predId) || ids.has(d.succId)) dropped.push(d);
  }
  for (const d of dropped) e.deps.delete(d.id);
  return dropped;
}

const depCreate = (d: TlDependency): TlBoardOp => ({
  kind: 'dep.create',
  dep: {
    id: d.id,
    predId: d.predId,
    succId: d.succId,
    type: d.type,
    lagDays: d.lagDays,
    strictness: d.strictness,
  },
});

// ---------------------------------------------------------------------------
// applyOp
// ---------------------------------------------------------------------------

/** Applies one op to `e` IN PLACE (clone first) and returns its inverse. */
export function applyOp(e: Entities, op: TlBoardOp, ctx: ApplyCtx): OpEffect {
  switch (op.kind) {
    case 'board.update': {
      if (!e.board) return NOTHING;
      e.board = patchObject(e.board, op.fields);
      return { inverse: [{ kind: 'board.update', fields: invertPatch(op.fields) }], dropped: [] };
    }
    case 'board.archive': {
      if (!e.board) return NOTHING;
      e.board = { ...e.board, archivedAt: ctx.now };
      return { inverse: [{ kind: 'board.restore' }], dropped: [] };
    }
    case 'board.restore': {
      if (!e.board) return NOTHING;
      e.board = { ...e.board, archivedAt: null, deletedAt: null };
      return { inverse: [{ kind: 'board.archive' }], dropped: [] };
    }
    case 'board.delete': {
      if (!e.board) return NOTHING;
      e.board = { ...e.board, deletedAt: ctx.now };
      return { inverse: [{ kind: 'board.restore' }], dropped: [] };
    }
    case 'row.create': {
      const c = op.row;
      if (e.rows.has(c.id)) return NOTHING;
      const row: TlRow = {
        id: c.id,
        boardId: e.board?.id ?? '',
        parentId: c.parentId,
        level: c.level,
        position: c.position,
        num: c.num ?? lowestFreeNum(liveNums(e)),
        name: c.name ?? '',
        color: c.color ?? null,
        ownerId: c.ownerId ?? null,
        coOwnerId: c.coOwnerId ?? null,
        status: c.status ?? 'not-started',
        statusOverride: c.statusOverride ?? null,
        start: c.start ?? null,
        end: c.end ?? null,
        pct: c.pct ?? 0,
        effortTenths: c.effortTenths ?? null,
        milestone: c.milestone ?? false,
        tags: c.tags ?? [],
        adoId: c.adoId ?? null,
        adoSnapshot: null,
        legacyId: null,
        updatedRev: ctx.rev,
        deletedAt: null,
      };
      e.trash.delete(c.id);
      e.rows.set(row.id, row);
      return { inverse: [{ kind: 'row.delete', id: row.id }], dropped: [] };
    }
    case 'row.update': {
      const row = e.rows.get(op.id);
      if (!row) return NOTHING;
      e.rows.set(row.id, { ...patchObject(row, op.fields), updatedRev: ctx.rev });
      return {
        inverse: [{ kind: 'row.update', id: op.id, fields: invertPatch(op.fields) }],
        dropped: [],
      };
    }
    case 'row.move': {
      const row = e.rows.get(op.id);
      if (!row) return NOTHING;
      const delta = op.to.level - row.level;
      const moved: TlRow = {
        ...row,
        parentId: op.to.parentId,
        level: op.to.level,
        position: op.to.position,
        updatedRev: ctx.rev,
      };
      if (delta !== 0) {
        for (const d of subtreeOf(e.rows, op.id)) {
          if (d.id === op.id) continue;
          e.rows.set(d.id, { ...d, level: (d.level + delta) as TlRow['level'] });
        }
      }
      e.rows.set(row.id, moved);
      return {
        inverse: [{ kind: 'row.move', id: op.id, from: op.to, to: op.from }],
        dropped: [],
      };
    }
    case 'row.delete': {
      if (!e.rows.has(op.id)) return NOTHING;
      const sub = subtreeOf(e.rows, op.id);
      const ids = new Set(sub.map((r) => r.id));
      for (const r of sub) {
        e.rows.delete(r.id);
        e.trash.set(r.id, { ...r, deletedAt: ctx.now });
      }
      const dropped = removeDepsTouching(e, ids);
      return {
        inverse: [{ kind: 'row.restore', id: op.id }, ...dropped.map(depCreate)],
        dropped,
      };
    }
    case 'row.restore': {
      const root = e.trash.get(op.id);
      if (!root) return NOTHING;
      const used = new Set(liveNums(e));
      const idx = childrenIndex(e.trash);
      const walk = (r: TlRow): void => {
        e.trash.delete(r.id);
        let num = r.num;
        if (used.has(num)) num = lowestFreeNum(used);
        used.add(num);
        e.rows.set(r.id, { ...r, num, deletedAt: null, updatedRev: ctx.rev });
        for (const c of idx.get(r.id) ?? []) walk(c);
      };
      walk(root);
      return { inverse: [{ kind: 'row.delete', id: op.id }], dropped: [] };
    }
    case 'dep.create': {
      if (e.deps.has(op.dep.id)) return NOTHING;
      e.deps.set(op.dep.id, { ...op.dep, boardId: e.board?.id ?? '', updatedRev: ctx.rev });
      return { inverse: [{ kind: 'dep.delete', id: op.dep.id }], dropped: [] };
    }
    case 'dep.update': {
      const d = e.deps.get(op.id);
      if (!d) return NOTHING;
      e.deps.set(d.id, { ...patchObject(d, op.fields), updatedRev: ctx.rev });
      return {
        inverse: [{ kind: 'dep.update', id: op.id, fields: invertPatch(op.fields) }],
        dropped: [],
      };
    }
    case 'dep.delete': {
      const d = e.deps.get(op.id);
      if (!d) return NOTHING;
      e.deps.delete(op.id);
      return { inverse: [depCreate(d)], dropped: [] };
    }
    case 'baseline.create': {
      if (e.baselines.some((b) => b.id === op.id)) return NOTHING;
      e.baselines = [
        ...e.baselines,
        { id: op.id, boardId: e.board?.id ?? '', name: op.name, createdAt: ctx.now },
      ];
      return { inverse: [{ kind: 'baseline.delete', id: op.id }], dropped: [] };
    }
    case 'baseline.delete': {
      if (!e.baselines.some((b) => b.id === op.id)) return NOTHING;
      e.baselines = e.baselines.filter((b) => b.id !== op.id);
      // A baseline's rows live on the server only; it cannot be recreated here.
      return NOTHING;
    }
    case 'link.add': {
      if (e.links.some((l) => l.projectId === op.projectId)) return NOTHING;
      e.links = [
        ...e.links,
        { projectId: op.projectId, position: e.links.length, linkedAt: ctx.now },
      ];
      return { inverse: [{ kind: 'link.remove', projectId: op.projectId }], dropped: [] };
    }
    case 'link.remove': {
      if (!e.links.some((l) => l.projectId === op.projectId)) return NOTHING;
      e.links = e.links.filter((l) => l.projectId !== op.projectId);
      return { inverse: [{ kind: 'link.add', projectId: op.projectId }], dropped: [] };
    }
  }
}

/** Applies `ops` in order to a copy of `e`; `inverses[i]` undoes `ops[i]`. */
export function applyOps(
  e: Entities,
  ops: readonly TlBoardOp[],
  ctx: ApplyCtx,
): { entities: Entities; inverses: TlBoardOp[][]; dropped: TlDependency[] } {
  const entities = cloneEntities(e);
  const inverses: TlBoardOp[][] = [];
  const dropped: TlDependency[] = [];
  for (const op of ops) {
    const fx = applyOp(entities, op, ctx);
    inverses.push(fx.inverse);
    dropped.push(...fx.dropped);
  }
  return { entities, inverses, dropped };
}

/** The ops that undo a batch: every op's inverse, last op first. */
export function flattenInverses(inverses: readonly (readonly TlBoardOp[])[]): TlBoardOp[] {
  const out: TlBoardOp[] = [];
  for (let i = inverses.length - 1; i >= 0; i -= 1) out.push(...inverses[i]);
  return out;
}

// ---------------------------------------------------------------------------
// Pending keys
// ---------------------------------------------------------------------------

/** The keys a batch's ops write; remote changes to these are held until it resolves. */
export function pendingKeys(ops: readonly TlBoardOp[]): Set<string> {
  const keys = new Set<string>();
  const fieldKeys = (prefix: string, fields: object): void => {
    for (const k of Object.keys(fields)) keys.add(`${prefix}:${k}`);
  };
  for (const op of ops) {
    switch (op.kind) {
      case 'board.update':
        fieldKeys('board', op.fields);
        break;
      case 'board.archive':
      case 'board.restore':
      case 'board.delete':
        keys.add('board:$');
        break;
      case 'row.create':
        keys.add(`row:${op.row.id}:$`);
        break;
      case 'row.update':
        fieldKeys(`row:${op.id}`, op.fields);
        break;
      case 'row.move':
        keys.add(`row:${op.id}:place`);
        break;
      case 'row.delete':
      case 'row.restore':
        keys.add(`row:${op.id}:$`);
        break;
      case 'dep.create':
        keys.add(`dep:${op.dep.id}:$`);
        break;
      case 'dep.update':
        fieldKeys(`dep:${op.id}`, op.fields);
        break;
      case 'dep.delete':
        keys.add(`dep:${op.id}:$`);
        break;
      case 'baseline.create':
      case 'baseline.delete':
        keys.add(`baseline:${op.id}:$`);
        break;
      case 'link.add':
      case 'link.remove':
        keys.add(`link:${op.projectId}:$`);
        break;
    }
  }
  return keys;
}

// ---------------------------------------------------------------------------
// Remote changes
// ---------------------------------------------------------------------------

const PLACE_FIELDS = new Set(['parentId', 'level', 'position']);

// BOOKKEEPING KEYS ride along with every partial update: they say which batch
// last touched the entity, not what the user changed.
const BOOKKEEPING = ['updatedRev', 'rev', 'updatedAt'] as const;

/** The keys a change rewrote: its `fields` for an update or a move, null (all) otherwise. */
export function changedKeys(c: TlChange): readonly string[] | null {
  return c.op === 'update' || c.op === 'move' ? Object.keys(c.fields) : null;
}

function mergeSkipping<T extends object>(
  cur: T,
  after: T,
  prefix: string,
  skip: ReadonlySet<string>,
  keys: readonly string[] | null,
  isRow = false,
): { merged: T; held: boolean } {
  const curLoose = cur as Loose;
  const afterLoose = after as Loose;
  // AN UPDATE TOUCHES ONLY ITS OWN FIELDS. `after` is the whole entity as the
  // server held it after that batch, which can predate a later batch of ours whose
  // echo we skip by opId. Copying all of `after` would put back the value our own
  // confirmed edit replaced (A renames a row, B sets its status, B's poll reads
  // A's change and B's status reverts). So start from what we have and take only
  // the fields the change names.
  const merged = (keys === null ? { ...after } : { ...cur }) as Loose;
  let held = false;
  for (const k of keys ?? Object.keys(after)) {
    if (!(k in afterLoose)) continue;
    const fk = isRow && PLACE_FIELDS.has(k) ? 'place' : k;
    if (skip.has(`${prefix}:${fk}`)) {
      merged[k] = curLoose[k];
      held = true;
    } else {
      merged[k] = afterLoose[k];
    }
  }
  if (keys !== null) {
    for (const k of BOOKKEEPING) if (k in afterLoose) merged[k] = afterLoose[k];
  }
  return { merged: merged as T, held };
}

/**
 * Applies remote feed entries to a copy of `e`. `skip` is the pending-key set.
 * Changes that were partly or wholly held come back in `held` to be re-applied
 * once the batch holding the key resolves.
 */
export function applyChanges(
  e: Entities,
  changes: readonly TlChange[],
  skip: ReadonlySet<string>,
  ctx: ApplyCtx,
): { entities: Entities; held: TlChange[] } {
  const out = cloneEntities(e);
  const held: TlChange[] = [];

  for (const c of changes) {
    switch (c.entity) {
      case 'row': {
        if (skip.has(`row:${c.entityId}:$`)) {
          held.push(c);
          break;
        }
        const after = c.after as TlRow | null;
        if (after === null || after.deletedAt !== null) {
          applyOp(out, { kind: 'row.delete', id: c.entityId }, ctx);
          break;
        }
        const cur = out.rows.get(c.entityId);
        if (!cur) {
          if (out.trash.has(c.entityId) && c.op !== 'restore') break;
          out.trash.delete(c.entityId);
          out.rows.set(after.id, after);
          break;
        }
        const { merged, held: wasHeld } = mergeSkipping(
          cur,
          after,
          `row:${c.entityId}`,
          skip,
          changedKeys(c),
          true,
        );
        out.rows.set(cur.id, merged);
        if (wasHeld) held.push(c);
        break;
      }
      case 'dependency': {
        if (skip.has(`dep:${c.entityId}:$`)) {
          held.push(c);
          break;
        }
        const after = c.after as TlDependency | null;
        if (after === null) {
          out.deps.delete(c.entityId);
          break;
        }
        const cur = out.deps.get(c.entityId);
        if (!cur) {
          out.deps.set(after.id, after);
          break;
        }
        const { merged, held: wasHeld } = mergeSkipping(
          cur,
          after,
          `dep:${c.entityId}`,
          skip,
          changedKeys(c),
        );
        out.deps.set(cur.id, merged);
        if (wasHeld) held.push(c);
        break;
      }
      case 'board': {
        const after = c.after as TlBoard | null;
        if (after === null || !out.board) break;
        if (skip.has('board:$')) {
          held.push(c);
          break;
        }
        const { merged, held: wasHeld } = mergeSkipping(
          out.board,
          after,
          'board',
          skip,
          changedKeys(c),
        );
        out.board = merged;
        if (wasHeld) held.push(c);
        break;
      }
      case 'baseline': {
        if (skip.has(`baseline:${c.entityId}:$`)) {
          held.push(c);
          break;
        }
        const after = c.after as TlBaselineMeta | null;
        out.baselines = out.baselines.filter((b) => b.id !== c.entityId);
        if (after !== null) out.baselines.push(after);
        break;
      }
      case 'link': {
        if (skip.has(`link:${c.entityId}:$`)) {
          held.push(c);
          break;
        }
        const after = c.after as TlQuotationLink | null;
        out.links = out.links.filter((l) => l.projectId !== c.entityId);
        if (after !== null) out.links.push(after);
        break;
      }
      default:
        break;
    }
  }
  return { entities: out, held };
}

// ---------------------------------------------------------------------------
// Resolving a batch against the server's answer
// ---------------------------------------------------------------------------

export type ResolveNote =
  | {
      kind: 'conflict';
      field: string | null;
      rowName: string | null;
      /** For a row field edit: the row and the value this tab tried to write. */
      rowId?: string;
      mine?: unknown;
    }
  | { kind: 'rejected'; reason: string }
  | { kind: 'deleted-elsewhere'; rowId: string; rowName: string | null };

function targetOf(op: TlBoardOp): { entity: 'row' | 'dep' | 'board' | 'other'; id: string } {
  switch (op.kind) {
    case 'row.create':
      return { entity: 'row', id: op.row.id };
    case 'row.update':
    case 'row.move':
    case 'row.delete':
    case 'row.restore':
      return { entity: 'row', id: op.id };
    case 'dep.create':
      return { entity: 'dep', id: op.dep.id };
    case 'dep.update':
    case 'dep.delete':
      return { entity: 'dep', id: op.id };
    case 'board.update':
    case 'board.archive':
    case 'board.restore':
    case 'board.delete':
      return { entity: 'board', id: '' };
    default:
      return { entity: 'other', id: '' };
  }
}

function rollback(e: Entities, inverse: readonly TlBoardOp[], ctx: ApplyCtx): void {
  for (const op of inverse) applyOp(e, op, ctx);
}

/**
 * Folds the server's answer for one batch into local state. A conflicted field
 * ADOPTS the server's value; a conflicted or rejected op is rolled back with its
 * own inverse; an edit against a row that was deleted elsewhere removes the row
 * and notes it so the view can offer Restore.
 */
export function resolveBatch(
  entities: Entities,
  batch: { ops: readonly TlBoardOp[]; inverses: readonly (readonly TlBoardOp[])[] },
  result: TlOpResult,
  ctx: ApplyCtx,
): { entities: Entities; failed: Set<number>; notes: ResolveNote[]; appliedKeys: Set<string> } {
  const e = cloneEntities(entities);
  const failed = new Set<number>();
  const notes: ResolveNote[] = [];

  for (const rej of result.rejected) {
    if (failed.has(rej.opIndex)) continue;
    failed.add(rej.opIndex);
    rollback(e, batch.inverses[rej.opIndex] ?? [], ctx);
    notes.push({ kind: 'rejected', reason: rej.reason });
  }

  for (const cf of result.conflicts) {
    const op = batch.ops[cf.opIndex];
    if (!op || failed.has(cf.opIndex)) continue;
    failed.add(cf.opIndex);
    const target = targetOf(op);
    const nameOf = (): string | null =>
      target.entity === 'row'
        ? ((e.rows.get(target.id) ?? e.trash.get(target.id))?.name ?? null)
        : null;
    const rowName = nameOf();

    const isFieldOp =
      op.kind === 'row.update' || op.kind === 'dep.update' || op.kind === 'board.update';
    if (cf.reason === 'changed' && cf.field !== null && isFieldOp) {
      if (target.entity === 'row') {
        const row = e.rows.get(target.id);
        if (row) e.rows.set(row.id, { ...row, [cf.field]: cf.server });
      } else if (target.entity === 'dep') {
        const dep = e.deps.get(target.id);
        if (dep) e.deps.set(dep.id, { ...dep, [cf.field]: cf.server });
      } else if (e.board) {
        e.board = { ...e.board, [cf.field]: cf.server } as TlBoard;
      }
      if (op.kind === 'row.update') {
        const lost = (op.fields as Record<string, { from: unknown; to: unknown } | undefined>)[
          cf.field
        ];
        notes.push({ kind: 'conflict', field: cf.field, rowName, rowId: op.id, mine: lost?.to });
      } else {
        notes.push({ kind: 'conflict', field: cf.field, rowName });
      }
      continue;
    }

    rollback(e, batch.inverses[cf.opIndex] ?? [], ctx);
    if (cf.reason === 'deleted') {
      if (target.entity === 'row') {
        applyOp(e, { kind: 'row.delete', id: target.id }, ctx);
        notes.push({ kind: 'deleted-elsewhere', rowId: target.id, rowName });
      } else if (target.entity === 'dep') {
        e.deps.delete(target.id);
      }
      continue;
    }
    const srv = cf.server;
    if (typeof srv === 'object' && srv !== null && 'id' in srv) {
      if (target.entity === 'row' && e.rows.has(target.id)) e.rows.set(target.id, srv as TlRow);
      if (target.entity === 'dep' && e.deps.has(target.id))
        e.deps.set(target.id, srv as TlDependency);
    }
    notes.push({ kind: 'conflict', field: cf.field, rowName });
  }

  for (const a of result.assigned) {
    const row = e.rows.get(a.rowId);
    if (row && row.num !== a.num) e.rows.set(row.id, { ...row, num: a.num });
  }

  const appliedOps = batch.ops.filter((_, i) => !failed.has(i));
  return { entities: e, failed, notes, appliedKeys: pendingKeys(appliedOps) };
}
