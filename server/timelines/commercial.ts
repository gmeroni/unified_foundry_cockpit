// Server side of the Timelines commercial mapping: what a board is worth, what
// it has burned and which quotations it covers. Loads, then calls the pure
// adapter (src/features/timelines/engine/commercial.ts); decides no number itself.
//
// WHAT IS READ, PER REQUEST (nothing cached, so a link or an import shows at once):
//   * the AppState snapshot, with `assembleSnapshot` -- the same read StateStore
//     does. NOT `readBootSnapshot`: that is React-cache scoped to a render, and a
//     Route Handler is not one (server/state.ts). Taking the `Queryable` the guard
//     already opened also keeps the whole thing testable on one PGlite database.
//   * the DevOps extracts (latest + up to 26 older) with `readPlanSources`, the
//     read the Delivery page's /api/plans makes;
//   * every Timelines board that has links, with its live rows, so a quotation
//     shared by two boards unions them into one delivery group. The SQL is here
//     and maps snake_case to the domain types itself.
//
// A BOARD OTHER THAN THE TARGET THAT IS ARCHIVED OR DELETED takes no part in the
// group: its plan no longer says when anything finishes. The target always does.
//
// COCKPIT DATA: both entry points return commercial data and are only ever
// called behind timelinesGate's 'commercial' or 'quotations' need, which asks
// for a snapshot page as well as Project Planning (server/timelines/http.ts).

import { hasSnapshot, assembleSnapshot } from '../../db/snapshot.ts';
import { readPlanSources } from '../../db/sources.ts';
import type { Queryable } from '../../db/pg.ts';
import type { AppState } from '../../src/domain/types.ts';
import type { TlCommercial, TlQuotation, TlRow } from '../../src/domain/timelines.ts';
import { computeCost } from '../../src/engine/cost.ts';
import { quarterKeyOf } from '../../src/engine/time.ts';
import { matchesQuery, normalizeQuery } from '../../src/derive/projectSearch.ts';
import { quotedMDByProject } from '../../src/derive/project.ts';
import {
  buildCommercial,
  toQuotation,
  type CommercialBoard,
} from '../../src/features/timelines/engine/commercial.ts';

export interface CommercialOptions {
  /** Defaults to the snapshot in `db`. Tests that need no snapshot inject one. */
  readState?: (db: Queryable) => Promise<AppState>;
  /** The clock. Defaults to now. */
  now?: Date;
}

/** Quoted man-days per project: the client Estimate in MD, as the Delivery Monitor reads it. */
function quotedMDOf(state: AppState): Map<string, number> {
  return quotedMDByProject(state.projects, computeCost(state), state.rateConfig.baselineRate);
}

async function defaultReadState(db: Queryable): Promise<AppState> {
  if (!(await hasSnapshot(db))) throw new Error('the store holds no snapshot');
  return (await assembleSnapshot(db)).data;
}

interface DbRow {
  id: string;
  board_id: string;
  parent_id: string | null;
  level: number;
  position: number;
  num: number;
  name: string;
  color: string | null;
  owner_id: string | null;
  co_owner_id: string | null;
  status: TlRow['status'];
  status_override: TlRow['status'] | null;
  start_date: string | null;
  end_date: string | null;
  pct: number;
  effort_tenths: number | null;
  milestone: boolean;
  tags: string;
  ado_id: number | null;
  ado_snapshot: string | null;
  legacy_id: string | null;
  updated_rev: number;
  deleted_at: string | null;
}

const ROW_COLUMNS = `id, board_id, parent_id, level, position, num, name, color, owner_id,
  co_owner_id, status, status_override, start_date, end_date, pct, effort_tenths, milestone,
  tags, ado_id, ado_snapshot, legacy_id, updated_rev, deleted_at`;

function toRow(r: DbRow): TlRow {
  return {
    id: r.id,
    boardId: r.board_id,
    parentId: r.parent_id,
    level: r.level as TlRow['level'],
    position: r.position,
    num: r.num,
    name: r.name,
    color: r.color,
    ownerId: r.owner_id,
    coOwnerId: r.co_owner_id,
    status: r.status,
    statusOverride: r.status_override,
    start: r.start_date,
    end: r.end_date,
    pct: r.pct,
    effortTenths: r.effort_tenths,
    milestone: r.milestone,
    tags: r.tags === '' ? [] : r.tags.split(';'),
    adoId: r.ado_id,
    adoSnapshot: r.ado_snapshot,
    legacyId: r.legacy_id,
    updatedRev: r.updated_rev,
    deletedAt: r.deleted_at,
  };
}

/** Live rows of the given boards, grouped by board id. */
async function liveRows(
  db: Queryable,
  where: string,
  params: unknown[],
): Promise<Map<string, TlRow[]>> {
  const rows = await db.query<DbRow>(
    `SELECT ${ROW_COLUMNS} FROM tl_row WHERE deleted_at IS NULL AND ${where}`,
    params,
  );
  const out = new Map<string, TlRow[]>();
  for (const r of rows) {
    const list = out.get(r.board_id);
    if (list) list.push(toRow(r));
    else out.set(r.board_id, [toRow(r)]);
  }
  return out;
}

/** board id -> linked project ids in link order, for live boards. */
async function linksByBoard(db: Queryable): Promise<Map<string, string[]>> {
  const rows = await db.query<{ board_id: string; project_id: string }>(
    `SELECT q.board_id, q.project_id
       FROM tl_board_quotation q
       JOIN tl_board b ON b.id = q.board_id
      WHERE b.deleted_at IS NULL
      ORDER BY q.board_id, q.position, q.project_id`,
  );
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const list = out.get(r.board_id);
    if (list) list.push(r.project_id);
    else out.set(r.board_id, [r.project_id]);
  }
  return out;
}

/** The commercial payload for one board, or null when the board does not exist. */
export async function loadCommercial(
  db: Queryable,
  boardId: string,
  options: CommercialOptions = {},
): Promise<TlCommercial | null> {
  const boardRows = await db.query<{
    id: string;
    planned_md_tenths: number | null;
    working_days: number;
  }>(
    'SELECT id, planned_md_tenths, working_days FROM tl_board WHERE id = $1 AND deleted_at IS NULL',
    [boardId],
  );
  const board = boardRows[0];
  if (!board) return null;

  const readState = options.readState ?? defaultReadState;
  const now = options.now ?? new Date();
  const [state, sources, links, zone] = await Promise.all([
    readState(db),
    readPlanSources(db),
    linksByBoard(db),
    db.query<{ timezone: string }>("SELECT timezone FROM tl_workspace WHERE id = 'default'"),
  ]);
  const today = todayIn(zone[0]?.timezone, now);

  const targetRows = (await liveRows(db, 'board_id = $1', [boardId])).get(boardId) ?? [];
  // Other boards: live and not archived, and only those that have links.
  const otherIds = (
    await db.query<{ id: string }>(
      `SELECT id FROM tl_board
        WHERE deleted_at IS NULL AND archived_at IS NULL AND id <> $1
          AND id IN (SELECT board_id FROM tl_board_quotation)`,
      [boardId],
    )
  ).map((r) => r.id);
  const otherRows = await liveRows(
    db,
    'board_id IN (SELECT id FROM tl_board WHERE deleted_at IS NULL AND archived_at IS NULL AND id <> $1) AND board_id IN (SELECT board_id FROM tl_board_quotation)',
    [boardId],
  );
  const boards: CommercialBoard[] = otherIds.map((id) => ({
    id,
    rows: otherRows.get(id) ?? [],
    links: links.get(id) ?? [],
  }));

  return buildCommercial({
    boardId,
    target: {
      rows: targetRows,
      plannedMdTenths: board.planned_md_tenths,
      workingDays: board.working_days,
      links: links.get(boardId) ?? [],
    },
    boards,
    state,
    projectMD: quotedMDOf(state),
    devops: sources.devops,
    devopsHistory: sources.history.devops,
    today,
    currentQuarterKey: quarterKeyOf(today.slice(0, 7)),
  });
}

/** Calendar date in the workspace time zone; UTC if the zone is unknown. */
function todayIn(timeZone: string | undefined, now: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone ?? 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/**
 * The picker's list: live quotations first, then archived; by name within each.
 * `q` is matched against name, description and Work Order codes
 * (src/derive/projectSearch.ts); empty matches everything.
 */
export async function listQuotations(
  db: Queryable,
  q: string,
  options: CommercialOptions = {},
): Promise<TlQuotation[]> {
  const readState = options.readState ?? defaultReadState;
  const now = options.now ?? new Date();
  const [state, links, zone] = await Promise.all([
    readState(db),
    linksByBoard(db),
    db.query<{ timezone: string }>("SELECT timezone FROM tl_workspace WHERE id = 'default'"),
  ]);
  const quarter = quarterKeyOf(todayIn(zone[0]?.timezone, now).slice(0, 7));
  const boardsOf = new Map<string, string[]>();
  for (const [boardId, ids] of links) {
    for (const id of ids) {
      const list = boardsOf.get(id);
      if (list) list.push(boardId);
      else boardsOf.set(id, [boardId]);
    }
  }
  const needle = normalizeQuery(q);
  const quoted = quotedMDOf(state);
  return state.projects
    .filter((p) => matchesQuery(p, needle))
    .map((p) => toQuotation(p, quoted, quarter, boardsOf.get(p.id) ?? []))
    .sort(
      (a, b) =>
        Number(a.archived) - Number(b.archived) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}
