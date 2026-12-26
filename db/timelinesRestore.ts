// Time machine restore (RQ-0004): put a board back to one of its versions.
// Versions, the session rule and the diff are db/timelinesVersions.ts.
//
// ONE TRANSACTION, THE BOARD'S OWN LOCK, ONE ORDINARY BATCH. The restore takes
// the board row FOR UPDATE, reads the version and the live board, diffs them
// into board ops and runs those through db/timelinesOps.ts runBoardBatch at
// baseRev = the current rev. So the restore is one rev bump, every change is in
// tl_change (other tabs follow it through the feed; their pending edits that
// now clash get the usual conflict answer), Activity shows it, and every rule
// of the applier still holds. What the applier refuses -- a person who has left
// the people list, a quotation link without cockpit access -- comes back as a
// list of refusals with the applier's own sentences.
//
// A RESTORE CAN BE UNDONE. It always takes a version first (reason 'restore'),
// whose id it returns: restoring that version puts the board back as it was
// just before the restore.
//
// IDEMPOTENT BY THE CLIENT'S opId. The batch id is `restore-<versionId>.<opId>`:
// a retried request gets the stored answer (`replayed: true`), while restoring
// the same version again later, with a new opId, is a new restore. (An id of
// just `restore-<versionId>` would make that second restore a silent replay.)
// The `.` cannot occur in a version id or a client id (both [A-Za-z0-9_-]).
//
// PORTABLE UNDER BARE NODE: relative `.ts` imports, no enums, no parameter
// properties, no `@/` aliases.

import type { PgConnection, PgDatabase } from './pg.ts';
import type {
  DbTlBoard,
  DbTlBoardQuotation,
  DbTlDependency,
  DbTlOp,
  DbTlRow,
} from './rows.generated.ts';
import { boardFromDb, depFromDb, linkFromDb, rowFromDb } from './timelines.ts';
import { isSqlClientError, runBoardBatch } from './timelinesOps.ts';
import {
  capturePayload,
  describeOp,
  diffToOps,
  readVersion,
  type DiffCurrent,
} from './timelinesVersions.ts';
import type { TlRestoreResult } from '../src/domain/timelines.ts';

/** Every change a restore writes carries an opId with this prefix (Activity collapses them). */
export const RESTORE_OP_PREFIX = 'restore-';

export const restoreOpId = (versionId: string, opId: string): string =>
  `${RESTORE_OP_PREFIX}${versionId}.${opId}`;

const SAY_CONFLICT =
  'Someone changed this at the same moment. It was left as it is; open the time machine again to see the board now.';

export interface RestoreInput {
  boardId: string;
  versionId: string;
  /** The client's id for this request; a retry with the same id is answered, not re-applied. */
  opId: string;
  actor: string | null;
  /** Timelines write AND cockpit role at least viewer, as for the ops route. */
  canLinkQuotations: boolean;
  now: string;
}

export type RestoreOutcome =
  | { status: 'ok'; result: TlRestoreResult }
  /** The board is missing or deleted, or the version is missing, older than 30 days or another board's. */
  | { status: 'not-found' }
  | { status: 'archived' }
  | { status: 'op-id-reused' };

async function loadCurrent(tx: PgConnection, board: DbTlBoard): Promise<DiffCurrent> {
  const rows = await tx.query<DbTlRow>('SELECT * FROM tl_row WHERE board_id = $1', [board.id]);
  const deps = await tx.query<DbTlDependency>('SELECT * FROM tl_dependency WHERE board_id = $1', [
    board.id,
  ]);
  const links = await tx.query<DbTlBoardQuotation>(
    'SELECT * FROM tl_board_quotation WHERE board_id = $1 ORDER BY position, project_id',
    [board.id],
  );
  const all = rows.map(rowFromDb);
  const live = capturePayload({
    board: boardFromDb(board),
    rows: all,
    deps: deps.map(depFromDb),
    links: links.map(linkFromDb),
  });
  return { board: live.board, rows: all, deps: deps.map(depFromDb), links: live.links };
}

async function runRestore(
  tx: PgConnection,
  input: RestoreInput,
  careful: boolean,
): Promise<RestoreOutcome> {
  const batchOpId = restoreOpId(input.versionId, input.opId);
  const locked = await tx.query<DbTlBoard>('SELECT * FROM tl_board WHERE id = $1 FOR UPDATE', [
    input.boardId,
  ]);
  const board = locked[0];
  if (board === undefined || board.deleted_at !== null) return { status: 'not-found' };
  const prior = await tx.query<DbTlOp>('SELECT * FROM tl_op WHERE op_id = $1', [batchOpId]);
  if (prior[0] !== undefined) {
    if (prior[0].scope !== 'board' || prior[0].scope_id !== input.boardId) {
      return { status: 'op-id-reused' };
    }
    const raw = prior[0].result;
    const stored = (typeof raw === 'string' ? JSON.parse(raw) : raw) as TlRestoreResult;
    return { status: 'ok', result: { ...stored, replayed: true } };
  }
  if (board.archived_at !== null) return { status: 'archived' };
  const version = await readVersion(tx, input.boardId, input.versionId, input.now);
  if (version === null) return { status: 'not-found' };

  const current = await loadCurrent(tx, board);
  const ops = diffToOps(current, version.payload);
  const run = await runBoardBatch(
    tx,
    {
      boardId: input.boardId,
      batch: { opId: batchOpId, baseRev: board.rev, ops },
      actor: input.actor,
      canLinkQuotations: input.canLinkQuotations,
      now: input.now,
    },
    careful,
    {
      forceVersion: 'restore',
      restoredTo: version.meta.takenAt,
      restoredToId: version.meta.id,
      recordsOwnAnswer: true,
    },
  );
  if (run.outcome.status !== 'ok') return { status: 'not-found' };
  const r = run.outcome.result;
  const refused = [
    ...r.rejected.map((x) => ({ i: x.opIndex, reason: x.reason })),
    ...r.conflicts
      .filter((c) => !r.applied.includes(c.opIndex))
      .map((c) => ({ i: c.opIndex, reason: SAY_CONFLICT })),
  ]
    .sort((a, b) => a.i - b.i)
    .map((x) => ({ what: describeOp(ops[x.i]!, current, version.payload), reason: x.reason }));
  const result: TlRestoreResult = {
    rev: r.rev,
    applied: r.applied.length,
    refused,
    undoVersionId: run.versionId,
    replayed: false,
  };
  await tx.query(
    'INSERT INTO tl_op (op_id, scope, scope_id, applied_at, result) VALUES ($1, $2, $3, $4, $5::jsonb)',
    [batchOpId, 'board', input.boardId, input.now, JSON.stringify(result)],
  );
  return { status: 'ok', result };
}

/**
 * Restore a board to one of its versions. Never throws for a request-shaped
 * problem; a constraint error re-runs the whole restore in CAREFUL mode, as
 * applyBoardOps does, so only the op that broke a rule is refused.
 */
export async function restoreBoardVersion(
  db: PgDatabase,
  input: RestoreInput,
): Promise<RestoreOutcome> {
  try {
    return await db.transact((tx) => runRestore(tx, input, false));
  } catch (e) {
    if (!isSqlClientError(e)) throw e;
    return db.transact((tx) => runRestore(tx, input, true));
  }
}
