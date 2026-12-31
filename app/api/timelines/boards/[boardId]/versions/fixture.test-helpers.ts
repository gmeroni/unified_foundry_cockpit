// Shared set-up for the three time machine route tests: people with None,
// View and Edit on Project Planning, and a board with two sessions so it has a
// version. Not a test file itself; vitest picks up only *.test.ts.
//
// TIMES ARE RELATIVE TO THE REAL CLOCK: the routes read versions of the last
// 30 days from `new Date()`, so a fixed date here would age out of the list.

import { backfillPageGrants } from '../../../../../../db/pageAccess.ts';
import type { PgDatabase } from '../../../../../../db/pg.ts';
import type { AppUser } from '../../../../../../db/roles.ts';
import { applyBoardOps, createBoard } from '../../../../../../db/timelinesOps.ts';
import { listVersions } from '../../../../../../db/timelinesVersions.ts';
import type { Access } from '../../../../../../server/auth/access.ts';
import type { TlBoardOp } from '../../../../../../src/domain/timelines.ts';

export const ago = (minutes: number): string =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const user = (sub: string, role: AppUser['role']): AppUser => ({
  sub,
  email: `${sub.slice(6)}@example.test`,
  role,
  createdAt: ago(10_000),
  updatedAt: ago(10_000),
  updatedBy: null,
  lastSeenAt: ago(10_000),
  revokedAt: null,
  emailVerified: false,
});

export const EDITOR = user('auth0|tm-viewer-write', 'viewer');
export const READER = user('auth0|tm-viewer-read', 'viewer');
export const NONE = user('auth0|tm-viewer-none', 'viewer');
export const signedIn = (u: AppUser): Access => ({ status: 'signed-in', user: u });

export async function seedPeople(db: PgDatabase): Promise<void> {
  for (const u of [EDITOR, READER, NONE]) {
    await db.query(
      'INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)',
      [u.sub, u.email, u.role, u.createdAt],
    );
  }
  for (const [u, level] of [
    [EDITOR, 'write'],
    [READER, 'read'],
  ] as const) {
    await db.query(
      `INSERT INTO user_module_permission (sub, module, level, updated_at, updated_by)
       VALUES ($1, 'timelines', $2, $3, NULL)`,
      [u.sub, level, u.createdAt],
    );
  }
  await backfillPageGrants(db);
}

export async function resetBoards(db: PgDatabase): Promise<void> {
  await db.script('DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_board;');
}

let seq = 0;
export const nextOpId = (): string => `op-tm-route-${String(++seq).padStart(6, '0')}`;

async function apply(
  db: PgDatabase,
  boardId: string,
  ops: TlBoardOp[],
  now: string,
): Promise<void> {
  const rev = (
    await db.query<{ rev: number }>('SELECT rev FROM tl_board WHERE id = $1', [boardId])
  )[0]!.rev;
  const out = await applyBoardOps(db, {
    boardId,
    batch: { opId: nextOpId(), baseRev: rev, ops },
    actor: EDITOR.sub,
    canLinkQuotations: true,
    now,
  });
  if (out.status !== 'ok' || out.result.rejected.length > 0) throw new Error(JSON.stringify(out));
}

/**
 * A board with group "Group A" (row id `rowId`, unique across boards) (first session, two hours ago), then renamed to
 * "Group B" an hour later (second session). Returns the board and the version
 * that holds "Group A".
 */
export async function boardWithVersion(
  db: PgDatabase,
  rowId = 'group-tm-1',
): Promise<{ boardId: string; versionId: string }> {
  const created = await createBoard(db, {
    opId: nextOpId(),
    name: 'Harbour Intake',
    from: null,
    actor: EDITOR.sub,
    now: ago(180),
  });
  if (created.status !== 'ok') throw new Error('no board');
  const boardId = created.board.id;
  await apply(
    db,
    boardId,
    [
      {
        kind: 'row.create',
        row: { id: rowId, parentId: null, level: 1, position: 1000, name: 'Group A' },
      },
    ],
    ago(120),
  );
  await apply(
    db,
    boardId,
    [{ kind: 'row.update', id: rowId, fields: { name: { from: 'Group A', to: 'Group B' } } }],
    ago(60),
  );
  const v = (await listVersions(db, boardId, new Date().toISOString())).find((x) => x.rev === 1);
  if (v === undefined) throw new Error('no version');
  return { boardId, versionId: v.id };
}
