// Timelines reads: boards, their rows and links, the workspace, the change feed
// and the activity log, mapped from snake_case rows to the camelCase shapes of
// src/domain/timelines.ts. The writes are db/timelinesOps.ts.
//
// THE ONLY PLACE snake_case MEETS camelCase. src/domain/timelines.ts says so,
// and the mappers below are exported so the applier builds its `after` values
// with exactly the shape a read would return -- a client that replaces an
// entity with a feed entry's `after` must get what a full reload would give it.
//
// LIVE MEANS NOT SOFT-DELETED. Every read here filters `deleted_at IS NULL` on
// boards and rows unless it says otherwise; a soft-deleted row exists only so
// row.restore is a write and not a re-creation (db/migrations/0011).
//
// TAGS ARE ONE `;`-JOINED TEXT in the table, as the source tool stores them,
// and a string[] everywhere else. The wire refuses a `;` inside a tag, so the
// join is lossless.
//
// NO EMAILS IN A PLANNING PAYLOAD. The activity log names who made a change,
// and app_user holds only an email as a display handle, so the name shown is
// the part before the `@`, title-cased ("jane.doe@..." -> "Jane Doe"); the
// address itself never leaves this file. Nor does the sub: a feed entry's
// `actor` is `opaqueActorId`, an HMAC. A sub with no app_user row reads
// "Former user", and a change with no actor (the importer) reads "Import".
//
// THE FEED NEVER SKIPS. A batch bumps `rev` by exactly one while it holds the
// board's row lock, and writes at least one tl_change row at that rev, so a
// poller at `since` must find every rev in (since, current]. When it cannot
// -- the purge took the old ones, or `since` is from a board that has since
// been replaced -- the answer is `reset: true` and the client refetches.
//
// PORTABLE UNDER BARE NODE (db/portability.test.ts): relative `.ts` imports, no
// enums, no parameter properties, no `@/` aliases.

import { createHmac, randomBytes } from 'node:crypto';
import type { Queryable } from './pg.ts';
import type {
  DbTlArea,
  DbTlBaseline,
  DbTlBaselineRow,
  DbTlBoard,
  DbTlBoardQuotation,
  DbTlBudgetGroup,
  DbTlChange,
  DbTlDependency,
  DbTlPerson,
  DbTlRow,
  DbTlWorkspace,
} from './rows.generated.ts';
import type {
  TlActivityEntry,
  TlArea,
  TlBaselineMeta,
  TlBaselineRow,
  TlBoard,
  TlBoardPayload,
  TlBudgetGroup,
  TlChange,
  TlChangesResponse,
  TlDependency,
  TlDependencyMode,
  TlDepStrictness,
  TlDepType,
  TlEntity,
  TlLevel,
  TlPerson,
  TlQuotationLink,
  TlRow,
  TlStatus,
  TlWorkspacePayload,
  TlWorkspaceSettings,
} from '../src/domain/timelines.ts';
import { keyContactsOf } from '../src/domain/timelines.ts';

/** More changes than this since `since` and the client is told to refetch instead. */
export const MAX_FEED_CHANGES = 5000;

/** Activity entries per page. */
export const ACTIVITY_PAGE = 100;

export type TlScope = 'board' | 'workspace';

// ---------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------

export function tagsFromDb(text: string): string[] {
  return text
    .split(';')
    .map((t) => t.trim())
    .filter((t) => t !== '');
}

export function tagsToDb(tags: readonly string[]): string {
  return tags.join(';');
}

export function boardFromDb(r: DbTlBoard): TlBoard {
  return {
    id: r.id,
    name: r.name,
    // lead_id is no longer read (0017); the key contacts replace it.
    functionalContactId: r.functional_contact_id,
    backendContactId: r.backend_contact_id,
    frontendContactId: r.frontend_contact_id,
    plannedMdTenths: r.planned_md_tenths,
    budgetGroupId: r.budget_group_id,
    dependencyMode: r.dependency_mode as TlDependencyMode,
    workingDays: r.working_days,
    adoFeatureId: r.ado_feature_id,
    adoAreaPath: r.ado_area_path,
    position: r.position,
    rev: r.rev,
    legacyId: r.legacy_id,
    archivedAt: r.archived_at,
    deletedAt: r.deleted_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function rowFromDb(r: DbTlRow): TlRow {
  return {
    id: r.id,
    boardId: r.board_id,
    parentId: r.parent_id,
    level: r.level as TlLevel,
    position: r.position,
    num: r.num,
    name: r.name,
    color: r.color,
    ownerId: r.owner_id,
    coOwnerId: r.co_owner_id,
    status: r.status as TlStatus,
    statusOverride: r.status_override as TlStatus | null,
    start: r.start_date,
    end: r.end_date,
    pct: r.pct,
    effortTenths: r.effort_tenths,
    milestone: r.milestone,
    tags: tagsFromDb(r.tags),
    adoId: r.ado_id,
    adoSnapshot: r.ado_snapshot,
    legacyId: r.legacy_id,
    updatedRev: r.updated_rev,
    deletedAt: r.deleted_at,
  };
}

export function depFromDb(r: DbTlDependency): TlDependency {
  return {
    id: r.id,
    boardId: r.board_id,
    predId: r.pred_id,
    succId: r.succ_id,
    type: r.type as TlDepType,
    lagDays: r.lag_days,
    strictness: r.strictness as TlDepStrictness | null,
    updatedRev: r.updated_rev,
  };
}

export function personFromDb(r: DbTlPerson): TlPerson {
  return {
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    areaId: r.area_id,
    role: r.role,
    kind: r.kind === 'vendor' ? 'vendor' : 'member',
    color: r.color,
    active: r.active,
  };
}

export function areaFromDb(r: DbTlArea): TlArea {
  return { id: r.id, name: r.name, position: r.position };
}

export function budgetGroupFromDb(r: DbTlBudgetGroup): TlBudgetGroup {
  return { id: r.id, name: r.name, plannedMdTenths: r.planned_md_tenths };
}

export function baselineFromDb(r: DbTlBaseline): TlBaselineMeta {
  return { id: r.id, boardId: r.board_id, name: r.name, createdAt: r.created_at };
}

export function baselineRowFromDb(r: DbTlBaselineRow): TlBaselineRow {
  return {
    rowId: r.row_id,
    start: r.start_date,
    end: r.end_date,
    effortTenths: r.effort_tenths,
    status: r.status as TlStatus,
    pct: r.pct,
  };
}

export function linkFromDb(r: DbTlBoardQuotation): TlQuotationLink {
  return { projectId: r.project_id, position: r.position, linkedAt: r.linked_at };
}

export function settingsFromDb(r: DbTlWorkspace): TlWorkspaceSettings {
  return {
    timezone: r.timezone,
    adoBaseUrl: r.ado_base_url,
    adoIterationPattern: r.ado_iteration_pattern,
  };
}

/** Both drivers parse jsonb; a string is tolerated in case one ever does not. */
function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

export function changeFromDb(r: DbTlChange): TlChange {
  const diff = parseJson(r.diff) as {
    opId?: unknown;
    fields?: unknown;
    after?: unknown;
    restoredTo?: unknown;
  } | null;
  const fields =
    diff !== null && typeof diff.fields === 'object' && diff.fields !== null
      ? (diff.fields as TlChange['fields'])
      : {};
  // A time machine restore stamps every change it wrote with the version's
  // time (db/timelinesRestore.ts); the key is absent everywhere else.
  const restoredTo = typeof diff?.restoredTo === 'string' ? { restoredTo: diff.restoredTo } : {};
  return {
    ...restoredTo,
    rev: r.rev,
    seq: r.seq,
    at: r.at,
    opId: typeof diff?.opId === 'string' ? diff.opId : '',
    actor: opaqueActorId(r.actor),
    entity: r.entity as TlEntity,
    entityId: r.entity_id,
    op: r.op as TlChange['op'],
    fields,
    after: diff?.after ?? null,
  };
}

let fallbackKey: Buffer | null = null;

/**
 * What a feed entry carries in `actor`: an HMAC of the Auth0 sub, never the sub
 * itself (a sub could be email-shaped). It is stable per person, so the
 * activity view can group one person's edits, and it cannot be reversed or
 * matched against another system's ids. The key is derived from AUTH0_SECRET
 * under a fixed label; with no secret (bare local dev) a per-process random key
 * is used. The stored column keeps the sub.
 */
export function opaqueActorId(actor: string | null): string | null {
  if (actor === null) return null;
  const secret = process.env.AUTH0_SECRET;
  let key: Buffer;
  if (secret !== undefined && secret !== '') {
    key = createHmac('sha256', secret).update('ufrm-tl-actor-id-v1').digest();
  } else {
    fallbackKey ??= randomBytes(32);
    key = fallbackKey;
  }
  return createHmac('sha256', key).update(actor).digest('hex').slice(0, 24);
}

/**
 * The name the activity log shows for an actor. Never the address: the part
 * before `@`, split on . _ - + and title-cased.
 */
export function actorDisplayName(
  actor: string | null,
  userFound: boolean,
  email: string | null,
): string {
  if (actor === null) return 'Import';
  if (!userFound) return 'Former user';
  const local = (email ?? '').split('@')[0] ?? '';
  const words = local
    .split(/[._+-]+/)
    .map((w) => w.trim())
    .filter((w) => w !== '' && !/^\d+$/.test(w));
  if (words.length === 0) return 'Unnamed user';
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

// ---------------------------------------------------------------------------
// Boards
// ---------------------------------------------------------------------------

/** Every board not soft-deleted (archived ones included, flagged), in list order. */
export async function listBoards(db: Queryable): Promise<TlBoard[]> {
  const rows = await db.query<DbTlBoard>(
    'SELECT * FROM tl_board WHERE deleted_at IS NULL ORDER BY position, name, id',
  );
  return rows.map(boardFromDb);
}

/** One board; soft-deleted ones only when asked. */
export async function readBoard(
  db: Queryable,
  boardId: string,
  opts: { includeDeleted?: boolean } = {},
): Promise<TlBoard | null> {
  const rows = await db.query<DbTlBoard>(
    opts.includeDeleted === true
      ? 'SELECT * FROM tl_board WHERE id = $1'
      : 'SELECT * FROM tl_board WHERE id = $1 AND deleted_at IS NULL',
    [boardId],
  );
  return rows[0] === undefined ? null : boardFromDb(rows[0]);
}

const ROW_ORDER = 'ORDER BY level, parent_id NULLS FIRST, position, num';

/** A live board with its live rows, its dependencies, baselines and links. Null when gone. */
export async function readBoardPayload(
  db: Queryable,
  boardId: string,
): Promise<TlBoardPayload | null> {
  const board = await readBoard(db, boardId);
  if (board === null) return null;
  const [rows, deps, baselines, links] = await Promise.all([
    db.query<DbTlRow>(
      `SELECT * FROM tl_row WHERE board_id = $1 AND deleted_at IS NULL ${ROW_ORDER}`,
      [boardId],
    ),
    db.query<DbTlDependency>(
      `SELECT d.* FROM tl_dependency d
         JOIN tl_row p ON p.id = d.pred_id AND p.deleted_at IS NULL
         JOIN tl_row s ON s.id = d.succ_id AND s.deleted_at IS NULL
        WHERE d.board_id = $1
        ORDER BY d.created_at, d.id`,
      [boardId],
    ),
    db.query<DbTlBaseline>(
      'SELECT * FROM tl_baseline WHERE board_id = $1 ORDER BY created_at, id',
      [boardId],
    ),
    db.query<DbTlBoardQuotation>(
      'SELECT * FROM tl_board_quotation WHERE board_id = $1 ORDER BY position, project_id',
      [boardId],
    ),
  ]);
  return {
    board,
    rows: rows.map(rowFromDb),
    deps: deps.map(depFromDb),
    baselines: baselines.map(baselineFromDb),
    links: links.map(linkFromDb),
    rev: board.rev,
  };
}

/** Live rows of every live board, grouped by board id (for the home list). */
export async function readLiveRowsByBoard(db: Queryable): Promise<Map<string, TlRow[]>> {
  const rows = await db.query<DbTlRow>(
    `SELECT r.* FROM tl_row r JOIN tl_board b ON b.id = r.board_id AND b.deleted_at IS NULL
      WHERE r.deleted_at IS NULL ORDER BY r.board_id, r.level, r.position, r.num`,
  );
  const out = new Map<string, TlRow[]>();
  for (const r of rows) {
    const list = out.get(r.board_id) ?? [];
    list.push(rowFromDb(r));
    out.set(r.board_id, list);
  }
  return out;
}

/** Linked quotation ids per board, in link order. */
export async function readLinksByBoard(db: Queryable): Promise<Map<string, string[]>> {
  const rows = await db.query<DbTlBoardQuotation>(
    'SELECT * FROM tl_board_quotation ORDER BY board_id, position, project_id',
  );
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const list = out.get(r.board_id) ?? [];
    list.push(r.project_id);
    out.set(r.board_id, list);
  }
  return out;
}

export interface TlBaselinePayload {
  baseline: TlBaselineMeta;
  rows: TlBaselineRow[];
}

/** One baseline of a live board, with its rows. Null when either is gone. */
export async function readBaselineRows(
  db: Queryable,
  boardId: string,
  baselineId: string,
): Promise<TlBaselinePayload | null> {
  const found = await db.query<DbTlBaseline>(
    `SELECT bl.* FROM tl_baseline bl JOIN tl_board b ON b.id = bl.board_id
      WHERE bl.id = $1 AND bl.board_id = $2 AND b.deleted_at IS NULL`,
    [baselineId, boardId],
  );
  if (found[0] === undefined) return null;
  const rows = await db.query<DbTlBaselineRow>(
    'SELECT * FROM tl_baseline_row WHERE baseline_id = $1 ORDER BY row_id',
    [baselineId],
  );
  return { baseline: baselineFromDb(found[0]), rows: rows.map(baselineRowFromDb) };
}

// ---------------------------------------------------------------------------
// Portfolio
// ---------------------------------------------------------------------------

/** A row as the portfolio timeline needs it: no tags, no ADO, no effort. */
export interface TlPortfolioRow {
  id: string;
  boardId: string;
  parentId: string | null;
  level: TlLevel;
  position: number;
  num: number;
  name: string;
  /** A group row's colour token (`tl-group-N`), so the portfolio paints groups as the board does. */
  color: string | null;
  ownerId: string | null;
  coOwnerId: string | null;
  status: TlStatus;
  statusOverride: TlStatus | null;
  start: string | null;
  end: string | null;
  pct: number;
  milestone: boolean;
}

export interface TlPortfolioDep {
  boardId: string;
  predId: string;
  succId: string;
  type: TlDepType;
  lagDays: number;
  strictness: TlDepStrictness | null;
}

export interface TlPortfolio {
  boards: {
    id: string;
    name: string;
    functionalContactId: string | null;
    backendContactId: string | null;
    frontendContactId: string | null;
    position: number;
    archived: boolean;
    workingDays: number;
  }[];
  rows: TlPortfolioRow[];
  deps: TlPortfolioDep[];
}

/** Every live board, its live rows (light) and the links between them. */
export async function readPortfolio(db: Queryable): Promise<TlPortfolio> {
  const [boards, rows, deps] = await Promise.all([
    listBoards(db),
    db.query<DbTlRow>(
      `SELECT r.* FROM tl_row r JOIN tl_board b ON b.id = r.board_id AND b.deleted_at IS NULL
        WHERE r.deleted_at IS NULL ORDER BY b.position, r.board_id, r.level, r.position, r.num`,
    ),
    db.query<DbTlDependency>(
      `SELECT d.* FROM tl_dependency d
         JOIN tl_board b ON b.id = d.board_id AND b.deleted_at IS NULL
         JOIN tl_row p ON p.id = d.pred_id AND p.deleted_at IS NULL
         JOIN tl_row s ON s.id = d.succ_id AND s.deleted_at IS NULL
        ORDER BY d.board_id, d.created_at, d.id`,
    ),
  ]);
  return {
    boards: boards.map((b) => ({
      id: b.id,
      name: b.name,
      functionalContactId: b.functionalContactId,
      backendContactId: b.backendContactId,
      frontendContactId: b.frontendContactId,
      position: b.position,
      archived: b.archivedAt !== null,
      workingDays: b.workingDays,
    })),
    rows: rows.map((r) => ({
      id: r.id,
      boardId: r.board_id,
      parentId: r.parent_id,
      level: r.level as TlLevel,
      position: r.position,
      num: r.num,
      name: r.name,
      color: r.color,
      ownerId: r.owner_id,
      coOwnerId: r.co_owner_id,
      status: r.status as TlStatus,
      statusOverride: r.status_override as TlStatus | null,
      start: r.start_date,
      end: r.end_date,
      pct: r.pct,
      milestone: r.milestone,
    })),
    deps: deps.map((d) => ({
      boardId: d.board_id,
      predId: d.pred_id,
      succId: d.succ_id,
      type: d.type as TlDepType,
      lagDays: d.lag_days,
      strictness: d.strictness as TlDepStrictness | null,
    })),
  };
}

// ---------------------------------------------------------------------------
// Workspace
// ---------------------------------------------------------------------------

export async function readWorkspaceRow(db: Queryable): Promise<DbTlWorkspace> {
  const rows = await db.query<DbTlWorkspace>("SELECT * FROM tl_workspace WHERE id = 'default'");
  if (rows[0] !== undefined) return rows[0];
  // The migration inserts the singleton; a store without it is a bug, but the
  // reads stay answerable with the defaults the migration would have written.
  return {
    id: 'default',
    rev: 0,
    timezone: 'Europe/Rome',
    ado_base_url: null,
    updated_at: '1970-01-01T00:00:00.000Z',
    ado_iteration_pattern: null,
  };
}

/** People, areas, budget groups and settings, with the workspace rev. */
export async function readWorkspace(db: Queryable): Promise<TlWorkspacePayload> {
  const [ws, people, areas, groups] = await Promise.all([
    readWorkspaceRow(db),
    db.query<DbTlPerson>('SELECT * FROM tl_person ORDER BY lower(name), id'),
    db.query<DbTlArea>('SELECT * FROM tl_area ORDER BY position, lower(name), id'),
    db.query<DbTlBudgetGroup>('SELECT * FROM tl_budget_group ORDER BY lower(name), id'),
  ]);
  return {
    people: people.map(personFromDb),
    areas: areas.map(areaFromDb),
    budgetGroups: groups.map(budgetGroupFromDb),
    settings: settingsFromDb(ws),
    wrev: ws.rev,
  };
}

// ---------------------------------------------------------------------------
// Change feed and activity
// ---------------------------------------------------------------------------

/** The scope's current rev, or null when the scope does not exist at all (soft-deleted boards do). */
async function currentRev(db: Queryable, scope: TlScope, scopeId: string): Promise<number | null> {
  if (scope === 'workspace') return (await readWorkspaceRow(db)).rev;
  const rows = await db.query<{ rev: number }>('SELECT rev FROM tl_board WHERE id = $1', [scopeId]);
  return rows[0]?.rev ?? null;
}

/**
 * Everything after `since`, or `reset: true` when the retained feed cannot
 * prove it is complete. Null when the board does not exist (a soft-deleted
 * board still answers, so an open tab learns it was deleted).
 */
export async function readChanges(
  db: Queryable,
  scope: TlScope,
  scopeId: string,
  since: number,
): Promise<TlChangesResponse | null> {
  const rev = await currentRev(db, scope, scopeId);
  if (rev === null) return null;
  if (since === rev) return { rev, changes: [], reset: false };
  if (since > rev) return { rev, changes: [], reset: true };
  const rows = await db.query<DbTlChange>(
    `SELECT * FROM tl_change WHERE scope = $1 AND scope_id = $2 AND rev > $3 AND rev <= $4
      ORDER BY rev, seq LIMIT ${MAX_FEED_CHANGES + 1}`,
    [scope, scopeId, since, rev],
  );
  if (rows.length > MAX_FEED_CHANGES) return { rev, changes: [], reset: true };
  const revs = new Set(rows.map((r) => r.rev));
  // Every rev in (since, rev] must be present; the purge removes the oldest
  // first, so a hole means the client's starting point is gone.
  if (revs.size !== rev - since) return { rev, changes: [], reset: true };
  return { rev, changes: rows.map(changeFromDb), reset: false };
}

export interface TlActivityQuery {
  /** `YYYY-MM-DD` in the workspace time zone. */
  day?: string;
  rowId?: string;
  /** `rev:seq` of the last entry of the previous page. */
  cursor?: string;
  limit?: number;
}

export interface TlActivityPage {
  entries: TlActivityEntry[];
  /** Pass back as `cursor` for the next (older) page; null at the end. */
  nextCursor: string | null;
}

/** Parse `rev:seq`; null when it is not one. */
export function parseCursor(cursor: string): { rev: number; seq: number } | null {
  const m = /^(\d{1,10}):(\d{1,10})$/.exec(cursor);
  if (m === null) return null;
  return { rev: Number(m[1]), seq: Number(m[2]) };
}

/** A board's change log, newest first, with actor names resolved now. */
export async function readActivity(
  db: Queryable,
  boardId: string,
  query: TlActivityQuery = {},
): Promise<TlActivityPage> {
  const limit = Math.min(Math.max(query.limit ?? ACTIVITY_PAGE, 1), ACTIVITY_PAGE);
  const where: string[] = ["c.scope = 'board'", 'c.scope_id = $1'];
  const params: unknown[] = [boardId];
  if (query.rowId !== undefined) {
    params.push(query.rowId);
    where.push(`c.entity_id = $${params.length}`);
  }
  if (query.day !== undefined) {
    const tz = (await readWorkspaceRow(db)).timezone;
    params.push(tz, query.day);
    where.push(
      `(c.at::timestamptz AT TIME ZONE $${params.length - 1})::date = $${params.length}::date`,
    );
  }
  if (query.cursor !== undefined) {
    const c = parseCursor(query.cursor);
    if (c !== null) {
      params.push(c.rev, c.seq);
      where.push(`(c.rev, c.seq) < ($${params.length - 1}, $${params.length})`);
    }
  }
  const rows = await db.query<DbTlChange & { user_sub: string | null; email: string | null }>(
    `SELECT c.*, u.sub AS user_sub, u.email
       FROM tl_change c LEFT JOIN app_user u ON u.sub = c.actor
      WHERE ${where.join(' AND ')}
      ORDER BY c.rev DESC, c.seq DESC
      LIMIT ${limit + 1}`,
    params,
  );
  const page = rows.slice(0, limit);
  const entries = page.map((r) => ({
    ...changeFromDb(r),
    actorName: actorDisplayName(r.actor, r.user_sub !== null, r.email),
  }));
  const last = page[page.length - 1];
  return {
    entries,
    nextCursor: rows.length > limit && last !== undefined ? `${last.rev}:${last.seq}` : null,
  };
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export interface TlBoardExportData {
  payload: TlBoardPayload;
  people: TlPerson[];
  areas: TlArea[];
  settings: TlWorkspaceSettings;
}

/** A live board's payload plus the people its rows and key contacts name, and their areas. */
export async function readBoardForExport(
  db: Queryable,
  boardId: string,
): Promise<TlBoardExportData | null> {
  const payload = await readBoardPayload(db, boardId);
  if (payload === null) return null;
  const ws = await readWorkspace(db);
  const ids = new Set<string>();
  for (const c of keyContactsOf(payload.board)) ids.add(c.personId);
  for (const r of payload.rows) {
    if (r.ownerId !== null) ids.add(r.ownerId);
    if (r.coOwnerId !== null) ids.add(r.coOwnerId);
  }
  const people = ws.people.filter((p) => ids.has(p.id));
  const areaIds = new Set(people.map((p) => p.areaId).filter((a): a is string => a !== null));
  return {
    payload,
    people,
    areas: ws.areas.filter((a) => areaIds.has(a.id)),
    settings: ws.settings,
  };
}
