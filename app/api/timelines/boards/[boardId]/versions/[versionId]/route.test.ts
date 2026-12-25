// The version summary route's WIRING: the gate, the 404s (missing, malformed,
// another board's) and the summary against the live board.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { openMemoryDb, type PgDatabase } from '../../../../../../../db/pg.ts';
import type { Access } from '../../../../../../../server/auth/access.ts';
import { NOT_FOUND_VERSION } from '../../../../../../../db/timelinesVersions.ts';
import {
  NONE,
  READER,
  boardWithVersion,
  resetBoards,
  seedPeople,
  signedIn,
} from '../fixture.test-helpers.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
  adminStore: async () => (await store()).db,
}));

const { GET } = await import('./route.ts');

const call = (boardId: string, versionId: string) =>
  GET(
    new NextRequest(`https://cockpit.test/api/timelines/boards/${boardId}/versions/${versionId}`),
    { params: Promise.resolve({ boardId, versionId }) },
  );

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
});

describe('GET version summary', () => {
  it('refuses a person with no Project Planning access', async () => {
    access.mockResolvedValue(signedIn(NONE));
    expect((await call('board-none-0001', 'version-none-01')).status).toBe(403);
  });

  it('tells View what restoring would change', async () => {
    access.mockResolvedValue(signedIn(READER));
    const { boardId, versionId } = await boardWithVersion(db);
    const res = await call(boardId, versionId);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.version.id).toBe(versionId);
    expect(body.rows).toEqual({
      added: [],
      removed: [],
      changed: [{ id: 'group-tm-1', num: 1, name: 'Group A' }],
    });
    expect(body.boardFields).toEqual([]);
  });

  it("returns the version's rows", async () => {
    access.mockResolvedValue(signedIn(READER));
    const { boardId, versionId } = await boardWithVersion(db);
    const body = await (await call(boardId, versionId)).json();
    expect(body.rowDates).toEqual([
      expect.objectContaining({ rowId: 'group-tm-1', start: null, end: null }),
    ]);
  });

  it("is 404 for a missing, malformed or another board's version, and a missing board", async () => {
    access.mockResolvedValue(signedIn(READER));
    const { boardId, versionId } = await boardWithVersion(db);
    const other = await boardWithVersion(db, 'group-tm-2');
    for (const [b, v] of [
      [boardId, 'version-missing-1'],
      [boardId, 'x'],
      [other.boardId, versionId],
    ]) {
      const res = await call(b!, v!);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: NOT_FOUND_VERSION });
    }
    expect((await call('board-missing-01', versionId)).status).toBe(404);
  });
});
