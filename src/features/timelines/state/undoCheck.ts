// Whether a history step can still be undone (or redone) without clobbering
// someone else, checked against the board as this tab now sees it, BEFORE the
// inverse is sent. docs/design/2026-12-undo-redo-timelines.md has the rules.
//
// THE INVERSE CARRIES MOST OF WHAT IT NEEDS. A field edit's inverse has `from`
// = the value the step wrote; a move's inverse has `from` = where the step put
// the row. If the board no longer shows that, someone else changed it since.
// Two inverses carry nothing to compare: deleting a row the step created (or
// restored) and deleting a link it added. For those the step keeps an AFTER
// IMAGE, taken from the state the step left (`afterImageOf`), and the row, its
// subtree and the link must still match it. Without that an undo of "Add row"
// would delete a row a colleague has since filled in, and the server would not
// stop it: a delete is checked against `baseRev`, and the undo's is current.
//
// WALKED IN ORDER ON A SCRATCH COPY. A delete's inverse is a restore followed
// by the links it removed; the links' ends are live only once the restore has
// run. So each inverse op is checked against the state the ops before it leave.
//
// PER FIELD, AS THE SERVER MERGES. A colleague who edited a different field of
// the same row does not block; one who changed the same field does, unless
// they put back exactly the value the step wrote.
//
// Values compare as canonical JSON, as db/timelinesOps.ts does, so tags compare
// as arrays and key order inside an object never matters.

import type { TlBoardOp, TlDependency, TlRow } from '@/domain/timelines';
import { applyOp, cloneEntities, placementOf, subtreeOf } from './apply';
import type { ApplyCtx, Entities } from './apply';

/** The row fields an after image compares; server-owned ones (num, revs, ADO snapshot) are left out. */
const ROW_FIELDS = [
  'parentId',
  'level',
  'position',
  'name',
  'color',
  'ownerId',
  'coOwnerId',
  'status',
  'statusOverride',
  'start',
  'end',
  'pct',
  'effortTenths',
  'milestone',
  'tags',
  'adoId',
] as const satisfies readonly (keyof TlRow)[];

const DEP_FIELDS = [
  'predId',
  'succId',
  'type',
  'lagDays',
  'strictness',
] as const satisfies readonly (keyof TlDependency)[];

type RowImage = Pick<TlRow, (typeof ROW_FIELDS)[number]>;
type DepImage = Pick<TlDependency, (typeof DEP_FIELDS)[number]>;

export interface AfterImage {
  /** For each row an inverse deletes: that row and every row under it, as the step left them. */
  rows: ReadonlyMap<string, ReadonlyMap<string, RowImage>>;
  /** For each link an inverse deletes: the link as the step left it. */
  deps: ReadonlyMap<string, DepImage>;
}

/** What stopped a step: the item to name and, when it is a row, the row and field to look up. */
export interface Blocked {
  /** The row whose activity names the person; null for a board-level or link change. */
  rowId: string | null;
  /** The field that moved; null when the whole row or link did. */
  field: string | null;
  /** “Design”, the link between “A” and “B”, this board. */
  itemName: string;
}

function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'undefined';
}

export const sameValue = (a: unknown, b: unknown): boolean => canon(a) === canon(b);

function pick<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) out[k] = obj[k];
  return out;
}

/** The after image of a step: taken from the state the step left, for its inverse's deletes. */
export function afterImageOf(
  state: Entities,
  inverses: readonly (readonly TlBoardOp[])[],
): AfterImage {
  const rows = new Map<string, Map<string, RowImage>>();
  const deps = new Map<string, DepImage>();
  for (const inv of inverses) {
    for (const op of inv) {
      if (op.kind === 'row.delete' && !rows.has(op.id)) {
        rows.set(
          op.id,
          new Map(subtreeOf(state.rows, op.id).map((r) => [r.id, pick(r, ROW_FIELDS)])),
        );
      } else if (op.kind === 'dep.delete') {
        const d = state.deps.get(op.id);
        if (d) deps.set(op.id, pick(d, DEP_FIELDS));
      }
    }
  }
  return { rows, deps };
}

const quoted = (name: string): string => `\u201c${name}\u201d`;

function rowName(e: Entities, id: string): string {
  const r = e.rows.get(id) ?? e.trash.get(id);
  return r ? quoted(r.name.trim() === '' ? `#${r.num}` : r.name) : 'a row';
}

function linkName(e: Entities, predId: string, succId: string): string {
  return `the link between ${rowName(e, predId)} and ${rowName(e, succId)}`;
}

function firstChangedField(current: object, fields: object): string | null | undefined {
  const cur = current as Record<string, unknown>;
  for (const [k, v] of Object.entries(fields) as [string, { from: unknown } | undefined][]) {
    if (v && !sameValue(cur[k], v.from)) return k;
  }
  return undefined;
}

/** Why `op` cannot run on `e` without clobbering someone, or null when it can. */
function checkOp(e: Entities, op: TlBoardOp, after: AfterImage): Blocked | null {
  switch (op.kind) {
    case 'row.update': {
      const row = e.rows.get(op.id);
      if (!row) return { rowId: op.id, field: null, itemName: rowName(e, op.id) };
      const field = firstChangedField(row, op.fields);
      return field === undefined ? null : { rowId: op.id, field, itemName: rowName(e, op.id) };
    }
    case 'row.move': {
      const row = e.rows.get(op.id);
      if (row && sameValue(placementOf(row), op.from)) return null;
      return { rowId: op.id, field: null, itemName: rowName(e, op.id) };
    }
    case 'row.delete': {
      const image = after.rows.get(op.id);
      if (!e.rows.has(op.id)) {
        // Already gone: deleting it again changes nothing, unless someone
        // else's delete is what we would be taking credit for. Either way
        // there is nothing of theirs to erase.
        return null;
      }
      if (!image) return null;
      const now = subtreeOf(e.rows, op.id);
      const blocked = (id: string, field: string | null): Blocked => ({
        rowId: id,
        field,
        itemName: rowName(e, id),
      });
      // A row of the image that is gone was removed by an earlier op of this
      // inverse (a child created in the same step) or deleted by someone:
      // either way nothing of theirs is erased. A row that is NEW under it is.
      for (const r of now) {
        const was = image.get(r.id);
        if (!was) return blocked(r.parentId ?? op.id, null);
        for (const k of ROW_FIELDS) {
          if (!sameValue(r[k], was[k])) return blocked(r.id, k);
        }
      }
      return null;
    }
    case 'row.restore': {
      if (e.trash.has(op.id) && !e.rows.has(op.id)) return null;
      return { rowId: op.id, field: null, itemName: rowName(e, op.id) };
    }
    case 'dep.create': {
      const { id, predId, succId } = op.dep;
      if (!e.deps.has(id) && e.rows.has(predId) && e.rows.has(succId)) return null;
      return {
        rowId: e.rows.has(succId) ? succId : predId,
        field: null,
        itemName: linkName(e, predId, succId),
      };
    }
    case 'dep.update': {
      const d = e.deps.get(op.id);
      if (!d) return { rowId: null, field: null, itemName: 'a link' };
      const field = firstChangedField(d, op.fields);
      return field === undefined
        ? null
        : { rowId: d.succId, field, itemName: linkName(e, d.predId, d.succId) };
    }
    case 'dep.delete': {
      const d = e.deps.get(op.id);
      if (!d) return null;
      const was = after.deps.get(op.id);
      if (!was || DEP_FIELDS.every((k) => sameValue(d[k], was[k]))) return null;
      return { rowId: d.succId, field: null, itemName: linkName(e, d.predId, d.succId) };
    }
    case 'board.update': {
      if (!e.board) return null;
      const field = firstChangedField(e.board, op.fields);
      return field === undefined ? null : { rowId: null, field, itemName: 'this board' };
    }
    default:
      return null;
  }
}

/**
 * Null when `inverse` can be sent as it stands; otherwise what stopped it.
 * `state` is the board as this tab sees it now, pending batches included.
 */
export function checkInverse(
  state: Entities,
  inverse: readonly TlBoardOp[],
  after: AfterImage,
  ctx: ApplyCtx,
): Blocked | null {
  const scratch = cloneEntities(state);
  for (const op of inverse) {
    const b = checkOp(scratch, op, after);
    if (b) return b;
    applyOp(scratch, op, ctx);
  }
  return null;
}
