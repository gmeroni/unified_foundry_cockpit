// The board ops route's WIRING: the module gate before the body, the 1 MB cap,
// the wire parser's 400, the cockpit check on quotation links, idempotent
// replays and the 404 -- the parts db/timelinesOps.test.ts cannot see.
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced,
// which leaves the real `timelinesGate`, `moduleLevelOf`, wire parser and
// applier in the path. The database is a real PGlite one; names are invented.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillPageGrants } from '../../../../../../db/pageAccess.ts';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../../../server/auth/auth0.ts';
import type { AppUser } from '../../../../../../db/roles.ts';
import { openMemoryDb, type PgDatabase } from '../../../../../../db/pg.ts';
import { SAY, createBoard } from '../../../../../../db/timelinesOps.ts';
import { resetRetentionClock } from '../../../../../../server/timelines/retention.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
  adminStore: async () => (await store()).db,
}));

const { POST } = await import('./route.ts');

const NOW = '2026-12-18T10:00:00.000Z';
const CAP = 1024 * 1024;
/** Answered op batches (createBoard also writes a tl_op row, without `applied`). */
const BATCHES = "SELECT op_id FROM tl_op WHERE result ? 'applied'";

const user = (sub: string, role: AppUser['role']): AppUser => ({
  sub,
  email: `${sub.slice(6)}@example.test`,
  role,
  createdAt: NOW,
  updatedAt: NOW,
  updatedBy: null,
  lastSeenAt: NOW,
  revokedAt: null,
});

const ADMIN = user('auth0|tl-admin', 'admin');
const VIEWER_WRITE = user('auth0|tl-viewer-write', 'viewer');
const PENDING_WRITE = user('auth0|tl-pending-write', 'pending');
const VIEWER_READ = user('auth0|tl-viewer-read', 'viewer');
const EDITOR_NONE = user('auth0|tl-editor-none', 'editor');
const PENDING_NONE = user('auth0|tl-pending-none', 'pending');
const signedIn = (u: AppUser): Access => ({ status: 'signed-in', user: u });

let db: PgDatabase;
let boardId: string;
let seq = 0;
const opId = () => `op-route-${String(++seq).padStart(6, '0')}`;

beforeAll(async () => {
  db = await openMemoryDb();
  for (const u of [ADMIN, VIEWER_WRITE, PENDING_WRITE, VIEWER_READ, EDITOR_NONE, PENDING_NONE]) {
    await db.query(
      'INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)',
      [u.sub, u.email, u.role, NOW],
    );
  }
  for (const [u, level] of [
    [VIEWER_WRITE, 'write'],
    [PENDING_WRITE, 'write'],
    [VIEWER_READ, 'read'],
  ] as const) {
    await db.query(
      `INSERT INTO user_module_permission (sub, module, level, updated_at, updated_by)
       VALUES ($1, 'timelines', $2, $3, NULL)`,
      [u.sub, level, NOW],
    );
    // The old Timelines row, mirrored into page grants the way migration 0012 does.
    await backfillPageGrants(db);
  }
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.script('DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_board;');
  const created = await createBoard(db, {
    opId: opId(),
    name: 'Harbour Intake',
    from: null,
    actor: null,
    now: NOW,
  });
  if (created.status !== 'ok') throw new Error('no board');
  boardId = created.board.id;
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
  resetRetentionClock();
});

const batch = (ops: unknown[], id = opId()) => JSON.stringify({ opId: id, baseRev: 0, ops });
const GROUP = {
  kind: 'row.create',
  row: { id: 'group-0001', parentId: null, level: 1, position: 1000, name: 'Build' },
};

const post = (body: BodyInit | null, id = boardId, headers: Record<string, string> = {}) =>
  POST(
    new NextRequest(`https://cockpit.test/api/timelines/boards/${id}/ops`, {
      method: 'POST',
      ...(body === null ? {} : { body }),
      headers,
    }),
    { params: Promise.resolve({ boardId: id }) },
  );

describe('the module gate comes before the body', () => {
  const NO_STORE: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['a session of the wrong method', { status: 'wrong-method' }, 403],
    ['a revoked person', { status: 'revoked', user: VIEWER_WRITE }, 403],
    ['an unreachable store', { status: 'unavailable' }, 503],
  ];
  for (const [who, decision, status] of NO_STORE) {
    it(`refuses ${who} with ${status} and never opens the store`, async () => {
      access.mockResolvedValue(decision);
      const res = await post(batch([GROUP]));
      expect(res.status).toBe(status);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
      if (status === 503) expect(res.headers.get('Retry-After')).toBe('2');
      expect(store).not.toHaveBeenCalled();
    });
  }

  const NO_GRANT: Array<[string, AppUser]> = [
    ['a pending person without a grant', PENDING_NONE],
    ['a cockpit editor without a grant', EDITOR_NONE],
    ['a reader', VIEWER_READ],
  ];
  for (const [who, u] of NO_GRANT) {
    it(`refuses ${who} with 403 and writes nothing`, async () => {
      access.mockResolvedValue(signedIn(u));
      const res = await post(batch([GROUP]));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
      expect(await db.query(BATCHES)).toEqual([]);
    });
  }
});

describe('POST as a writer', () => {
  beforeEach(() => access.mockResolvedValue(signedIn(VIEWER_WRITE)));

  it('applies a batch, records the actor and answers the result', async () => {
    const res = await post(batch([GROUP]));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const result = await res.json();
    expect(result).toMatchObject({ rev: 1, applied: [0], rejected: [], replayed: false });
    expect(result.assigned).toEqual([{ opIndex: 0, rowId: 'group-0001', num: 1 }]);
    const changes = await db.query<{ actor: string }>('SELECT actor FROM tl_change');
    expect(changes).toEqual([{ actor: VIEWER_WRITE.sub }]);
  });

  it('answers a retried batch with the stored result and no second application', async () => {
    const body = batch([GROUP], 'op-retry-000001');
    const first = await (await post(body)).json();
    const again = await (await post(body)).json();
    expect(again).toEqual({ ...first, replayed: true });
    expect(await db.query('SELECT id FROM tl_row')).toHaveLength(1);
  });

  it('lets a pending person with a write grant edit, but not link quotations', async () => {
    access.mockResolvedValue(signedIn(PENDING_WRITE));
    const res = await post(batch([GROUP, { kind: 'link.add', projectId: 'prj-01' }]));
    expect(res.status).toBe(200);
    const result = await res.json();
    expect(result.applied).toEqual([0]);
    expect(result.rejected).toEqual([{ opIndex: 1, reason: SAY.linkNeedsCockpit }]);
    expect(await db.query('SELECT * FROM tl_board_quotation')).toEqual([]);
  });

  it('lets a cockpit viewer with a write grant link a quotation', async () => {
    const result = await (await post(batch([{ kind: 'link.add', projectId: 'prj-01' }]))).json();
    expect(result.applied).toEqual([0]);
    expect(await db.query('SELECT project_id FROM tl_board_quotation')).toEqual([
      { project_id: 'prj-01' },
    ]);
  });

  it('lets an admin write without any grant row', async () => {
    access.mockResolvedValue(signedIn(ADMIN));
    expect((await post(batch([GROUP]))).status).toBe(200);
  });

  it('refuses a malformed batch 400 with paths and never the value', async () => {
    const res = await post(
      batch([{ kind: 'row.update', id: 'group-0001', fields: { pct: { from: 0, to: 'SECRET' } } }]),
    );
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain('ops[0].fields.pct.to');
    expect(text).not.toContain('SECRET');
    expect(await db.query(BATCHES)).toEqual([]);
  });

  it('refuses a body that is not JSON 400 without quoting it', async () => {
    const res = await post('{"opId": SECRET-FRAGMENT');
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('SECRET-FRAGMENT');
  });

  it('refuses a body past 1 MB with 413, by header and by bytes read', async () => {
    expect((await post('{}', boardId, { 'content-length': String(CAP + 1) })).status).toBe(413);
    const big = batch([{ ...GROUP, row: { ...GROUP.row, name: 'x'.repeat(CAP) } }]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(big));
        controller.close();
      },
    });
    // Node's fetch requires `duplex` for a stream body; not every lib types it.
    const init = { method: 'POST', body: stream, duplex: 'half' } as ConstructorParameters<
      typeof NextRequest
    >[1];
    const res = await POST(
      new NextRequest(`https://cockpit.test/api/timelines/boards/${boardId}/ops`, init),
      { params: Promise.resolve({ boardId }) },
    );
    expect(res.status).toBe(413);
  });

  it('answers 404 for a missing board and for an id that is not one', async () => {
    expect((await post(batch([GROUP]), 'missing-board-01')).status).toBe(404);
    expect((await post(batch([GROUP]), 'x')).status).toBe(404);
  });

  it('answers 409 for a batch id already used on another board', async () => {
    await post(batch([GROUP], 'op-shared-00001'));
    const other = await createBoard(db, {
      opId: opId(),
      name: 'Beacon Rollout',
      from: null,
      actor: null,
      now: NOW,
    });
    if (other.status !== 'ok') throw new Error('no board');
    const res = await post(batch([GROUP], 'op-shared-00001'), other.board.id);
    expect(res.status).toBe(409);
  });
});
