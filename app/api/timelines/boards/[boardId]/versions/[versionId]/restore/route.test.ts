// The restore route's WIRING: None and View are refused (403) and nothing is
// written; Edit restores; body validation; 404s; the archived board's 409; and
// idempotency by opId. The restore itself is db/timelinesVersions.test.ts.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { openMemoryDb, type PgDatabase } from '../../../../../../../../db/pg.ts';
import type { Access } from '../../../../../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../../../../../server/auth/auth0.ts';
import { readActivity, readBoardPayload } from '../../../../../../../../db/timelines.ts';
import { SAY } from '../../../../../../../../db/timelinesOps.ts';
import { resetRetentionClock } from '../../../../../../../../server/timelines/retention.ts';
import {
  EDITOR,
  NONE,
  READER,
  boardWithVersion,
  nextOpId,
  resetBoards,
  seedPeople,
  signedIn,
} from '../../fixture.test-helpers.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
  adminStore: async () => (await store()).db,
}));

const { POST } = await import('./route.ts');

const call = (boardId: string, versionId: string, body: unknown) =>
  POST(
    new NextRequest(
      `https://cockpit.test/api/timelines/boards/${boardId}/versions/${versionId}/restore`,
      { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) },
    ),
    { params: Promise.resolve({ boardId, versionId }) },
  );

const groupName = async (boardId: string) =>
  (await readBoardPayload(db, boardId))!.rows.find((r) => r.id === 'group-tm-1')!.name;

let db: PgDatabase;
beforeAll(async () => {
  db = await openMemoryDb();
  await seedPeople(db);
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await resetBoards(db);
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
  resetRetentionClock();
});

describe('POST restore', () => {
  for (const [who, u] of [
    ['no Project Planning access', NONE],
    ['View only', READER],
  ] as const) {
    it(`refuses ${who} with 403 and changes nothing`, async () => {
      const { boardId, versionId } = await boardWithVersion(db);
      access.mockResolvedValue(signedIn(u));
      const res = await call(boardId, versionId, { opId: nextOpId() });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
      expect(await groupName(boardId)).toBe('Group B');
    });
  }

  it('lets Edit restore: the board is back, Activity says so, and the answer offers an undo', async () => {
    const { boardId, versionId } = await boardWithVersion(db);
    access.mockResolvedValue(signedIn(EDITOR));
    const res = await call(boardId, versionId, { opId: nextOpId() });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ applied: 1, refused: [], replayed: false });
    expect(body.undoVersionId).toEqual(expect.any(String));
    expect(await groupName(boardId)).toBe('Group A');
    const latest = (await readActivity(db, boardId)).entries[0]!;
    expect(latest.opId.startsWith('restore-')).toBe(true);
    expect(latest.restoredTo).toEqual(expect.any(String));
  });

  it('answers a retry with the same opId from the ledger, without a second restore', async () => {
    const { boardId, versionId } = await boardWithVersion(db);
    access.mockResolvedValue(signedIn(EDITOR));
    const opId = nextOpId();
    const first = await (await call(boardId, versionId, { opId })).json();
    const second = await (await call(boardId, versionId, { opId })).json();
    expect(second).toEqual({ ...first, replayed: true });
  });

  for (const [what, body] of [
    ['a body that is not JSON', '{'],
    ['no opId', {}],
    ['a malformed opId', { opId: 'x' }],
    ['an unknown field', { opId: 'op-valid-0001', force: true }],
    ['an array', []],
  ] as const) {
    it(`is 400 for ${what}, and changes nothing`, async () => {
      const { boardId, versionId } = await boardWithVersion(db);
      access.mockResolvedValue(signedIn(EDITOR));
      expect((await call(boardId, versionId, body)).status).toBe(400);
      expect(await groupName(boardId)).toBe('Group B');
    });
  }

  it("is 404 for a missing version, another board's version and a missing board", async () => {
    const { boardId, versionId } = await boardWithVersion(db);
    const other = await boardWithVersion(db, 'group-tm-2');
    access.mockResolvedValue(signedIn(EDITOR));
    expect((await call(boardId, 'version-missing-1', { opId: nextOpId() })).status).toBe(404);
    expect((await call(other.boardId, versionId, { opId: nextOpId() })).status).toBe(404);
    expect((await call('board-missing-01', versionId, { opId: nextOpId() })).status).toBe(404);
  });

  it("refuses an archived board with 409 and the applier's sentence", async () => {
    const { boardId, versionId } = await boardWithVersion(db);
    await db.query('UPDATE tl_board SET archived_at = $2 WHERE id = $1', [
      boardId,
      new Date().toISOString(),
    ]);
    access.mockResolvedValue(signedIn(EDITOR));
    const res = await call(boardId, versionId, { opId: nextOpId() });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: SAY.boardArchived });
  });
});
