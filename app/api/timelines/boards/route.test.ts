// The boards route's WIRING: the module gate on both methods, the summaries the
// home list reads, and board creation (blank, duplicate, replay, 404, 400).
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced,
// which leaves the real `timelinesGate`, `moduleLevelOf`, wire parser, engine
// summary and applier in the path. The database is a real PGlite one; names
// are invented.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillPageGrants } from '../../../../db/pageAccess.ts';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../server/auth/auth0.ts';
import type { AppUser } from '../../../../db/roles.ts';
import { openMemoryDb, type PgDatabase } from '../../../../db/pg.ts';
import { applyBoardOps } from '../../../../db/timelinesOps.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
  adminStore: async () => (await store()).db,
}));

const { GET, POST } = await import('./route.ts');

const NOW = '2026-12-18T10:00:00.000Z';

const user = (sub: string, role: AppUser['role']): AppUser => ({
  sub,
  email: null,
  role,
  createdAt: NOW,
  updatedAt: NOW,
  updatedBy: null,
  lastSeenAt: NOW,
  revokedAt: null,
});
const WRITER = user('auth0|tl-writer', 'viewer');
const READER = user('auth0|tl-reader', 'pending');
const NO_GRANT = user('auth0|tl-nogrant', 'viewer');
const signedIn = (u: AppUser): Access => ({ status: 'signed-in', user: u });

let db: PgDatabase;
let seq = 0;
const opId = () => `op-boards-${String(++seq).padStart(6, '0')}`;

beforeAll(async () => {
  db = await openMemoryDb();
  for (const u of [WRITER, READER, NO_GRANT]) {
    await db.query(
      'INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, NULL, $2, $3, $3)',
      [u.sub, u.role, NOW],
    );
  }
  await db.query(
    `INSERT INTO user_module_permission (sub, module, level, updated_at) VALUES
       ($1, 'timelines', 'write', $3), ($2, 'timelines', 'read', $3)`,
    [WRITER.sub, READER.sub, NOW],
  );
  // The old Timelines row, mirrored into page grants the way migration 0012 does.
  await backfillPageGrants(db);
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.script('DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_board;');
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
});

const req = (method: string, body?: unknown) =>
  new NextRequest('https://cockpit.test/api/timelines/boards', {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

describe('the module gate', () => {
  const NO_STORE: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['a session of the wrong method', { status: 'wrong-method' }, 403],
    ['a revoked person', { status: 'revoked', user: WRITER }, 403],
    ['an unreachable store', { status: 'unavailable' }, 503],
  ];
  for (const [who, decision, status] of NO_STORE) {
    it(`GET and POST refuse ${who} with ${status}, never opening the store`, async () => {
      access.mockResolvedValue(decision);
      const got = await GET(req('GET'));
      const posted = await POST(req('POST', { opId: opId(), name: 'Harbour Intake' }));
      for (const res of [got, posted]) {
        expect(res.status).toBe(status);
        expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
        expect(res.headers.get('Cache-Control')).toBe('no-store');
      }
      expect(store).not.toHaveBeenCalled();
    });
  }

  it('refuses a signed-in person without a grant 403 on both methods', async () => {
    access.mockResolvedValue(signedIn(NO_GRANT));
    expect((await GET(req('GET'))).status).toBe(403);
    expect((await POST(req('POST', { opId: opId(), name: 'Harbour Intake' }))).status).toBe(403);
    expect(await db.query('SELECT id FROM tl_board')).toEqual([]);
  });

  it('lets a reader GET and refuses their POST 403', async () => {
    access.mockResolvedValue(signedIn(READER));
    const got = await GET(req('GET'));
    expect(got.status).toBe(200);
    expect(await got.json()).toEqual({ boards: [] });
    expect((await POST(req('POST', { opId: opId(), name: 'Harbour Intake' }))).status).toBe(403);
    expect(await db.query('SELECT id FROM tl_board')).toEqual([]);
  });
});

describe('as a writer', () => {
  beforeEach(() => access.mockResolvedValue(signedIn(WRITER)));

  it('creates a board 201, replays it 200, and lists it with its summary', async () => {
    const body = { opId: 'op-create-0001', name: '  Harbour Intake  ' };
    const created = await POST(req('POST', body));
    expect(created.status).toBe(201);
    const { board } = await created.json();
    expect(board).toMatchObject({ name: 'Harbour Intake', rev: 0, dependencyMode: 'flexible' });
    const again = await POST(req('POST', body));
    expect(again.status).toBe(200);
    expect((await again.json()).board.id).toBe(board.id);

    const applied = await applyBoardOps(db, {
      boardId: board.id,
      batch: {
        opId: opId(),
        baseRev: 0,
        ops: [
          { kind: 'row.create', row: { id: 'group-0001', parentId: null, level: 1, position: 1 } },
          {
            kind: 'row.create',
            row: {
              id: 'item-00001',
              parentId: 'group-0001',
              level: 2,
              position: 1,
              start: '2026-01-05',
              end: '2026-01-09',
              pct: 50,
            },
          },
          {
            kind: 'row.create',
            row: {
              id: 'item-00002',
              parentId: 'group-0001',
              level: 2,
              position: 2,
              status: 'done',
              pct: 100,
            },
          },
          { kind: 'link.add', projectId: 'prj-01' },
        ],
      },
      actor: WRITER.sub,
      canLinkQuotations: true,
      now: NOW,
    });
    expect(applied.status).toBe('ok');

    const list = await (await GET(req('GET'))).json();
    expect(list.boards).toHaveLength(1);
    expect(list.boards[0]).toMatchObject({
      id: board.id,
      name: 'Harbour Intake',
      start: '2026-01-05',
      end: '2026-01-09',
      pct: 75,
      leafCount: 2,
      doneCount: 1,
      overdueCount: 1,
      status: 'late',
      archived: false,
      quotationIds: ['prj-01'],
      rev: 1,
    });
  });

  it('duplicates a board and answers 404 for a missing source', async () => {
    const { board } = await (
      await POST(req('POST', { opId: opId(), name: 'Harbour Intake' }))
    ).json();
    const copy = await POST(
      req('POST', {
        opId: opId(),
        name: 'Harbour Intake',
        from: { boardId: board.id, withRows: true },
      }),
    );
    expect(copy.status).toBe(201);
    expect((await copy.json()).board.name).toBe('Harbour Intake (copy)');
    const missing = await POST(
      req('POST', { opId: opId(), name: 'X', from: { boardId: 'missing-board', withRows: true } }),
    );
    expect(missing.status).toBe(404);
  });

  it('duplicates with reset (rows blank) and refuses a malformed reset 400', async () => {
    const { board } = await (
      await POST(req('POST', { opId: opId(), name: 'Harbour Intake' }))
    ).json();
    const reset = { dates: true, owners: true, progress: true };
    const copy = await POST(
      req('POST', {
        opId: opId(),
        name: 'Template',
        from: { boardId: board.id, withRows: true, reset },
      }),
    );
    expect(copy.status).toBe(201);
    const bad = await POST(
      req('POST', {
        opId: opId(),
        name: 'Template 2',
        from: { boardId: board.id, withRows: true, reset: { dates: 'yes' } },
      }),
    );
    expect(bad.status).toBe(400);
  });

  it('refuses a malformed body 400 with paths and no values', async () => {
    const res = await POST(req('POST', { opId: 'SECRET', name: '' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.details).toEqual(expect.arrayContaining([expect.stringContaining('opId')]));
    expect(JSON.stringify(body)).not.toContain('SECRET');
  });
});
