// /api/timelines/boards/:boardId/commercial: the refusal matrix (plan D12), the
// 404, and a real payload. Timelines read AND cockpit viewer are both required.
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced, the
// real `moduleLevelOf`, `requireModuleAndCockpit` and handler stay in the path,
// on a real PGlite database with real module-grant rows.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillPageGrants } from '../../../../../../db/pageAccess.ts';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../../../server/auth/access.ts';
import type { AppUser } from '../../../../../../db/roles.ts';
import { setModuleLevel, type ModuleLevel } from '../../../../../../db/modules.ts';
import { openMemoryDb, type PgDatabase } from '../../../../../../db/pg.ts';
import { writeSnapshot } from '../../../../../../db/snapshot.ts';
import { insertSourceImport } from '../../../../../../db/sources.ts';
import { seedState } from '../../../../../../src/state/seed.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
}));

const { GET } = await import('./route.ts');

const user = (sub: string, role: AppUser['role']): AppUser => ({
  sub,
  email: `${sub.split('|')[1]}@example.test`,
  role,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: null,
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  revokedAt: null,
});
const PENDING = user('auth0|pending', 'pending');
const VIEWER = user('auth0|viewer', 'viewer');
const ADMIN = user('auth0|admin', 'admin');

const call = (boardId = 'bd-1') =>
  GET(new NextRequest(`https://cockpit.test/api/timelines/boards/${boardId}/commercial`), {
    params: Promise.resolve({ boardId }),
  });

let db: PgDatabase;
const grant = async (u: AppUser, level: ModuleLevel) => {
  await setModuleLevel(db, u.sub, 'timelines', level, 'test');
  // Mirrored into page grants the way migration 0012 does.
  await backfillPageGrants(db);
};

beforeAll(async () => {
  db = await openMemoryDb();
  await db.transact((tx) => writeSnapshot(tx, seedState(), 1));
  for (const u of [PENDING, VIEWER, ADMIN]) {
    await db.query(
      `INSERT INTO app_user (sub, email, role, created_at, updated_at, last_seen_at)
       VALUES ($1, $2, $3, $4, $4, $4)`,
      [u.sub, u.email, u.role, u.createdAt],
    );
  }
  const at = '2026-12-01T00:00:00.000Z';
  await db.query(
    `INSERT INTO tl_board (id, name, position, planned_md_tenths, created_at, updated_at)
     VALUES ('bd-1', 'Atlas rollout', 1, 100, $1, $1)`,
    [at],
  );
  await db.query(
    `INSERT INTO tl_row (id, board_id, level, position, num, name, status, effort_tenths, pct, ado_id, created_at, updated_at)
     VALUES ('r1', 'bd-1', 1, 1000, 1, 'Build', 'in-progress', 60, 50, 77, $1, $1)`,
    [at],
  );
  await db.query(
    `INSERT INTO tl_board_quotation (board_id, project_id, position, linked_at)
     VALUES ('bd-1', 'prj-01', 1, $1)`,
    [at],
  );
  await insertSourceImport(
    db,
    {
      kind: 'devops',
      sourceLabel: 'x.csv',
      payload: {
        kind: 'devops',
        columns: [],
        items: [
          {
            id: '77',
            type: 'User Story',
            title: 'Build it',
            effort: 3,
            state: 'Active',
            parent: null,
            tags: ['ATLAS CONSOLIDATION'],
            closedDate: null,
            activatedDate: null,
          },
        ],
      },
    },
    { importedBy: null, importedAt: '2026-12-10T09:00:00.000Z' },
  );
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.query('DELETE FROM user_module_permission');
  await db.query('DELETE FROM user_page_access');
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
});

describe('GET /api/timelines/boards/:boardId/commercial: who may', () => {
  it('refuses no session (401) and an unreachable store (503)', async () => {
    access.mockResolvedValue({ status: 'anonymous' });
    expect((await call()).status).toBe(401);
    access.mockResolvedValue({ status: 'unavailable' });
    expect((await call()).status).toBe(503);
  });

  it('refuses a Timelines-only person (pending + read, pending + write) with 403', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: PENDING });
    for (const level of ['read', 'write'] as const) {
      await grant(PENDING, level);
      const res = await call();
      expect(res.status).toBe(403);
      expect(JSON.stringify(await res.json())).not.toMatch(/Atlas|quotedMd/);
    }
  });

  it('refuses a viewer without a Timelines grant, and one with none stored', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
    expect((await call()).status).toBe(403);
    await grant(VIEWER, 'none');
    expect((await call()).status).toBe(403);
  });

  it('answers a viewer with read, and a viewer with write, no-store', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
    for (const level of ['read', 'write'] as const) {
      await grant(VIEWER, level);
      const res = await call();
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('answers an admin with no stored grant', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    expect((await call()).status).toBe(200);
  });

  it('checks the guard before the board: a refused caller gets 403 even for an unknown board', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: PENDING });
    expect((await call('no-such-board')).status).toBe(403);
  });
});

describe('GET /api/timelines/boards/:boardId/commercial: the payload', () => {
  beforeEach(async () => {
    await grant(VIEWER, 'read');
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
  });

  it('is the TlCommercial for the board', async () => {
    const body = await (await call()).json();
    expect(body.quotations).toHaveLength(1);
    expect(body.quotations[0]).toMatchObject({
      id: 'prj-01',
      name: 'Atlas Consolidation',
      missing: false,
    });
    expect(body.burn).toMatchObject({ asOf: '2026-12-10', inFlightMd: 3, burnedMd: 0 });
    expect(body.plan).toMatchObject({ plannedMd: 6, earnedMd: 3, boardPlannedMd: 10 });
    expect(body.devops).toEqual({
      r1: { state: 'Active', effortMd: 3, closedDate: null, done: false },
    });
  });

  it('is 404 for a board that does not exist', async () => {
    const res = await call('no-such-board');
    expect(res.status).toBe(404);
  });

  it('is a redacted 500 with a reference when the database fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.mockResolvedValueOnce({ db }); // the grant read
    store.mockRejectedValueOnce(new Error('connection string postgres://secret'));
    const res = await call();
    spy.mockRestore();
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).toContain('reference');
    expect(text).not.toContain('secret');
  });
});
