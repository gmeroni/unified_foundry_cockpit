// The board route's WIRING: the module gate, the id check and the payload a
// board tab loads -- live rows only, with their links and baseline names.
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced,
// which leaves the real `timelinesGate`, `moduleLevelOf` and handler in the
// path. The database behind it is a real PGlite one; names are invented.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillPageGrants } from '../../../../../db/pageAccess.ts';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../../server/auth/auth0.ts';
import type { AppUser } from '../../../../../db/roles.ts';
import { openMemoryDb, type PgDatabase } from '../../../../../db/pg.ts';

import { createBoard, applyBoardOps } from '../../../../../db/timelinesOps.ts';
import type { TlBoardOp, TlRow } from '../../../../../src/domain/timelines.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
  adminStore: async () => (await store()).db,
}));

const { GET } = await import('./route.ts');

const NOW = '2026-12-18T10:00:00.000Z';
const ACTOR = 'auth0|reader';
let opSeq = 0;
const nextOpId = () => `op-route-${String(++opSeq).padStart(6, '0')}`;

async function newBoard(name = 'Harbour Intake'): Promise<string> {
  const out = await createBoard(db, {
    opId: nextOpId(),
    name,
    from: null,
    actor: ACTOR,
    now: NOW,
  });
  if (out.status !== 'ok') throw new Error('board not created');
  return out.board.id;
}

async function apply(boardId: string, ops: TlBoardOp[], actor: string = ACTOR): Promise<void> {
  const rows = await db.query<{ rev: number }>('SELECT rev FROM tl_board WHERE id = $1', [boardId]);
  const out = await applyBoardOps(db, {
    boardId,
    batch: { opId: nextOpId(), baseRev: rows[0]!.rev, ops },
    actor,
    canLinkQuotations: false,
    now: NOW,
  });
  if (out.status !== 'ok' || out.result.rejected.length > 0) {
    throw new Error(`ops not applied: ${JSON.stringify(out)}`);
  }
}

const group = (id: string, position = 1000, extra: Partial<TlRow> = {}): TlBoardOp => ({
  kind: 'row.create',
  row: { id, parentId: null, level: 1, position, name: `Group ${id}`, ...extra },
});
const item = (id: string, parentId: string, extra: Partial<TlRow> = {}): TlBoardOp => ({
  kind: 'row.create',
  row: { id, parentId, level: 2, position: 1000, name: `Item ${id}`, ...extra },
});

const call = (boardId = 'board-gate-0001') =>
  GET(new NextRequest(`https://cockpit.test/api/timelines/boards/${boardId}`), {
    params: Promise.resolve({ boardId }),
  });

async function okCall(): Promise<Response> {
  return call(await newBoard());
}

const ADMIN: AppUser = {
  sub: 'auth0|admin',
  email: 'admin@example.test',
  role: 'admin',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: null,
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  revokedAt: null,
};
const person = (sub: string, role: AppUser['role']): AppUser => ({
  ...ADMIN,
  sub,
  email: `${sub.split('|')[1]}@example.test`,
  role,
});
const READER = person('auth0|reader', 'viewer');
const PENDING_READER = person('auth0|pending-reader', 'pending');
const VIEWER_NONE = person('auth0|viewer-none', 'viewer');
const PENDING_NONE = person('auth0|pending-none', 'pending');

let db: PgDatabase;
beforeAll(async () => {
  db = await openMemoryDb();
  for (const [u, grant] of [
    [READER, true],
    [PENDING_READER, true],
    [VIEWER_NONE, false],
    [PENDING_NONE, false],
  ] as const) {
    await db.query(
      'INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)',
      [u.sub, u.email, u.role, '2026-01-01T00:00:00.000Z'],
    );
    if (grant) {
      await db.query(
        `INSERT INTO user_module_permission (sub, module, level, updated_at, updated_by)
         VALUES ($1, 'timelines', 'read', $2, NULL)`,
        [u.sub, '2026-01-01T00:00:00.000Z'],
      );
      // The old Timelines row, mirrored into page grants the way migration 0012 does.
      await backfillPageGrants(db);
    }
  }
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.script(`
    DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_board;
    DELETE FROM tl_person; DELETE FROM tl_area; DELETE FROM tl_budget_group;
    UPDATE tl_workspace SET rev = 0, timezone = 'Europe/Rome', ado_base_url = NULL, ado_iteration_pattern = NULL;
  `);
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
});

describe('the module gate refuses before anything is read', () => {
  const REFUSED: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['a wrong-method sign-in', { status: 'wrong-method' }, 403],
    ['a revoked user', { status: 'revoked', user: READER }, 403],
    ['an unreachable store', { status: 'unavailable' }, 503],
  ];
  for (const [who, decision, status] of REFUSED) {
    it(`refuses ${who} with ${status}, store untouched`, async () => {
      access.mockResolvedValue(decision);
      const res = await call();
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      if (status === 503) expect(res.headers.get('Retry-After')).not.toBeNull();
      expect(store).not.toHaveBeenCalled();
    });
  }

  for (const [who, user] of [
    ['a pending user without a grant', PENDING_NONE],
    ['a viewer without a grant', VIEWER_NONE],
  ] as const) {
    it(`refuses ${who} with 403`, async () => {
      access.mockResolvedValue({ status: 'signed-in', user });
      const res = await call();
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    });
  }

  it('lets a pending user with a read grant in: module access needs no cockpit role', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: PENDING_READER });
    const res = await okCall();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('GET a board', () => {
  it('returns the live rows, deps and baseline names, and the rev to poll from', async () => {
    const id = await newBoard();
    await apply(id, [
      group('group-g1'),
      item('item-aaa', 'group-g1'),
      item('item-bbb', 'group-g1'),
      item('item-ccc', 'group-g1'),
      {
        kind: 'dep.create',
        dep: { id: 'dep-000001', predId: 'item-aaa', succId: 'item-bbb', type: 'FS', lagDays: 0 },
      },
      { kind: 'baseline.create', id: 'baseline-1', name: 'Kick-off' },
      { kind: 'row.delete', id: 'item-ccc' },
    ]);
    access.mockResolvedValue({ status: 'signed-in', user: READER });
    const res = await call(id);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual([
      'baselines',
      'board',
      'deps',
      'links',
      'rev',
      'rows',
    ]);
    expect(body.board).toMatchObject({ id, name: 'Harbour Intake' });
    expect(body.rows.map((r: TlRow) => r.id).sort()).toEqual(['group-g1', 'item-aaa', 'item-bbb']);
    expect(body.deps).toEqual([
      expect.objectContaining({ id: 'dep-000001', predId: 'item-aaa', succId: 'item-bbb' }),
    ]);
    expect(body.baselines).toEqual([
      expect.objectContaining({ id: 'baseline-1', name: 'Kick-off' }),
    ]);
    expect(body.links).toEqual([]);
    expect(body.rev).toBe(body.board.rev);
    expect(body.rev).toBeGreaterThan(0);
  });

  it('answers an admin without a stored grant', async () => {
    const id = await newBoard('Dockside Fit-out');
    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    const res = await call(id);
    expect(res.status).toBe(200);
    expect((await res.json()).board.name).toBe('Dockside Fit-out');
  });
});

describe('a board that cannot be shown', () => {
  beforeEach(() => {
    access.mockResolvedValue({ status: 'signed-in', user: READER });
  });

  it('is 404 for an id no board has', async () => {
    const res = await call('board-missing-1');
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('is 404 for a soft-deleted board', async () => {
    const id = await newBoard();
    await apply(id, [{ kind: 'board.delete' }]);
    expect((await call(id)).status).toBe(404);
  });

  it('is 404 for an id not shaped like one, without querying', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    const res = await call('x');
    expect(res.status).toBe(404);
    expect(store).not.toHaveBeenCalled();
  });
});
