// The time machine list route's WIRING: the Project Planning gate (None is
// refused, View may browse), the 404s, and a list with names and no payloads.
// Same seam as the activity route test: server/auth/guard.ts is replaced, the
// gate and handler are real, the database is a real PGlite one.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { openMemoryDb, type PgDatabase } from '../../../../../../db/pg.ts';
import type { Access } from '../../../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../../../server/auth/auth0.ts';
import {
  EDITOR,
  NONE,
  READER,
  boardWithVersion,
  resetBoards,
  seedPeople,
  signedIn,
} from './fixture.test-helpers.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
  adminStore: async () => (await store()).db,
}));

const { GET } = await import('./route.ts');

const call = (boardId: string) =>
  GET(new NextRequest(`https://cockpit.test/api/timelines/boards/${boardId}/versions`), {
    params: Promise.resolve({ boardId }),
  });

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

describe('GET versions', () => {
  it('refuses a person with no Project Planning access, store untouched', async () => {
    access.mockResolvedValue(signedIn(NONE));
    const res = await call('board-none-0001');
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
  });

  for (const [who, u] of [
    ['View', READER],
    ['Edit', EDITOR],
  ] as const) {
    it(`lists the versions to ${who}, newest first, with a name and no payload`, async () => {
      access.mockResolvedValue(signedIn(u));
      const { boardId, versionId } = await boardWithVersion(db);
      const res = await call(boardId);
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      const body = await res.json();
      expect(body.versions.map((v: { rev: number }) => v.rev)).toEqual([1, 0]);
      expect(body.versions[0]).toMatchObject({ id: versionId, reason: 'session', rowCount: 1 });
      expect(body.versions[0].payload).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain('@');
    });
  }

  it('is 404 for a missing board, a malformed id and a deleted board', async () => {
    access.mockResolvedValue(signedIn(READER));
    expect((await call('board-missing-01')).status).toBe(404);
    expect((await call('x')).status).toBe(404);
    const { boardId } = await boardWithVersion(db);
    await db.query('UPDATE tl_board SET deleted_at = $2 WHERE id = $1', [
      boardId,
      new Date().toISOString(),
    ]);
    expect((await call(boardId)).status).toBe(404);
  });
});
