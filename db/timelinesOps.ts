// Timelines writes: the op applier for boards and the workspace, board
// creation and duplication, and the retention purge. Reads are
// db/timelines.ts; the request shapes are db/timelinesWire.ts.
//
// ONE BATCH, ONE TRANSACTION, ONE LOCK, ONE REV. A batch takes its board's row
// (or the workspace singleton) FOR UPDATE, so two batches on one board commit
// one after the other and the rev order IS the commit order: a poller reading
// `rev > n` never skips a change (db/migrations/0011 has the argument). The rev
// goes up by one only when something actually changed, and every change the
// batch made is written to tl_change at that rev, seq 0..n, as
// `{opId, fields, after}`.
//
// IDEMPOTENT BY opId. The batch's client-chosen id is looked up AFTER the lock
// is held, so a retry racing its own first attempt waits for it and then gets
// its stored answer (`replayed: true`), never a second application.
//
// FIELD-LEVEL MERGE. Each patched field carries `{from, to}`. A field
// conflicts only when the stored value is neither: if it already equals `to`
// someone made the same edit, and if it equals `from` nobody else touched it.
// Values compare as canonical JSON, so tags compare as arrays. Different
// fields of one row edited by two people both survive.
//
// EDIT BEATS DELETE, BOTH WAYS. Deleting a row (or a live descendant) that
// changed after the client's `baseRev` is a conflict (`changed`); editing or
// moving a soft-deleted row is a conflict (`deleted`) carrying the row, so the
// client can offer Restore. The rev checked is the one the row had when the
// batch started, so a batch's own earlier edit never blocks its own delete.
//
// THE BOARD IS LOADED ONCE, then validated in memory. Parent, depth, number,
// cycle and ADO checks are a walk over maps, not a query per op, so a 500-op
// paste costs one write per op and not five round trips. The writes still go
// out op by op, in order.
//
// A CONSTRAINT ERROR IS A REJECTION, NEVER A 500. The in-memory checks should
// leave nothing for the table constraints to refuse; if one fires anyway
// (SQLSTATE class 22 or 23, as db/api.ts maps them), the whole batch is rolled
// back and re-run in CAREFUL mode, one SAVEPOINT per op, so the op that broke a
// rule is rejected with a sentence and the rest still apply. The fast path pays
// nothing for the safety net.
//
// NO ENGINE IMPORT. db/ runs under bare node (db/portability.test.ts) and
// src/features/timelines/engine uses the `@/` alias, so the dependency rules this file
// needs -- self link, ancestor link, cycle -- are a small graph walk below. The
// walk treats a row as reachable from its ancestors' successors and from its
// own ancestors' starts, which is stricter than a plain edge cycle: a link that
// would make a group wait for its own child is a loop too.
//
// A VERSION OPENS EACH EDITING SESSION (RQ-0004, db/timelinesVersions.ts). Under
// the lock, a batch whose board's latest change is missing, by someone else or
// older than 30 minutes serialises the board as it stood before the batch, and
// stores it in tl_board_version only if the batch bumps rev. A time machine
// restore (db/timelinesRestore.ts) is an ordinary batch of diff ops run through
// runBoardBatch with BatchExtras: it always takes a version first, so it can be
// undone, and stamps its changes with the time it restored to.
//
// RETENTION: feed entries 90 days, batch answers 7, soft-deleted rows and
// boards 30, versions 30 (purgeExpired, run from the write path by
// server/timelines/retention.ts).
//
// PORTABLE UNDER BARE NODE: relative `.ts` imports, no enums, no parameter
// properties, no `@/` aliases.

import { randomBytes } from 'node:crypto';
import type { PgConnection, PgDatabase } from './pg.ts';
import type {
  DbTlArea,
  DbTlBaseline,
  DbTlBoard,
  DbTlBoardQuotation,
  DbTlBudgetGroup,
  DbTlDependency,
  DbTlOp,
  DbTlPerson,
  DbTlRow,
  DbTlWorkspace,
} from './rows.generated.ts';
import { canonicalJson } from './sources.ts';
import { capturePayload, insertVersion, isNewSession } from './timelinesVersions.ts';
import {
  areaFromDb,
  baselineFromDb,
  boardFromDb,
  budgetGroupFromDb,
  depFromDb,
  linkFromDb,
  personFromDb,
  rowFromDb,
  settingsFromDb,
  tagsToDb,
  type TlScope,
} from './timelines.ts';
import type {
  BoardCopyReset,
  TlArea,
  TlBaselineMeta,
  TlBoard,
  TlBoardOp,
  TlBudgetGroup,
  TlChange,
  TlDependency,
  TlEntity,
  TlKeyContactField,
  TlOpBatch,
  TlOpConflict,
  TlOpResult,
  TlPerson,
  TlPlacement,
  TlQuotationLink,
  TlRow,
  TlWorkspaceOp,
  TlWorkspaceSettings,
} from '../src/domain/timelines.ts';
import { TL_KEY_CONTACT_ROLES } from '../src/domain/timelines.ts';

// ---------------------------------------------------------------------------
// Sentences. One each: what happened, whether the work is safe, what to do.
// ---------------------------------------------------------------------------

export const SAY = {
  boardDeleted:
    'This board was deleted. Nothing was changed; restore it from the board list to edit it again.',
  boardArchived: 'This board is archived. Nothing was changed; restore it to edit it again.',
  rowIdTaken: 'A row with this id already exists. Nothing was changed; reload the board.',
  rowGone:
    'This row no longer exists. Nothing was changed; reload the board to see the current plan.',
  rowPurged:
    'This row was deleted more than 30 days ago and cannot be restored. Nothing was changed.',
  levelParent:
    'A group sits at the top and every item sits under a row. Nothing was changed; reload the board.',
  parentGone:
    'The row this goes under was deleted. Nothing was changed; pick another place for it.',
  depth:
    'Rows nest at most three levels deep: group, item, sub-item. Nothing was changed; pick a shallower place.',
  intoItself: 'A row cannot move inside itself. Nothing was changed; pick another place for it.',
  restoreParentFirst:
    'The row this sat under is deleted or has moved. Nothing was changed; restore or recreate that row first.',
  datesReversed:
    'The end date is before the start date. Nothing was changed; pick an end on or after the start.',
  unknownPerson:
    'That person is no longer in the people list. Nothing was changed; pick someone else.',
  adoTaken: (num: number) =>
    `That DevOps work item is already on row #${num} of this board. Nothing was changed; use another one.`,
  depIdTaken: 'A link with this id already exists. Nothing was changed; reload the board.',
  depRowGone: 'One of the two rows was deleted. Nothing was changed; reload the board.',
  depSelf: 'A row cannot depend on itself. Nothing was changed.',
  depFamily:
    'A row cannot depend on its own group or on its own sub-items. Nothing was changed; link it to another row.',
  depDuplicate: 'These two rows are already linked. Nothing was changed.',
  depCycle:
    'That link would make a loop, with rows waiting for each other. Nothing was changed; remove one of the links first.',
  baselineIdTaken: 'A baseline with this id already exists. Nothing was changed; reload the board.',
  linkNeedsCockpit:
    'Linking quotations needs access to the cockpit. Nothing was changed; ask an admin for viewer access.',
  unknownContact:
    'That key contact is no longer in the people list. Nothing was changed; pick someone else.',
  unknownBudgetGroup:
    'That budget group no longer exists. Nothing was changed; pick another one or none.',
  personIdTaken:
    'A person with this id already exists. Nothing was changed; reload the people list.',
  personNameTaken:
    'Someone with that name is already in the people list. Nothing was changed; use a different name.',
  unknownArea: 'That area no longer exists. Nothing was changed; pick another one or none.',
  reassignUnknown:
    'The person to hand the work to is not in the people list. Nothing was changed; pick someone else.',
  areaIdTaken: 'An area with this id already exists. Nothing was changed; reload the people list.',
  areaNameTaken:
    'An area with that name already exists. Nothing was changed; use a different name.',
  groupIdTaken:
    'A budget group with this id already exists. Nothing was changed; reload the people list.',
  settingsAdminOnly: 'Only an admin can change workspace settings. Nothing was changed.',
  constraint:
    'This change breaks a rule of the plan, so it was not saved. The rest of the batch was kept; reload the board if anything looks wrong.',
} as const;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** SQLSTATE class 22 (data exception) or 23 (integrity constraint): the request's fault. */
export function isSqlClientError(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const code = (e as { code?: unknown }).code;
  return typeof code === 'string' && (code.startsWith('22') || code.startsWith('23'));
}

/** 22 characters of [A-Za-z0-9_-], like the ids the client mints. */
export function newTlId(): string {
  return randomBytes(16).toString('base64url');
}

/** The smallest positive integer not in `used`. */
export function lowestFree(used: ReadonlySet<number>): number {
  let n = 1;
  while (used.has(n)) n += 1;
  return n;
}

const same = (a: unknown, b: unknown): boolean =>
  canonicalJson(a === undefined ? null : a) === canonicalJson(b === undefined ? null : b);

type Fields = Record<string, { from: unknown; to: unknown }>;

interface Change {
  scope: TlScope;
  scopeId: string;
  entity: TlEntity;
  entityId: string;
  op: TlChange['op'];
  fields: Fields;
  after: unknown;
}

type ConflictBody = Omit<TlOpConflict, 'opIndex'>;

type OpOutcome =
  | {
      kind: 'applied';
      changes: Change[];
      conflicts: ConflictBody[];
      assigned: { rowId: string; num: number }[];
    }
  | { kind: 'conflict'; conflicts: ConflictBody[] }
  | { kind: 'rejected'; reason: string };

const applied = (
  changes: Change[] = [],
  conflicts: ConflictBody[] = [],
  assigned: { rowId: string; num: number }[] = [],
): OpOutcome => ({ kind: 'applied', changes, conflicts, assigned });

const rejected = (reason: string): OpOutcome => ({ kind: 'rejected', reason });

/**
 * Split a patch against the stored values: which fields to write (with the
 * stored value as `from`), which conflict, and how many were already settled.
 */
function mergePatch(current: Record<string, unknown>, patch: Fields) {
  const apply: Fields = {};
  const conflicts: ConflictBody[] = [];
  let settled = 0;
  for (const [key, pair] of Object.entries(patch)) {
    const stored = current[key] ?? null;
    if (same(stored, pair.to)) settled += 1;
    else if (same(stored, pair.from)) apply[key] = { from: stored, to: pair.to };
    else conflicts.push({ field: key, server: stored, reason: 'changed' });
  }
  return { apply, conflicts, settled, any: Object.keys(apply).length > 0 };
}

/** The outcome of a patch op that changed nothing because every field clashed. */
const allConflicted = (m: ReturnType<typeof mergePatch>): OpOutcome | null =>
  !m.any && m.settled === 0 ? { kind: 'conflict', conflicts: m.conflicts } : null;

/** The tables `updateById` may touch; the name is interpolated, so it is a literal union. */
type UpdatableTable =
  | 'tl_area'
  | 'tl_board'
  | 'tl_budget_group'
  | 'tl_dependency'
  | 'tl_person'
  | 'tl_row'
  | 'tl_workspace';

/** `UPDATE table SET a = $2, b = $3 ... WHERE id = $1`. */
async function updateById(
  tx: PgConnection,
  table: UpdatableTable,
  id: string,
  sets: ReadonlyArray<readonly [string, unknown]>,
): Promise<void> {
  if (sets.length === 0) return;
  const assignments = sets.map(([col], i) => `${col} = $${i + 2}`).join(', ');
  await tx.query(`UPDATE ${table} SET ${assignments} WHERE id = $1`, [
    id,
    ...sets.map(([, v]) => v),
  ]);
}

interface ChangeRow {
  scope: TlScope;
  scopeId: string;
  rev: number;
  seq: number;
  entity: string;
  entityId: string;
  op: string;
  diff: string;
}

async function insertChanges(
  tx: PgConnection,
  rows: readonly ChangeRow[],
  at: string,
  actor: string | null,
): Promise<void> {
  if (rows.length === 0) return;
  await tx.query(
    `INSERT INTO tl_change (scope, scope_id, rev, seq, at, actor, entity, entity_id, op, diff)
     SELECT t.scope, t.scope_id, t.rev, t.seq, $5, $6, t.entity, t.entity_id, t.op, t.diff::jsonb
       FROM unnest($1::text[], $2::text[], $3::integer[], $4::integer[],
                   $7::text[], $8::text[], $9::text[], $10::text[])
         AS t(scope, scope_id, rev, seq, entity, entity_id, op, diff)`,
    [
      rows.map((r) => r.scope),
      rows.map((r) => r.scopeId),
      rows.map((r) => r.rev),
      rows.map((r) => r.seq),
      at,
      actor,
      rows.map((r) => r.entity),
      rows.map((r) => r.entityId),
      rows.map((r) => r.op),
      rows.map((r) => r.diff),
    ],
  );
}

function toChangeRows(
  changes: readonly Change[],
  rev: number,
  opId: string,
  restored?: { at: string; id: string },
): ChangeRow[] {
  const extra =
    restored === undefined ? {} : { restoredTo: restored.at, restoredToId: restored.id };
  return changes.map((c, seq) => ({
    scope: c.scope,
    scopeId: c.scopeId,
    rev,
    seq,
    entity: c.entity,
    entityId: c.entityId,
    op: c.op,
    diff: JSON.stringify({ opId, fields: c.fields, after: c.after ?? null, ...extra }),
  }));
}

async function insertOp(
  tx: PgConnection,
  opId: string,
  scope: TlScope,
  scopeId: string,
  now: string,
  result: unknown,
): Promise<void> {
  await tx.query(
    'INSERT INTO tl_op (op_id, scope, scope_id, applied_at, result) VALUES ($1, $2, $3, $4, $5::jsonb)',
    [opId, scope, scopeId, now, JSON.stringify(result)],
  );
}

function storedResult(op: DbTlOp): TlOpResult {
  const raw = (typeof op.result === 'string' ? JSON.parse(op.result) : op.result) as TlOpResult;
  return { ...raw, replayed: true };
}

// ---------------------------------------------------------------------------
// Board state, held in memory for the length of one batch
// ---------------------------------------------------------------------------

interface BoardState {
  board: TlBoard;
  /** Every row of the board, soft-deleted ones included. */
  rows: Map<string, TlRow>;
  /** updated_rev as it stood when the batch started: the delete rule reads this. */
  origRev: Map<string, number>;
  deps: Map<string, TlDependency>;
  baselines: Map<string, TlBaselineMeta>;
  links: Map<string, TlQuotationLink>;
  people: Set<string>;
  budgetGroups: Set<string>;
  /** Ids this batch wants to create that already exist on ANOTHER board. */
  foreignIds: Set<string>;
}

function createIdsOf(ops: readonly TlBoardOp[]): string[] {
  const ids: string[] = [];
  for (const op of ops) {
    if (op.kind === 'row.create') ids.push(op.row.id);
    else if (op.kind === 'dep.create') ids.push(op.dep.id);
    else if (op.kind === 'baseline.create') ids.push(op.id);
  }
  return ids;
}

async function loadBoardState(
  tx: PgConnection,
  board: DbTlBoard,
  ops: readonly TlBoardOp[],
  origRev?: Map<string, number>,
): Promise<BoardState> {
  const id = board.id;
  const rows = await tx.query<DbTlRow>('SELECT * FROM tl_row WHERE board_id = $1', [id]);
  const deps = await tx.query<DbTlDependency>('SELECT * FROM tl_dependency WHERE board_id = $1', [
    id,
  ]);
  const baselines = await tx.query<DbTlBaseline>('SELECT * FROM tl_baseline WHERE board_id = $1', [
    id,
  ]);
  const links = await tx.query<DbTlBoardQuotation>(
    'SELECT * FROM tl_board_quotation WHERE board_id = $1',
    [id],
  );
  const people = await tx.query<{ id: string }>('SELECT id FROM tl_person');
  const groups = await tx.query<{ id: string }>('SELECT id FROM tl_budget_group');
  const wanted = createIdsOf(ops);
  const foreign =
    wanted.length === 0
      ? []
      : await tx.query<{ id: string }>(
          `SELECT id FROM tl_row WHERE id = ANY($1::text[]) AND board_id <> $2
           UNION ALL SELECT id FROM tl_dependency WHERE id = ANY($1::text[]) AND board_id <> $2
           UNION ALL SELECT id FROM tl_baseline WHERE id = ANY($1::text[]) AND board_id <> $2`,
          [wanted, id],
        );
  const keep = origRev ?? new Map<string, number>();
  for (const r of rows) if (!keep.has(r.id)) keep.set(r.id, r.updated_rev);
  return {
    board: boardFromDb(board),
    rows: new Map(rows.map((r) => [r.id, rowFromDb(r)])),
    origRev: keep,
    deps: new Map(deps.map((d) => [d.id, depFromDb(d)])),
    baselines: new Map(baselines.map((b) => [b.id, baselineFromDb(b)])),
    links: new Map(links.map((l) => [l.project_id, linkFromDb(l)])),
    people: new Set(people.map((p) => p.id)),
    budgetGroups: new Set(groups.map((g) => g.id)),
    foreignIds: new Set(foreign.map((f) => f.id)),
  };
}

const isLive = (r: TlRow | undefined): r is TlRow => r !== undefined && r.deletedAt === null;

function childrenMap(state: BoardState, live: boolean): Map<string | null, TlRow[]> {
  const out = new Map<string | null, TlRow[]>();
  for (const r of state.rows.values()) {
    if (live && r.deletedAt !== null) continue;
    const list = out.get(r.parentId) ?? [];
    list.push(r);
    out.set(r.parentId, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.position - b.position || a.num - b.num);
  return out;
}

/** Descendants of `id`, depth first, parents before children. */
function descendantsOf(
  state: BoardState,
  id: string,
  live: boolean,
  filter?: (r: TlRow) => boolean,
): TlRow[] {
  const children = childrenMap(state, live);
  const out: TlRow[] = [];
  const walk = (parent: string) => {
    for (const c of children.get(parent) ?? []) {
      if (filter !== undefined && !filter(c)) continue;
      out.push(c);
      walk(c.id);
    }
  };
  walk(id);
  return out;
}

/** Is `a` a (live) ancestor of `b`? */
function isAncestor(state: BoardState, a: string, b: string): boolean {
  let cur = state.rows.get(b)?.parentId ?? null;
  const seen = new Set<string>();
  while (cur !== null && !seen.has(cur)) {
    if (cur === a) return true;
    seen.add(cur);
    cur = state.rows.get(cur)?.parentId ?? null;
  }
  return false;
}

function liveNums(state: BoardState): Set<number> {
  const used = new Set<number>();
  for (const r of state.rows.values()) if (r.deletedAt === null) used.add(r.num);
  return used;
}

/**
 * Would a link pred -> succ close a loop? Walks forward from `succ`: from a row
 * you reach its successors, its ancestors' successors (a group finishes only
 * when its children do) and its children (a row cannot start before its group).
 * Reaching `pred` means pred would wait on itself.
 */
export function wouldCycle(
  rows: ReadonlyMap<string, Pick<TlRow, 'id' | 'parentId' | 'deletedAt'>>,
  deps: Iterable<Pick<TlDependency, 'predId' | 'succId'>>,
  predId: string,
  succId: string,
): boolean {
  const succs = new Map<string, string[]>();
  for (const d of deps) {
    const list = succs.get(d.predId) ?? [];
    list.push(d.succId);
    succs.set(d.predId, list);
  }
  const children = new Map<string, string[]>();
  for (const r of rows.values()) {
    if (r.deletedAt !== null || r.parentId === null) continue;
    const list = children.get(r.parentId) ?? [];
    list.push(r.id);
    children.set(r.parentId, list);
  }
  const seen = new Set<string>([succId]);
  const queue = [succId];
  while (queue.length > 0) {
    const n = queue.shift()!;
    const next: string[] = [...(succs.get(n) ?? []), ...(children.get(n) ?? [])];
    let up = rows.get(n)?.parentId ?? null;
    const guard = new Set<string>();
    while (up !== null && !guard.has(up)) {
      guard.add(up);
      next.push(...(succs.get(up) ?? []));
      up = rows.get(up)?.parentId ?? null;
    }
    for (const m of next) {
      if (m === predId) return true;
      if (!seen.has(m)) {
        seen.add(m);
        queue.push(m);
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Row writes
// ---------------------------------------------------------------------------

const ROW_COLUMN: Record<string, string> = {
  name: 'name',
  color: 'color',
  ownerId: 'owner_id',
  coOwnerId: 'co_owner_id',
  status: 'status',
  statusOverride: 'status_override',
  start: 'start_date',
  end: 'end_date',
  pct: 'pct',
  effortTenths: 'effort_tenths',
  milestone: 'milestone',
  tags: 'tags',
  adoId: 'ado_id',
};

/** Each key contact role's column on tl_board (0017). */
const CONTACT_COLUMN = {
  functionalContactId: 'functional_contact_id',
  backendContactId: 'backend_contact_id',
  frontendContactId: 'frontend_contact_id',
} as const satisfies Record<TlKeyContactField, keyof DbTlBoard>;

const BOARD_COLUMN: Record<string, string> = {
  name: 'name',
  ...CONTACT_COLUMN,
  plannedMdTenths: 'planned_md_tenths',
  budgetGroupId: 'budget_group_id',
  dependencyMode: 'dependency_mode',
  workingDays: 'working_days',
  adoFeatureId: 'ado_feature_id',
  adoAreaPath: 'ado_area_path',
  position: 'position',
};

const rowDbValue = (field: string, value: unknown): unknown =>
  field === 'tags' ? tagsToDb(value as string[]) : value;

async function insertRow(
  tx: PgConnection,
  r: TlRow,
  now: string,
  createdAt: string = now,
): Promise<void> {
  await tx.query(
    `INSERT INTO tl_row (id, board_id, parent_id, level, position, num, name, color, owner_id,
       co_owner_id, status, status_override, start_date, end_date, pct, effort_tenths, milestone,
       tags, ado_id, ado_snapshot, legacy_id, updated_rev, deleted_at, deleted_by, created_at,
       updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
       $19, $20, $21, $22, NULL, NULL, $23, $24)`,
    [
      r.id,
      r.boardId,
      r.parentId,
      r.level,
      r.position,
      r.num,
      r.name,
      r.color,
      r.ownerId,
      r.coOwnerId,
      r.status,
      r.statusOverride,
      r.start,
      r.end,
      r.pct,
      r.effortTenths,
      r.milestone,
      tagsToDb(r.tags),
      r.adoId,
      r.adoSnapshot,
      r.legacyId,
      r.updatedRev,
      createdAt,
      now,
    ],
  );
}

/** The rules a row must satisfy after an edit, beyond its own field shapes. */
function checkRow(
  state: BoardState,
  row: TlRow,
  changed: (field: string) => boolean,
): string | null {
  if (row.start !== null && row.end !== null && row.start > row.end) return SAY.datesReversed;
  for (const field of ['ownerId', 'coOwnerId'] as const) {
    const person = row[field];
    if (changed(field) && person !== null && !state.people.has(person)) return SAY.unknownPerson;
  }
  if (changed('adoId') && row.adoId !== null) {
    for (const other of state.rows.values()) {
      if (other.id !== row.id && other.deletedAt === null && other.adoId === row.adoId) {
        return SAY.adoTaken(other.num);
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Board ops
// ---------------------------------------------------------------------------

interface BoardCtx {
  tx: PgConnection;
  state: BoardState;
  baseRev: number;
  newRev: number;
  now: string;
  actor: string | null;
  canLinkQuotations: boolean;
}

const rowChange = (
  ctx: BoardCtx,
  row: TlRow,
  op: TlChange['op'],
  fields: Fields = {},
  after: unknown = row,
): Change => ({
  scope: 'board',
  scopeId: ctx.state.board.id,
  entity: 'row',
  entityId: row.id,
  op,
  fields,
  after,
});

const boardChange = (
  ctx: BoardCtx,
  op: TlChange['op'],
  fields: Fields,
  after: unknown,
): Change => ({
  scope: 'board',
  scopeId: ctx.state.board.id,
  entity: 'board',
  entityId: ctx.state.board.id,
  op,
  fields,
  after,
});

function placementCheck(state: BoardState, to: TlPlacement): string | null {
  if ((to.level === 1) !== (to.parentId === null)) return SAY.levelParent;
  if (to.parentId === null) return null;
  const parent = state.rows.get(to.parentId);
  if (!isLive(parent)) return SAY.parentGone;
  if (parent.level !== to.level - 1) return SAY.depth;
  return null;
}

async function rowCreate(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'row.create' }>,
): Promise<OpOutcome> {
  const { state } = ctx;
  const spec = op.row;
  if (state.rows.has(spec.id) || state.foreignIds.has(spec.id)) return rejected(SAY.rowIdTaken);
  const placement = placementCheck(state, spec);
  if (placement !== null) return rejected(placement);
  const used = liveNums(state);
  const num = spec.num !== undefined && !used.has(spec.num) ? spec.num : lowestFree(used);
  const row: TlRow = {
    id: spec.id,
    boardId: state.board.id,
    parentId: spec.parentId,
    level: spec.level,
    position: spec.position,
    num,
    name: spec.name ?? '',
    color: spec.color ?? null,
    ownerId: spec.ownerId ?? null,
    coOwnerId: spec.coOwnerId ?? null,
    status: spec.status ?? 'not-started',
    statusOverride: spec.statusOverride ?? null,
    start: spec.start ?? null,
    end: spec.end ?? null,
    pct: spec.pct ?? 0,
    effortTenths: spec.effortTenths ?? null,
    milestone: spec.milestone ?? false,
    tags: spec.tags ?? [],
    adoId: spec.adoId ?? null,
    adoSnapshot: null,
    legacyId: null,
    updatedRev: ctx.newRev,
    deletedAt: null,
  };
  const bad = checkRow(state, row, () => true);
  if (bad !== null) return rejected(bad);
  await insertRow(ctx.tx, row, ctx.now);
  state.rows.set(row.id, row);
  return applied(
    [rowChange(ctx, row, 'create')],
    [],
    num === spec.num ? [] : [{ rowId: row.id, num }],
  );
}

async function rowUpdate(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'row.update' }>,
): Promise<OpOutcome> {
  const { state } = ctx;
  const row = state.rows.get(op.id);
  if (row === undefined) return rejected(SAY.rowGone);
  if (row.deletedAt !== null) {
    return { kind: 'conflict', conflicts: [{ field: null, server: row, reason: 'deleted' }] };
  }
  const m = mergePatch(row as unknown as Record<string, unknown>, op.fields as Fields);
  const none = allConflicted(m);
  if (none !== null) return none;
  if (!m.any) return applied([], m.conflicts);
  const next: TlRow = { ...row, updatedRev: ctx.newRev };
  for (const [key, pair] of Object.entries(m.apply)) {
    (next as unknown as Record<string, unknown>)[key] = pair.to;
  }
  const bad = checkRow(state, next, (f) => f in m.apply);
  if (bad !== null) return rejected(bad);
  await updateById(ctx.tx, 'tl_row', row.id, [
    ...Object.entries(m.apply).map(
      ([key, pair]) => [ROW_COLUMN[key]!, rowDbValue(key, pair.to)] as const,
    ),
    ['updated_rev', ctx.newRev],
    ['updated_at', ctx.now],
  ]);
  state.rows.set(row.id, next);
  return applied([rowChange(ctx, next, 'update', m.apply)], m.conflicts);
}

/** Remove the links a restructure made invalid (now between a row and its own ancestor). */
async function dropFamilyLinks(ctx: BoardCtx): Promise<Change[]> {
  const { state } = ctx;
  const changes: Change[] = [];
  for (const dep of [...state.deps.values()]) {
    if (isAncestor(state, dep.predId, dep.succId) || isAncestor(state, dep.succId, dep.predId)) {
      await ctx.tx.query('DELETE FROM tl_dependency WHERE id = $1', [dep.id]);
      state.deps.delete(dep.id);
      changes.push(depChange(ctx, dep.id, 'delete', {}, null));
    }
  }
  return changes;
}

async function rowMove(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'row.move' }>,
): Promise<OpOutcome> {
  const { state } = ctx;
  const row = state.rows.get(op.id);
  if (row === undefined) return rejected(SAY.rowGone);
  if (row.deletedAt !== null) {
    return { kind: 'conflict', conflicts: [{ field: null, server: row, reason: 'deleted' }] };
  }
  const here: TlPlacement = { parentId: row.parentId, level: row.level, position: row.position };
  const { to, from } = op;
  if (here.parentId === to.parentId && here.level === to.level && here.position === to.position) {
    return applied();
  }
  const sameParent = (p: TlPlacement) => p.parentId === here.parentId && p.level === here.level;
  if (!sameParent(from) && !sameParent(to)) {
    return {
      kind: 'conflict',
      conflicts: [{ field: null, server: row, reason: 'changed' }],
    };
  }
  const placement = placementCheck(state, to);
  if (placement !== null) return rejected(placement);
  const subtree = descendantsOf(state, row.id, true);
  if (
    to.parentId !== null &&
    (to.parentId === row.id || subtree.some((d) => d.id === to.parentId))
  ) {
    return rejected(SAY.intoItself);
  }
  const delta = to.level - row.level;
  if (subtree.some((d) => d.level + delta > 3 || d.level + delta < 1)) return rejected(SAY.depth);

  const moved: TlRow = { ...row, ...to, updatedRev: ctx.newRev };
  await updateById(ctx.tx, 'tl_row', row.id, [
    ['parent_id', to.parentId],
    ['level', to.level],
    ['position', to.position],
    ['updated_rev', ctx.newRev],
    ['updated_at', ctx.now],
  ]);
  state.rows.set(row.id, moved);
  const fields: Fields = {};
  for (const key of ['parentId', 'level', 'position'] as const) {
    if (here[key] !== to[key]) fields[key] = { from: here[key], to: to[key] };
  }
  const changes: Change[] = [rowChange(ctx, moved, 'move', fields)];
  if (delta !== 0 && subtree.length > 0) {
    await ctx.tx.query(
      `UPDATE tl_row SET level = level + $2, updated_rev = $3, updated_at = $4
        WHERE id = ANY($1::text[])`,
      [subtree.map((d) => d.id), delta, ctx.newRev, ctx.now],
    );
    for (const d of subtree) {
      const next: TlRow = {
        ...d,
        level: (d.level + delta) as TlRow['level'],
        updatedRev: ctx.newRev,
      };
      state.rows.set(d.id, next);
      changes.push(rowChange(ctx, next, 'update', { level: { from: d.level, to: next.level } }));
    }
  }
  changes.push(...(await dropFamilyLinks(ctx)));
  return applied(changes);
}

const depChange = (
  ctx: BoardCtx,
  id: string,
  op: TlChange['op'],
  fields: Fields,
  after: unknown,
): Change => ({
  scope: 'board',
  scopeId: ctx.state.board.id,
  entity: 'dependency',
  entityId: id,
  op,
  fields,
  after,
});

async function rowDelete(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'row.delete' }>,
): Promise<OpOutcome> {
  const { state } = ctx;
  const row = state.rows.get(op.id);
  if (!isLive(row)) return applied();
  const subtree = [row, ...descendantsOf(state, row.id, true)];
  const changedSince = subtree.some((r) => (state.origRev.get(r.id) ?? 0) > ctx.baseRev);
  if (changedSince) {
    return { kind: 'conflict', conflicts: [{ field: null, server: row, reason: 'changed' }] };
  }
  const ids = new Set(subtree.map((r) => r.id));
  await ctx.tx.query(
    `UPDATE tl_row SET deleted_at = $2, deleted_by = $3, updated_rev = $4, updated_at = $2
      WHERE id = ANY($1::text[])`,
    [[...ids], ctx.now, ctx.actor, ctx.newRev],
  );
  const changes: Change[] = [];
  for (const r of subtree) {
    state.rows.set(r.id, { ...r, deletedAt: ctx.now, updatedRev: ctx.newRev });
    changes.push(rowChange(ctx, r, 'delete', {}, null));
  }
  const doomed = [...state.deps.values()].filter((d) => ids.has(d.predId) || ids.has(d.succId));
  if (doomed.length > 0) {
    await ctx.tx.query('DELETE FROM tl_dependency WHERE id = ANY($1::text[])', [
      doomed.map((d) => d.id),
    ]);
    for (const d of doomed) {
      state.deps.delete(d.id);
      changes.push(depChange(ctx, d.id, 'delete', {}, null));
    }
  }
  return applied(changes);
}

async function rowRestore(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'row.restore' }>,
): Promise<OpOutcome> {
  const { state } = ctx;
  const row = state.rows.get(op.id);
  if (row === undefined) return rejected(SAY.rowPurged);
  if (row.deletedAt === null) return applied();
  if (row.parentId !== null) {
    const parent = state.rows.get(row.parentId);
    if (!isLive(parent) || parent.level !== row.level - 1) return rejected(SAY.restoreParentFirst);
  } else if (row.level !== 1) {
    return rejected(SAY.restoreParentFirst);
  }
  const stamp = row.deletedAt;
  const set = [row, ...descendantsOf(state, row.id, false, (r) => r.deletedAt === stamp)];
  // Two passes: every row whose number is still free keeps it first, so a
  // taken number renumbers only its own row and never pushes a sibling off.
  const used = liveNums(state);
  const keeps = new Set<string>();
  for (const r of set) {
    if (!used.has(r.num)) {
      used.add(r.num);
      keeps.add(r.id);
    }
  }
  const changes: Change[] = [];
  const assigned: { rowId: string; num: number }[] = [];
  for (const r of set) {
    let num = r.num;
    if (!keeps.has(r.id)) {
      num = lowestFree(used);
      used.add(num);
      assigned.push({ rowId: r.id, num });
    }
    await updateById(ctx.tx, 'tl_row', r.id, [
      ['deleted_at', null],
      ['deleted_by', null],
      ['num', num],
      ['updated_rev', ctx.newRev],
      ['updated_at', ctx.now],
    ]);
    const next: TlRow = { ...r, num, deletedAt: null, updatedRev: ctx.newRev };
    state.rows.set(r.id, next);
    changes.push(
      rowChange(ctx, next, 'restore', num === r.num ? {} : { num: { from: r.num, to: num } }),
    );
  }
  return applied(changes, [], assigned);
}

async function depCreate(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'dep.create' }>,
): Promise<OpOutcome> {
  const { state } = ctx;
  const spec = op.dep;
  if (state.deps.has(spec.id) || state.foreignIds.has(spec.id)) return rejected(SAY.depIdTaken);
  if (spec.predId === spec.succId) return rejected(SAY.depSelf);
  if (!isLive(state.rows.get(spec.predId)) || !isLive(state.rows.get(spec.succId))) {
    return rejected(SAY.depRowGone);
  }
  if (isAncestor(state, spec.predId, spec.succId) || isAncestor(state, spec.succId, spec.predId)) {
    return rejected(SAY.depFamily);
  }
  const deps = [...state.deps.values()];
  if (deps.some((d) => d.predId === spec.predId && d.succId === spec.succId)) {
    return rejected(SAY.depDuplicate);
  }
  if (wouldCycle(state.rows, deps, spec.predId, spec.succId)) return rejected(SAY.depCycle);
  const dep: TlDependency = {
    id: spec.id,
    boardId: state.board.id,
    predId: spec.predId,
    succId: spec.succId,
    type: spec.type,
    lagDays: spec.lagDays,
    strictness: spec.strictness,
    updatedRev: ctx.newRev,
  };
  await ctx.tx.query(
    `INSERT INTO tl_dependency (id, board_id, pred_id, succ_id, type, lag_days, strictness,
       updated_rev, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
    [
      dep.id,
      dep.boardId,
      dep.predId,
      dep.succId,
      dep.type,
      dep.lagDays,
      dep.strictness,
      ctx.newRev,
      ctx.now,
    ],
  );
  state.deps.set(dep.id, dep);
  return applied([depChange(ctx, dep.id, 'create', {}, dep)]);
}

async function depUpdate(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'dep.update' }>,
): Promise<OpOutcome> {
  const dep = ctx.state.deps.get(op.id);
  if (dep === undefined) {
    return { kind: 'conflict', conflicts: [{ field: null, server: null, reason: 'deleted' }] };
  }
  const m = mergePatch(dep as unknown as Record<string, unknown>, op.fields as Fields);
  const none = allConflicted(m);
  if (none !== null) return none;
  if (!m.any) return applied([], m.conflicts);
  const next: TlDependency = { ...dep, updatedRev: ctx.newRev };
  if (m.apply.type !== undefined) next.type = m.apply.type.to as TlDependency['type'];
  if (m.apply.lagDays !== undefined) next.lagDays = m.apply.lagDays.to as number;
  if (m.apply.strictness !== undefined) {
    next.strictness = m.apply.strictness.to as TlDependency['strictness'];
  }
  await updateById(ctx.tx, 'tl_dependency', dep.id, [
    ['type', next.type],
    ['lag_days', next.lagDays],
    ['strictness', next.strictness],
    ['updated_rev', ctx.newRev],
    ['updated_at', ctx.now],
  ]);
  ctx.state.deps.set(dep.id, next);
  return applied([depChange(ctx, dep.id, 'update', m.apply, next)], m.conflicts);
}

async function depDelete(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'dep.delete' }>,
): Promise<OpOutcome> {
  if (!ctx.state.deps.has(op.id)) return applied();
  await ctx.tx.query('DELETE FROM tl_dependency WHERE id = $1', [op.id]);
  ctx.state.deps.delete(op.id);
  return applied([depChange(ctx, op.id, 'delete', {}, null)]);
}

async function baselineCreate(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'baseline.create' }>,
): Promise<OpOutcome> {
  const { state } = ctx;
  if (state.baselines.has(op.id) || state.foreignIds.has(op.id)) {
    return rejected(SAY.baselineIdTaken);
  }
  const meta: TlBaselineMeta = {
    id: op.id,
    boardId: state.board.id,
    name: op.name,
    createdAt: ctx.now,
  };
  await ctx.tx.query(
    'INSERT INTO tl_baseline (id, board_id, name, created_at, created_by) VALUES ($1, $2, $3, $4, $5)',
    [meta.id, meta.boardId, meta.name, ctx.now, ctx.actor],
  );
  await ctx.tx.query(
    `INSERT INTO tl_baseline_row (baseline_id, row_id, start_date, end_date, effort_tenths, status, pct)
     SELECT $1, id, start_date, end_date, effort_tenths, status, pct
       FROM tl_row WHERE board_id = $2 AND deleted_at IS NULL`,
    [meta.id, meta.boardId],
  );
  state.baselines.set(meta.id, meta);
  return applied([
    {
      scope: 'board',
      scopeId: state.board.id,
      entity: 'baseline',
      entityId: meta.id,
      op: 'create',
      fields: {},
      after: meta,
    },
  ]);
}

async function baselineDelete(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'baseline.delete' }>,
): Promise<OpOutcome> {
  if (!ctx.state.baselines.has(op.id)) return applied();
  await ctx.tx.query('DELETE FROM tl_baseline WHERE id = $1', [op.id]);
  ctx.state.baselines.delete(op.id);
  return applied([
    {
      scope: 'board',
      scopeId: ctx.state.board.id,
      entity: 'baseline',
      entityId: op.id,
      op: 'delete',
      fields: {},
      after: null,
    },
  ]);
}

async function linkOp(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'link.add' | 'link.remove' }>,
): Promise<OpOutcome> {
  if (!ctx.canLinkQuotations) return rejected(SAY.linkNeedsCockpit);
  const { state } = ctx;
  const existing = state.links.get(op.projectId);
  const change = (o: TlChange['op'], after: unknown): Change => ({
    scope: 'board',
    scopeId: state.board.id,
    entity: 'link',
    entityId: op.projectId,
    op: o,
    fields: {},
    after,
  });
  if (op.kind === 'link.remove') {
    if (existing === undefined) return applied();
    await ctx.tx.query('DELETE FROM tl_board_quotation WHERE board_id = $1 AND project_id = $2', [
      state.board.id,
      op.projectId,
    ]);
    state.links.delete(op.projectId);
    return applied([change('delete', null)]);
  }
  if (existing !== undefined) return applied();
  const position = Math.max(-1, ...[...state.links.values()].map((l) => l.position)) + 1;
  const link: TlQuotationLink = { projectId: op.projectId, position, linkedAt: ctx.now };
  await ctx.tx.query(
    `INSERT INTO tl_board_quotation (board_id, project_id, position, linked_at, linked_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [state.board.id, op.projectId, position, ctx.now, ctx.actor],
  );
  state.links.set(op.projectId, link);
  return applied([change('create', link)]);
}

async function boardUpdate(
  ctx: BoardCtx,
  op: Extract<TlBoardOp, { kind: 'board.update' }>,
): Promise<OpOutcome> {
  const { state } = ctx;
  const m = mergePatch(state.board as unknown as Record<string, unknown>, op.fields as Fields);
  const none = allConflicted(m);
  if (none !== null) return none;
  if (!m.any) return applied([], m.conflicts);
  const next: TlBoard = { ...state.board, updatedAt: ctx.now };
  for (const [key, pair] of Object.entries(m.apply)) {
    (next as unknown as Record<string, unknown>)[key] = pair.to;
  }
  for (const { field } of TL_KEY_CONTACT_ROLES) {
    const personId = next[field];
    if (m.apply[field] !== undefined && personId !== null && !state.people.has(personId)) {
      return rejected(SAY.unknownContact);
    }
  }
  if (
    m.apply.budgetGroupId !== undefined &&
    next.budgetGroupId !== null &&
    !state.budgetGroups.has(next.budgetGroupId)
  ) {
    return rejected(SAY.unknownBudgetGroup);
  }
  await updateById(ctx.tx, 'tl_board', state.board.id, [
    ...Object.entries(m.apply).map(([key, pair]) => [BOARD_COLUMN[key]!, pair.to] as const),
    ['updated_at', ctx.now],
  ]);
  state.board = next;
  return applied([boardChange(ctx, 'update', m.apply, next)], m.conflicts);
}

async function boardLifecycle(
  ctx: BoardCtx,
  kind: 'board.archive' | 'board.restore' | 'board.delete',
): Promise<OpOutcome> {
  const { state } = ctx;
  const b = state.board;
  if (kind === 'board.archive') {
    if (b.archivedAt !== null) return applied();
    await updateById(ctx.tx, 'tl_board', b.id, [
      ['archived_at', ctx.now],
      ['updated_at', ctx.now],
    ]);
    state.board = { ...b, archivedAt: ctx.now, updatedAt: ctx.now };
    return applied([
      boardChange(ctx, 'update', { archivedAt: { from: null, to: ctx.now } }, state.board),
    ]);
  }
  if (kind === 'board.restore') {
    if (b.archivedAt === null && b.deletedAt === null) return applied();
    await updateById(ctx.tx, 'tl_board', b.id, [
      ['archived_at', null],
      ['deleted_at', null],
      ['deleted_by', null],
      ['updated_at', ctx.now],
    ]);
    const fields: Fields = {};
    if (b.archivedAt !== null) fields.archivedAt = { from: b.archivedAt, to: null };
    if (b.deletedAt !== null) fields.deletedAt = { from: b.deletedAt, to: null };
    state.board = { ...b, archivedAt: null, deletedAt: null, updatedAt: ctx.now };
    return applied([boardChange(ctx, 'restore', fields, state.board)]);
  }
  if (b.deletedAt !== null) return applied();
  await updateById(ctx.tx, 'tl_board', b.id, [
    ['deleted_at', ctx.now],
    ['deleted_by', ctx.actor],
    ['updated_at', ctx.now],
  ]);
  state.board = { ...b, deletedAt: ctx.now, updatedAt: ctx.now };
  return applied([boardChange(ctx, 'delete', { deletedAt: { from: null, to: ctx.now } }, null)]);
}

async function applyBoardOp(ctx: BoardCtx, op: TlBoardOp): Promise<OpOutcome> {
  const b = ctx.state.board;
  if (b.deletedAt !== null && op.kind !== 'board.restore') return rejected(SAY.boardDeleted);
  if (b.archivedAt !== null && !op.kind.startsWith('board.')) return rejected(SAY.boardArchived);
  switch (op.kind) {
    case 'board.update':
      return boardUpdate(ctx, op);
    case 'board.archive':
    case 'board.restore':
    case 'board.delete':
      return boardLifecycle(ctx, op.kind);
    case 'row.create':
      return rowCreate(ctx, op);
    case 'row.update':
      return rowUpdate(ctx, op);
    case 'row.move':
      return rowMove(ctx, op);
    case 'row.delete':
      return rowDelete(ctx, op);
    case 'row.restore':
      return rowRestore(ctx, op);
    case 'dep.create':
      return depCreate(ctx, op);
    case 'dep.update':
      return depUpdate(ctx, op);
    case 'dep.delete':
      return depDelete(ctx, op);
    case 'baseline.create':
      return baselineCreate(ctx, op);
    case 'baseline.delete':
      return baselineDelete(ctx, op);
    case 'link.add':
    case 'link.remove':
      return linkOp(ctx, op);
  }
}

function emptyResult(rev: number): TlOpResult {
  return { rev, applied: [], conflicts: [], rejected: [], assigned: [], replayed: false };
}

/** Fold one op's outcome into the result; returns the changes to keep. */
function fold(result: TlOpResult, opIndex: number, out: OpOutcome): Change[] {
  if (out.kind === 'rejected') {
    result.rejected.push({ opIndex, reason: out.reason });
    return [];
  }
  for (const c of out.conflicts) result.conflicts.push({ opIndex, ...c });
  if (out.kind === 'conflict') return [];
  result.applied.push(opIndex);
  for (const a of out.assigned) result.assigned.push({ opIndex, ...a });
  return out.changes;
}

async function withSavepoint<T>(tx: PgConnection, careful: boolean, fn: () => Promise<T>) {
  if (!careful) return { ok: true as const, value: await fn() };
  await tx.query('SAVEPOINT tl_op');
  try {
    const value = await fn();
    await tx.query('RELEASE SAVEPOINT tl_op');
    return { ok: true as const, value };
  } catch (e) {
    if (!isSqlClientError(e)) throw e;
    await tx.query('ROLLBACK TO SAVEPOINT tl_op');
    await tx.query('RELEASE SAVEPOINT tl_op');
    return { ok: false as const };
  }
}

export interface ApplyBoardInput {
  boardId: string;
  batch: TlOpBatch<TlBoardOp>;
  /** app_user sub of the person sending the batch. */
  actor: string | null;
  /** Timelines write AND cockpit role at least viewer. */
  canLinkQuotations: boolean;
  /** ISO instant; injected so tests can pin it. */
  now: string;
}

export type ApplyOutcome =
  | { status: 'ok'; result: TlOpResult }
  | { status: 'not-found' }
  /** The opId was used before for a different board or the workspace. */
  | { status: 'op-id-reused' };

/** What only a time machine restore (db/timelinesRestore.ts) asks of a batch. */
export interface BatchExtras {
  /** Take a version with this reason before applying, whatever the session rule says. */
  forceVersion?: 'restore';
  /** Stamped on every tl_change the batch writes, so Activity can say "restored to". */
  restoredTo?: string;
  /** The id of that version, stamped beside `restoredTo` so the time machine can draw the branch. */
  restoredToId?: string;
  /** The caller writes the tl_op answer itself (the restore stores a TlRestoreResult). */
  recordsOwnAnswer?: boolean;
}

/**
 * One board batch inside the caller's transaction. Exported for the restore,
 * which runs it under its own lock; everything else goes through applyBoardOps.
 * `versionId` is the version this batch took, or null.
 */
export async function runBoardBatch(
  tx: PgConnection,
  input: ApplyBoardInput,
  careful: boolean,
  extras: BatchExtras = {},
): Promise<{ outcome: ApplyOutcome; versionId: string | null }> {
  const { batch } = input;
  const locked = await tx.query<DbTlBoard>('SELECT * FROM tl_board WHERE id = $1 FOR UPDATE', [
    input.boardId,
  ]);
  const boardRow = locked[0];
  if (boardRow === undefined) return { outcome: { status: 'not-found' }, versionId: null };
  const prior = await tx.query<DbTlOp>('SELECT * FROM tl_op WHERE op_id = $1', [batch.opId]);
  if (prior[0] !== undefined) {
    const outcome: ApplyOutcome =
      prior[0].scope === 'board' && prior[0].scope_id === input.boardId
        ? { status: 'ok', result: storedResult(prior[0]) }
        : { status: 'op-id-reused' };
    return { outcome, versionId: null };
  }
  const state = await loadBoardState(tx, boardRow, batch.ops);
  // The version is serialised BEFORE any op mutates the in-memory state, and
  // kept only if the batch bumps rev (below): a batch that changed nothing
  // leaves no version. A CAREFUL rerun starts from a rolled-back transaction,
  // so it decides and captures afresh, exactly once.
  const reason: 'session' | 'restore' | null =
    extras.forceVersion ??
    ((await isNewSession(tx, input.boardId, input.actor, input.now)) ? 'session' : null);
  const pre =
    reason === null
      ? null
      : capturePayload({
          board: state.board,
          rows: state.rows.values(),
          deps: state.deps.values(),
          links: state.links.values(),
        });
  const run = await applyBatch(tx, input, careful, boardRow, state, extras);
  let versionId: string | null = null;
  if (pre !== null && reason !== null && run.bumped) {
    versionId = await insertVersion(tx, {
      boardId: input.boardId,
      rev: boardRow.rev,
      takenAt: input.now,
      actor: input.actor,
      reason,
      payload: pre,
    });
  }
  return { outcome: { status: 'ok', result: run.result }, versionId };
}

async function applyBatch(
  tx: PgConnection,
  input: ApplyBoardInput,
  careful: boolean,
  boardRow: DbTlBoard,
  state: BoardState,
  extras: BatchExtras,
): Promise<{ result: TlOpResult; bumped: boolean }> {
  const { batch } = input;
  const ctx: BoardCtx = {
    tx,
    state,
    baseRev: batch.baseRev,
    newRev: boardRow.rev + 1,
    now: input.now,
    actor: input.actor,
    canLinkQuotations: input.canLinkQuotations,
  };
  const result = emptyResult(boardRow.rev);
  const changes: Change[] = [];
  for (const [i, op] of batch.ops.entries()) {
    const out = await withSavepoint(tx, careful, () => applyBoardOp(ctx, op));
    if (out.ok) {
      changes.push(...fold(result, i, out.value));
    } else {
      result.rejected.push({ opIndex: i, reason: SAY.constraint });
      const fresh = await tx.query<DbTlBoard>('SELECT * FROM tl_board WHERE id = $1', [
        input.boardId,
      ]);
      ctx.state = await loadBoardState(tx, fresh[0] ?? boardRow, batch.ops, ctx.state.origRev);
    }
  }
  if (changes.length > 0) {
    await tx.query('UPDATE tl_board SET rev = $2, updated_at = $3 WHERE id = $1', [
      input.boardId,
      ctx.newRev,
      input.now,
    ]);
    for (const c of changes) {
      if (c.entity === 'board' && c.after !== null && typeof c.after === 'object') {
        c.after = { ...(c.after as TlBoard), rev: ctx.newRev };
      }
    }
    await insertChanges(
      tx,
      toChangeRows(
        changes,
        ctx.newRev,
        batch.opId,
        extras.restoredTo !== undefined && extras.restoredToId !== undefined
          ? { at: extras.restoredTo, id: extras.restoredToId }
          : undefined,
      ),
      input.now,
      input.actor,
    );
    result.rev = ctx.newRev;
  }
  if (extras.recordsOwnAnswer !== true) {
    await insertOp(tx, batch.opId, 'board', input.boardId, input.now, result);
  }
  return { result, bumped: changes.length > 0 };
}

/**
 * Apply one batch of board ops atomically (plan §6.3). Never throws for a
 * request-shaped problem: those come back as conflicts and rejections.
 */
export async function applyBoardOps(db: PgDatabase, input: ApplyBoardInput): Promise<ApplyOutcome> {
  try {
    return (await db.transact((tx) => runBoardBatch(tx, input, false))).outcome;
  } catch (e) {
    if (!isSqlClientError(e)) throw e;
    return (await db.transact((tx) => runBoardBatch(tx, input, true))).outcome;
  }
}

// ---------------------------------------------------------------------------
// Workspace ops
// ---------------------------------------------------------------------------

interface WsState {
  settings: TlWorkspaceSettings;
  people: Map<string, TlPerson>;
  areas: Map<string, TlArea>;
  groups: Map<string, TlBudgetGroup>;
}

interface BoardBump {
  newRev: number;
  changes: Change[];
}

interface WsCtx {
  tx: PgConnection;
  state: WsState;
  now: string;
  actor: string | null;
  isAdmin: boolean;
  bumps: Map<string, BoardBump>;
}

async function loadWsState(tx: PgConnection, ws: DbTlWorkspace): Promise<WsState> {
  const people = await tx.query<DbTlPerson>('SELECT * FROM tl_person');
  const areas = await tx.query<DbTlArea>('SELECT * FROM tl_area');
  const groups = await tx.query<DbTlBudgetGroup>('SELECT * FROM tl_budget_group');
  return {
    settings: settingsFromDb(ws),
    people: new Map(people.map((p) => [p.id, personFromDb(p)])),
    areas: new Map(areas.map((a) => [a.id, areaFromDb(a)])),
    groups: new Map(groups.map((g) => [g.id, budgetGroupFromDb(g)])),
  };
}

const wsChange = (
  entity: TlEntity,
  entityId: string,
  op: TlChange['op'],
  fields: Fields,
  after: unknown,
): Change => ({ scope: 'workspace', scopeId: 'default', entity, entityId, op, fields, after });

/** Lock a board for a workspace op that rewrites its rows; once per batch. */
async function bumpBoard(ctx: WsCtx, boardId: string): Promise<BoardBump | null> {
  const known = ctx.bumps.get(boardId);
  if (known !== undefined) return known;
  const rows = await ctx.tx.query<{ rev: number }>(
    'SELECT rev FROM tl_board WHERE id = $1 FOR UPDATE',
    [boardId],
  );
  if (rows[0] === undefined) return null;
  const bump: BoardBump = { newRev: rows[0].rev + 1, changes: [] };
  ctx.bumps.set(boardId, bump);
  return bump;
}

const nameTaken = <T extends { id: string; name: string }>(
  map: Map<string, T>,
  name: string,
  except: string | null,
): boolean => {
  const key = name.toLowerCase();
  for (const v of map.values()) if (v.id !== except && v.name.toLowerCase() === key) return true;
  return false;
};

async function personCreate(
  ctx: WsCtx,
  op: Extract<TlWorkspaceOp, { kind: 'person.create' }>,
): Promise<OpOutcome> {
  const { state } = ctx;
  const p = op.person;
  if (state.people.has(p.id)) return rejected(SAY.personIdTaken);
  if (nameTaken(state.people, p.name, null)) return rejected(SAY.personNameTaken);
  if (p.areaId !== undefined && p.areaId !== null && !state.areas.has(p.areaId)) {
    return rejected(SAY.unknownArea);
  }
  const person: TlPerson = {
    id: p.id,
    name: p.name,
    fullName: p.fullName ?? null,
    areaId: p.areaId ?? null,
    role: p.role ?? null,
    kind: p.kind ?? 'member',
    color: p.color ?? null,
    active: p.active ?? true,
  };
  await ctx.tx.query(
    `INSERT INTO tl_person (id, name, full_name, area_id, role, kind, color, active, legacy_name,
       created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $9, $9)`,
    [
      person.id,
      person.name,
      person.fullName,
      person.areaId,
      person.role,
      person.kind,
      person.color,
      person.active,
      ctx.now,
    ],
  );
  state.people.set(person.id, person);
  return applied([wsChange('person', person.id, 'create', {}, person)]);
}

const PERSON_COLUMN: Record<string, string> = {
  name: 'name',
  fullName: 'full_name',
  areaId: 'area_id',
  role: 'role',
  kind: 'kind',
  color: 'color',
  active: 'active',
};

async function personUpdate(
  ctx: WsCtx,
  op: Extract<TlWorkspaceOp, { kind: 'person.update' }>,
): Promise<OpOutcome> {
  const { state } = ctx;
  const person = state.people.get(op.id);
  if (person === undefined) {
    return { kind: 'conflict', conflicts: [{ field: null, server: null, reason: 'deleted' }] };
  }
  const m = mergePatch(person as unknown as Record<string, unknown>, op.fields as Fields);
  const none = allConflicted(m);
  if (none !== null) return none;
  if (!m.any) return applied([], m.conflicts);
  const next = { ...person } as TlPerson;
  for (const [key, pair] of Object.entries(m.apply)) {
    (next as unknown as Record<string, unknown>)[key] = pair.to;
  }
  if (m.apply.name !== undefined && nameTaken(state.people, next.name, next.id)) {
    return rejected(SAY.personNameTaken);
  }
  if (m.apply.areaId !== undefined && next.areaId !== null && !state.areas.has(next.areaId)) {
    return rejected(SAY.unknownArea);
  }
  await updateById(ctx.tx, 'tl_person', person.id, [
    ...Object.entries(m.apply).map(([key, pair]) => [PERSON_COLUMN[key]!, pair.to] as const),
    ['updated_at', ctx.now],
  ]);
  state.people.set(person.id, next);
  return applied([wsChange('person', person.id, 'update', m.apply, next)], m.conflicts);
}

/**
 * Delete a person and hand every reference to `reassignTo` (or clear it):
 * owners, co-owners (cleared where they would equal the new owner) and board
 * key contacts (each role the person fills), on every board, soft-deleted rows
 * included so a later restore does not bring back a name that is gone. Each
 * touched board gets its own rev and feed entries, so a tab open on it sees
 * the change.
 */
async function personDelete(
  ctx: WsCtx,
  op: Extract<TlWorkspaceOp, { kind: 'person.delete' }>,
): Promise<OpOutcome> {
  const { state, tx } = ctx;
  if (!state.people.has(op.id)) return applied();
  const to = op.reassignTo;
  if (to !== null && (to === op.id || !state.people.has(to))) return rejected(SAY.reassignUnknown);

  const touched = await tx.query<{ board_id: string }>(
    `SELECT board_id FROM tl_row WHERE owner_id = $1 OR co_owner_id = $1
     UNION SELECT id AS board_id FROM tl_board
      WHERE functional_contact_id = $1 OR backend_contact_id = $1 OR frontend_contact_id = $1
     ORDER BY board_id`,
    [op.id],
  );
  const changes: Change[] = [];
  for (const { board_id: boardId } of touched) {
    const bump = await bumpBoard(ctx, boardId);
    if (bump === null) continue;
    const boards = await tx.query<DbTlBoard>('SELECT * FROM tl_board WHERE id = $1', [boardId]);
    const board = boards[0];
    if (board === undefined) continue;
    const live = board.deleted_at === null;
    const rows = await tx.query<DbTlRow>(
      'SELECT * FROM tl_row WHERE board_id = $1 AND (owner_id = $2 OR co_owner_id = $2) ORDER BY num',
      [boardId, op.id],
    );
    for (const r of rows) {
      const owner = r.owner_id === op.id ? to : r.owner_id;
      let co = r.co_owner_id === op.id ? to : r.co_owner_id;
      if (co !== null && co === owner) co = null;
      const record = live && r.deleted_at === null;
      await updateById(tx, 'tl_row', r.id, [
        ['owner_id', owner],
        ['co_owner_id', co],
        ['updated_at', ctx.now],
        ...(record ? ([['updated_rev', bump.newRev]] as const) : []),
      ]);
      if (!record) continue;
      const fields: Fields = {};
      if (owner !== r.owner_id) fields.ownerId = { from: r.owner_id, to: owner };
      if (co !== r.co_owner_id) fields.coOwnerId = { from: r.co_owner_id, to: co };
      const after = rowFromDb({
        ...r,
        owner_id: owner,
        co_owner_id: co,
        updated_rev: bump.newRev,
      });
      changes.push({
        scope: 'board',
        scopeId: boardId,
        entity: 'row',
        entityId: r.id,
        op: 'update',
        fields,
        after,
      });
    }
    // lead_id is left to its foreign key (ON DELETE SET NULL): it is no longer read (0017).
    const roles = TL_KEY_CONTACT_ROLES.filter(
      ({ field }) => board[CONTACT_COLUMN[field]] === op.id,
    );
    if (roles.length > 0) {
      const fields: Fields = {};
      const next: DbTlBoard = { ...board, rev: bump.newRev, updated_at: ctx.now };
      for (const { field } of roles) {
        fields[field] = { from: op.id, to };
        next[CONTACT_COLUMN[field]] = to;
      }
      await updateById(tx, 'tl_board', boardId, [
        ...roles.map(({ field }) => [CONTACT_COLUMN[field], to] as const),
        ['updated_at', ctx.now],
      ]);
      if (live) {
        changes.push({
          scope: 'board',
          scopeId: boardId,
          entity: 'board',
          entityId: boardId,
          op: 'update',
          fields,
          after: boardFromDb(next),
        });
      }
    }
  }
  await tx.query('DELETE FROM tl_person WHERE id = $1', [op.id]);
  state.people.delete(op.id);
  changes.push(
    wsChange(
      'person',
      op.id,
      'delete',
      to === null ? {} : { reassignTo: { from: null, to } },
      null,
    ),
  );
  return applied(changes);
}

async function areaOp(
  ctx: WsCtx,
  op: Extract<TlWorkspaceOp, { kind: 'area.create' | 'area.update' | 'area.delete' }>,
): Promise<OpOutcome> {
  const { state, tx } = ctx;
  if (op.kind === 'area.create') {
    const a = op.area;
    if (state.areas.has(a.id)) return rejected(SAY.areaIdTaken);
    if (nameTaken(state.areas, a.name, null)) return rejected(SAY.areaNameTaken);
    await tx.query(
      'INSERT INTO tl_area (id, name, position, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)',
      [a.id, a.name, a.position, ctx.now],
    );
    const area: TlArea = { id: a.id, name: a.name, position: a.position };
    state.areas.set(area.id, area);
    return applied([wsChange('area', area.id, 'create', {}, area)]);
  }
  const area = state.areas.get(op.id);
  if (op.kind === 'area.delete') {
    if (area === undefined) return applied();
    const changes: Change[] = [];
    for (const p of [...state.people.values()].filter((x) => x.areaId === op.id)) {
      await updateById(tx, 'tl_person', p.id, [
        ['area_id', null],
        ['updated_at', ctx.now],
      ]);
      const next: TlPerson = { ...p, areaId: null };
      state.people.set(p.id, next);
      changes.push(wsChange('person', p.id, 'update', { areaId: { from: op.id, to: null } }, next));
    }
    await tx.query('DELETE FROM tl_area WHERE id = $1', [op.id]);
    state.areas.delete(op.id);
    changes.push(wsChange('area', op.id, 'delete', {}, null));
    return applied(changes);
  }
  if (area === undefined) {
    return { kind: 'conflict', conflicts: [{ field: null, server: null, reason: 'deleted' }] };
  }
  const m = mergePatch(area as unknown as Record<string, unknown>, op.fields as Fields);
  const none = allConflicted(m);
  if (none !== null) return none;
  if (!m.any) return applied([], m.conflicts);
  const next: TlArea = {
    ...area,
    ...(m.apply.name ? { name: m.apply.name.to as string } : {}),
    ...(m.apply.position ? { position: m.apply.position.to as number } : {}),
  };
  if (m.apply.name !== undefined && nameTaken(state.areas, next.name, next.id)) {
    return rejected(SAY.areaNameTaken);
  }
  await updateById(tx, 'tl_area', area.id, [
    ['name', next.name],
    ['position', next.position],
    ['updated_at', ctx.now],
  ]);
  state.areas.set(area.id, next);
  return applied([wsChange('area', area.id, 'update', m.apply, next)], m.conflicts);
}

async function budgetGroupOp(
  ctx: WsCtx,
  op: Extract<
    TlWorkspaceOp,
    { kind: 'budgetGroup.create' | 'budgetGroup.update' | 'budgetGroup.delete' }
  >,
): Promise<OpOutcome> {
  const { state, tx } = ctx;
  if (op.kind === 'budgetGroup.create') {
    const g = op.group;
    if (state.groups.has(g.id)) return rejected(SAY.groupIdTaken);
    await tx.query(
      `INSERT INTO tl_budget_group (id, name, planned_md_tenths, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $4)`,
      [g.id, g.name, g.plannedMdTenths, ctx.now],
    );
    const group: TlBudgetGroup = { id: g.id, name: g.name, plannedMdTenths: g.plannedMdTenths };
    state.groups.set(group.id, group);
    return applied([wsChange('budgetGroup', group.id, 'create', {}, group)]);
  }
  const group = state.groups.get(op.id);
  if (op.kind === 'budgetGroup.delete') {
    if (group === undefined) return applied();
    const changes: Change[] = [];
    const boards = await tx.query<DbTlBoard>(
      'SELECT * FROM tl_board WHERE budget_group_id = $1 ORDER BY id',
      [op.id],
    );
    for (const board of boards) {
      const bump = await bumpBoard(ctx, board.id);
      if (bump === null) continue;
      await updateById(tx, 'tl_board', board.id, [
        ['budget_group_id', null],
        ['updated_at', ctx.now],
      ]);
      if (board.deleted_at !== null) continue;
      changes.push({
        scope: 'board',
        scopeId: board.id,
        entity: 'board',
        entityId: board.id,
        op: 'update',
        fields: { budgetGroupId: { from: op.id, to: null } },
        after: boardFromDb({
          ...board,
          budget_group_id: null,
          rev: bump.newRev,
          updated_at: ctx.now,
        }),
      });
    }
    await tx.query('DELETE FROM tl_budget_group WHERE id = $1', [op.id]);
    state.groups.delete(op.id);
    changes.push(wsChange('budgetGroup', op.id, 'delete', {}, null));
    return applied(changes);
  }
  if (group === undefined) {
    return { kind: 'conflict', conflicts: [{ field: null, server: null, reason: 'deleted' }] };
  }
  const m = mergePatch(group as unknown as Record<string, unknown>, op.fields as Fields);
  const none = allConflicted(m);
  if (none !== null) return none;
  if (!m.any) return applied([], m.conflicts);
  const next: TlBudgetGroup = {
    ...group,
    ...(m.apply.name ? { name: m.apply.name.to as string } : {}),
    ...(m.apply.plannedMdTenths
      ? { plannedMdTenths: m.apply.plannedMdTenths.to as number | null }
      : {}),
  };
  await updateById(tx, 'tl_budget_group', group.id, [
    ['name', next.name],
    ['planned_md_tenths', next.plannedMdTenths],
    ['updated_at', ctx.now],
  ]);
  state.groups.set(group.id, next);
  return applied([wsChange('budgetGroup', group.id, 'update', m.apply, next)], m.conflicts);
}

async function settingsUpdate(
  ctx: WsCtx,
  op: Extract<TlWorkspaceOp, { kind: 'settings.update' }>,
): Promise<OpOutcome> {
  if (!ctx.isAdmin) return rejected(SAY.settingsAdminOnly);
  const { state } = ctx;
  const m = mergePatch(state.settings as unknown as Record<string, unknown>, op.fields as Fields);
  const none = allConflicted(m);
  if (none !== null) return none;
  if (!m.any) return applied([], m.conflicts);
  const next: TlWorkspaceSettings = {
    timezone: (m.apply.timezone?.to as string | undefined) ?? state.settings.timezone,
    adoBaseUrl: m.apply.adoBaseUrl
      ? (m.apply.adoBaseUrl.to as string | null)
      : state.settings.adoBaseUrl,
    adoIterationPattern: m.apply.adoIterationPattern
      ? (m.apply.adoIterationPattern.to as string | null)
      : state.settings.adoIterationPattern,
  };
  await updateById(ctx.tx, 'tl_workspace', 'default', [
    ['timezone', next.timezone],
    ['ado_base_url', next.adoBaseUrl],
    ['ado_iteration_pattern', next.adoIterationPattern],
    ['updated_at', ctx.now],
  ]);
  state.settings = next;
  return applied([wsChange('settings', 'default', 'update', m.apply, next)], m.conflicts);
}

async function applyWorkspaceOp(ctx: WsCtx, op: TlWorkspaceOp): Promise<OpOutcome> {
  switch (op.kind) {
    case 'person.create':
      return personCreate(ctx, op);
    case 'person.update':
      return personUpdate(ctx, op);
    case 'person.delete':
      return personDelete(ctx, op);
    case 'area.create':
    case 'area.update':
    case 'area.delete':
      return areaOp(ctx, op);
    case 'budgetGroup.create':
    case 'budgetGroup.update':
    case 'budgetGroup.delete':
      return budgetGroupOp(ctx, op);
    case 'settings.update':
      return settingsUpdate(ctx, op);
  }
}

export interface ApplyWorkspaceInput {
  batch: TlOpBatch<TlWorkspaceOp>;
  actor: string | null;
  /** Admin role: settings.update is refused for anyone else. */
  isAdmin: boolean;
  now: string;
}

async function runWorkspaceBatch(
  tx: PgConnection,
  input: ApplyWorkspaceInput,
  careful: boolean,
): Promise<ApplyOutcome> {
  const { batch } = input;
  const locked = await tx.query<DbTlWorkspace>(
    "SELECT * FROM tl_workspace WHERE id = 'default' FOR UPDATE",
  );
  const ws = locked[0];
  if (ws === undefined) return { status: 'not-found' };
  const prior = await tx.query<DbTlOp>('SELECT * FROM tl_op WHERE op_id = $1', [batch.opId]);
  if (prior[0] !== undefined) {
    return prior[0].scope === 'workspace'
      ? { status: 'ok', result: storedResult(prior[0]) }
      : { status: 'op-id-reused' };
  }
  const ctx: WsCtx = {
    tx,
    state: await loadWsState(tx, ws),
    now: input.now,
    actor: input.actor,
    isAdmin: input.isAdmin,
    bumps: new Map(),
  };
  const result = emptyResult(ws.rev);
  const wsChanges: Change[] = [];
  for (const [i, op] of batch.ops.entries()) {
    const out = await withSavepoint(tx, careful, () => applyWorkspaceOp(ctx, op));
    if (!out.ok) {
      result.rejected.push({ opIndex: i, reason: SAY.constraint });
      const fresh = await tx.query<DbTlWorkspace>(
        "SELECT * FROM tl_workspace WHERE id = 'default'",
      );
      ctx.state = await loadWsState(tx, fresh[0] ?? ws);
      // A board first locked by the rolled-back op lost that lock with it; a
      // later op re-locks it and reads its rev afresh.
      for (const [boardId, bump] of [...ctx.bumps]) {
        if (bump.changes.length === 0) ctx.bumps.delete(boardId);
      }
      continue;
    }
    for (const c of fold(result, i, out.value)) {
      if (c.scope === 'workspace') wsChanges.push(c);
      else ctx.bumps.get(c.scopeId)?.changes.push(c);
    }
  }
  for (const [boardId, bump] of [...ctx.bumps.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (bump.changes.length === 0) continue;
    await tx.query('UPDATE tl_board SET rev = $2, updated_at = $3 WHERE id = $1', [
      boardId,
      bump.newRev,
      input.now,
    ]);
    await insertChanges(
      tx,
      toChangeRows(bump.changes, bump.newRev, batch.opId),
      input.now,
      input.actor,
    );
  }
  if (wsChanges.length > 0) {
    const newRev = ws.rev + 1;
    await tx.query("UPDATE tl_workspace SET rev = $1, updated_at = $2 WHERE id = 'default'", [
      newRev,
      input.now,
    ]);
    await insertChanges(tx, toChangeRows(wsChanges, newRev, batch.opId), input.now, input.actor);
    result.rev = newRev;
  }
  await insertOp(tx, batch.opId, 'workspace', 'default', input.now, result);
  return { status: 'ok', result };
}

/** Apply one batch of workspace ops atomically; the same rules as applyBoardOps. */
export async function applyWorkspaceOps(
  db: PgDatabase,
  input: ApplyWorkspaceInput,
): Promise<ApplyOutcome> {
  try {
    return await db.transact((tx) => runWorkspaceBatch(tx, input, false));
  } catch (e) {
    if (!isSqlClientError(e)) throw e;
    return db.transact((tx) => runWorkspaceBatch(tx, input, true));
  }
}

// ---------------------------------------------------------------------------
// Board creation and duplication
// ---------------------------------------------------------------------------

export interface CreateBoardInput {
  opId: string;
  name: string;
  /** Duplicate this live board: with every live row, or its groups only. */
  from: { boardId: string; withRows: boolean; reset?: BoardCopyReset } | null;
  actor: string | null;
  now: string;
}

export type CreateBoardOutcome =
  | { status: 'ok'; board: TlBoard; replayed: boolean }
  | { status: 'not-found' }
  | { status: 'op-id-reused' };

const COPY_SUFFIX = ' (copy)';

/** `name`, or `name (2)`, `name (3)` ... so no two live boards share a name. */
function uniqueName(name: string, taken: ReadonlySet<string>): string {
  const fit = (base: string, suffix: string) =>
    base.slice(0, 255 - suffix.length).trimEnd() + suffix;
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; ; n += 1) {
    const candidate = fit(name, ` (${n})`);
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

async function runCreateBoard(
  tx: PgConnection,
  input: CreateBoardInput,
): Promise<CreateBoardOutcome> {
  const prior = await tx.query<DbTlOp>('SELECT * FROM tl_op WHERE op_id = $1', [input.opId]);
  if (prior[0] !== undefined) {
    const stored = prior[0];
    if (stored.scope !== 'board') return { status: 'op-id-reused' };
    const boards = await tx.query<DbTlBoard>('SELECT * FROM tl_board WHERE id = $1', [
      stored.scope_id,
    ]);
    return boards[0] === undefined
      ? { status: 'op-id-reused' }
      : { status: 'ok', board: boardFromDb(boards[0]), replayed: true };
  }

  let source: DbTlBoard | undefined;
  if (input.from !== null) {
    const found = await tx.query<DbTlBoard>(
      'SELECT * FROM tl_board WHERE id = $1 AND deleted_at IS NULL',
      [input.from.boardId],
    );
    source = found[0];
    if (source === undefined) return { status: 'not-found' };
  }

  const names = await tx.query<{ name: string }>(
    'SELECT name FROM tl_board WHERE deleted_at IS NULL',
  );
  let name = input.name;
  if (source !== undefined && name.toLowerCase() === source.name.toLowerCase()) {
    name = name.slice(0, 255 - COPY_SUFFIX.length).trimEnd() + COPY_SUFFIX;
  }
  name = uniqueName(name, new Set(names.map((n) => n.name.toLowerCase())));
  const maxPos = await tx.query<{ p: number | null }>('SELECT max(position) AS p FROM tl_board');
  const position = Math.min((maxPos[0]?.p ?? 0) + 1000, 2147483647);

  const id = newTlId();
  await tx.query(
    `INSERT INTO tl_board (id, name, functional_contact_id, backend_contact_id, frontend_contact_id,
       planned_md_tenths, budget_group_id, dependency_mode, working_days, ado_feature_id,
       ado_area_path, position, rev, legacy_id, archived_at, deleted_at, deleted_by, created_at,
       created_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10, $11, 0, NULL, NULL, NULL, NULL, $12, $13, $12)`,
    [
      id,
      name,
      // The key contacts are copied whatever `reset` says: it resets rows, not the board.
      source?.functional_contact_id ?? null,
      source?.backend_contact_id ?? null,
      source?.frontend_contact_id ?? null,
      source?.planned_md_tenths ?? null,
      source?.budget_group_id ?? null,
      source?.dependency_mode ?? 'flexible',
      source?.working_days ?? 31,
      source?.ado_area_path ?? null,
      position,
      input.now,
      input.actor,
    ],
  );

  if (source !== undefined && input.from !== null) {
    const rows = await tx.query<DbTlRow>(
      input.from.withRows
        ? 'SELECT * FROM tl_row WHERE board_id = $1 AND deleted_at IS NULL ORDER BY level, position'
        : 'SELECT * FROM tl_row WHERE board_id = $1 AND deleted_at IS NULL AND level = 1 ORDER BY position',
      [source.id],
    );
    // Level order, so a row is copied only once its parent has been: a live row
    // under a missing parent (it cannot happen, but the key would refuse it)
    // is left behind with its subtree rather than failing the whole copy.
    const remap = new Map<string, string>();
    const copied = rows.filter((r) => {
      if (r.parent_id !== null && !remap.has(r.parent_id)) return false;
      remap.set(r.id, newTlId());
      return true;
    });
    // `reset` clears values while the arrays are built, so the copy is written once.
    // Dependencies below never read dates, owners or progress, so all stay.
    const reset = input.from.reset;
    const keepDates = reset?.dates !== true;
    const keepOwners = reset?.owners !== true;
    const keepProgress = reset?.progress !== true;
    if (copied.length > 0) {
      await tx.query(
        `INSERT INTO tl_row (id, board_id, parent_id, level, position, num, name, color, owner_id,
           co_owner_id, status, status_override, start_date, end_date, pct, effort_tenths,
           milestone, tags, ado_id, ado_snapshot, legacy_id, updated_rev, created_at, updated_at)
         SELECT t.id, $2, t.parent_id, t.level, t.position, t.num, t.name, t.color, t.owner_id,
                t.co_owner_id, t.status, t.status_override, t.start_date::date, t.end_date::date,
                t.pct, t.effort_tenths, t.milestone, t.tags, NULL, NULL, NULL, 0, $3, $3
           FROM unnest($1::text[], $4::text[], $5::integer[], $6::integer[], $7::integer[],
                       $8::text[], $9::text[], $10::text[], $11::text[], $12::text[], $13::text[],
                       $14::text[], $15::text[], $16::integer[], $17::integer[], $18::boolean[],
                       $19::text[])
             AS t(id, parent_id, level, position, num, name, color, owner_id, co_owner_id, status,
                  status_override, start_date, end_date, pct, effort_tenths, milestone, tags)`,
        [
          copied.map((r) => remap.get(r.id)!),
          id,
          input.now,
          copied.map((r) => (r.parent_id === null ? null : remap.get(r.parent_id)!)),
          copied.map((r) => r.level),
          copied.map((r) => r.position),
          copied.map((r) => r.num),
          copied.map((r) => r.name),
          copied.map((r) => r.color),
          copied.map((r) => (keepOwners ? r.owner_id : null)),
          copied.map((r) => (keepOwners ? r.co_owner_id : null)),
          copied.map((r) => (keepProgress ? r.status : 'not-started')),
          copied.map((r) => (keepProgress ? r.status_override : null)),
          copied.map((r) => (keepDates ? r.start_date : null)),
          copied.map((r) => (keepDates ? r.end_date : null)),
          copied.map((r) => (keepProgress ? r.pct : 0)),
          copied.map((r) => r.effort_tenths),
          copied.map((r) => r.milestone),
          copied.map((r) => r.tags),
        ],
      );
      const deps = await tx.query<DbTlDependency>(
        'SELECT * FROM tl_dependency WHERE board_id = $1',
        [source.id],
      );
      const kept = deps.filter((d) => remap.has(d.pred_id) && remap.has(d.succ_id));
      for (const d of kept) {
        await tx.query(
          `INSERT INTO tl_dependency (id, board_id, pred_id, succ_id, type, lag_days, strictness,
             updated_rev, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $8)`,
          [
            newTlId(),
            id,
            remap.get(d.pred_id),
            remap.get(d.succ_id),
            d.type,
            d.lag_days,
            d.strictness,
            input.now,
          ],
        );
      }
    }
  }

  await insertOp(tx, input.opId, 'board', id, input.now, { kind: 'board.create', boardId: id });
  const created = await tx.query<DbTlBoard>('SELECT * FROM tl_board WHERE id = $1', [id]);
  return { status: 'ok', board: boardFromDb(created[0]!), replayed: false };
}

/**
 * Create a blank board, or duplicate a live one: rows get new ids, parents and
 * internal links are remapped, baselines and links to quotations are not
 * copied, DevOps ids are dropped (they are unique per work item), and a copy
 * named like its source gets " (copy)". `from.reset` clears dates, owners
 * (owner and co-owner) and/or progress (status, override, %) on the copy; links
 * are kept whatever is cleared. Idempotent by opId.
 */
export async function createBoard(
  db: PgDatabase,
  input: CreateBoardInput,
): Promise<CreateBoardOutcome> {
  try {
    return await db.transact((tx) => runCreateBoard(tx, input));
  } catch (e) {
    // Two concurrent first attempts with one opId: the loser's tl_op insert
    // hits the primary key. Its retry finds the winner's answer.
    if (!isSqlClientError(e)) throw e;
    return db.transact((tx) => runCreateBoard(tx, input));
  }
}

// ---------------------------------------------------------------------------
// Retention
// ---------------------------------------------------------------------------

export const CHANGE_RETENTION_DAYS = 90;
export const OP_RETENTION_DAYS = 7;
export const TRASH_RETENTION_DAYS = 30;

export interface PurgeCounts {
  changes: number;
  ops: number;
  rows: number;
  boards: number;
  /** Time machine versions older than 30 days, removed. */
  versions: number;
  /** Stored size of the versions that remain, in bytes: the number to watch before any cap. */
  versionBytes: number;
}

const daysBefore = (now: Date, days: number): string =>
  new Date(now.getTime() - days * 86_400_000).toISOString();

/**
 * Hard-delete what has outlived its retention: feed entries after 90 days,
 * batch answers after 7, time machine versions after 30, and rows and boards
 * that have sat soft-deleted for 30 (a purged board takes its versions with it
 * through the foreign key). A row is only purged when no live row still hangs under it (the parent
 * key cascades, and a live child must never go with it).
 */
export async function purgeExpired(db: PgDatabase, now: Date = new Date()): Promise<PurgeCounts> {
  return db.transact(async (tx) => {
    const trash = daysBefore(now, TRASH_RETENTION_DAYS);
    const boards = await tx.query<{ id: string }>(
      'DELETE FROM tl_board WHERE deleted_at IS NOT NULL AND deleted_at < $1 RETURNING id',
      [trash],
    );
    const boardIds = boards.map((b) => b.id);
    if (boardIds.length > 0) {
      await tx.query("DELETE FROM tl_change WHERE scope = 'board' AND scope_id = ANY($1::text[])", [
        boardIds,
      ]);
      await tx.query("DELETE FROM tl_op WHERE scope = 'board' AND scope_id = ANY($1::text[])", [
        boardIds,
      ]);
    }
    const rows = await tx.query<{ id: string }>(
      `DELETE FROM tl_row r
        WHERE r.deleted_at IS NOT NULL AND r.deleted_at < $1
          AND NOT EXISTS (SELECT 1 FROM tl_row c WHERE c.parent_id = r.id AND c.deleted_at IS NULL)
        RETURNING r.id`,
      [trash],
    );
    const changes = await tx.query<{ n: number }>(
      'WITH d AS (DELETE FROM tl_change WHERE at < $1 RETURNING 1) SELECT count(*)::int AS n FROM d',
      [daysBefore(now, CHANGE_RETENTION_DAYS)],
    );
    const ops = await tx.query<{ n: number }>(
      'WITH d AS (DELETE FROM tl_op WHERE applied_at < $1 RETURNING 1) SELECT count(*)::int AS n FROM d',
      [daysBefore(now, OP_RETENTION_DAYS)],
    );
    const versions = await tx.query<{ n: number }>(
      'WITH d AS (DELETE FROM tl_board_version WHERE taken_at < $1 RETURNING 1) SELECT count(*)::int AS n FROM d',
      [trash],
    );
    const size = await tx.query<{ n: number }>(
      'SELECT coalesce(sum(pg_column_size(payload)), 0)::int AS n FROM tl_board_version',
    );
    return {
      changes: changes[0]?.n ?? 0,
      ops: ops[0]?.n ?? 0,
      rows: rows.length,
      boards: boardIds.length,
      versions: versions[0]?.n ?? 0,
      versionBytes: size[0]?.n ?? 0,
    };
  });
}
