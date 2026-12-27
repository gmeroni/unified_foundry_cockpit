// The board change feed's WIRING: the module gate, the `since` check and the
// poll answer a tab gets -- including for a board deleted under it.
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced,
// which leaves the real `timelinesGate`, `moduleLevelOf` and handler in the
// path. The database behind it is a real PGlite one; names are invented.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillPageGrants } from '../../../../../../db/pageAccess.ts';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../../../server/auth/auth0.ts';
import type { AppUser } from '../../../../../../db/roles.ts';
import { openMemoryDb, type PgDatabase } from '../../../../../../db/pg.ts';

import { createBoard, applyBoardOps } from '../../../../../../db/timelinesOps.ts';
import { touchPresence } from '../../../../../../db/timelinesPresence.ts';
import {
  MAX_HOLDS_PER_SUB,
  holdsOpenForTests,
  setLiveTimingForTests,
} from '../../../../../../server/timelines/live.ts';
import { MAX_TABS_PER_SUB } from '../../../../../../db/timelinesPresence.ts';
import { presenceKey } from '../../../../../../src/domain/presence.ts';
import type { TlBoardOp, TlRow } from '../../../../../../src/domain/timelines.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../../../server/auth/guard.ts', () => ({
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

const call = (boardId = 'board-gate-0001', query = '?since=0') =>
  GET(new NextRequest(`https://cockpit.test/api/timelines/boards/${boardId}/changes${query}`), {
    params: Promise.resolve({ boardId }),
  });

async function okCall(): Promise<Response> {
  return call(await newBoard());
}

async function revOf(id: string): Promise<number> {
  return (await db.query<{ rev: number }>('SELECT rev FROM tl_board WHERE id = $1', [id]))[0]!.rev;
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
    DELETE FROM tl_presence; DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_board;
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

describe('GET changes since a rev', () => {
  beforeEach(() => {
    access.mockResolvedValue({ status: 'signed-in', user: READER });
  });

  it('returns every change after `since`, in rev order, with the current rev', async () => {
    const id = await newBoard();
    const r0 = await revOf(id);
    await apply(id, [group('group-g1')]);
    await apply(id, [item('item-aaa', 'group-g1')]);
    const body = await (await call(id, `?since=${r0}`)).json();
    expect(body.reset).toBe(false);
    expect(body.rev).toBe(r0 + 2);
    expect(body.changes.map((c: { rev: number }) => c.rev)).toEqual([r0 + 1, r0 + 2]);
    expect(body.changes[1]).toMatchObject({ entity: 'row', entityId: 'item-aaa', op: 'create' });
  });

  it('returns nothing and no reset when the caller is up to date', async () => {
    const id = await newBoard();
    await apply(id, [group('group-g1')]);
    const rev = await revOf(id);
    expect(await (await call(id, `?since=${rev}`)).json()).toEqual({
      rev,
      changes: [],
      reset: false,
    });
  });

  it('asks for a reset when `since` is ahead of the board', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    expect(await (await call(id, `?since=${rev + 5}`)).json()).toEqual({
      rev,
      changes: [],
      reset: true,
    });
  });

  for (const query of [
    '',
    '?since=',
    '?since=abc',
    '?since=-1',
    '?since=1.5',
    '?since=99999999999',
  ]) {
    it(`is 400 for ${query === '' ? 'a missing since' : query}`, async () => {
      const id = await newBoard();
      const res = await call(id, query);
      expect(res.status).toBe(400);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ error: expect.stringContaining('since') });
    });
  }
});

describe('a board that does not exist', () => {
  beforeEach(() => {
    access.mockResolvedValue({ status: 'signed-in', user: READER });
  });

  it('still answers for a soft-deleted board, so an open tab sees the deletion', async () => {
    const id = await newBoard();
    const before = await revOf(id);
    await apply(id, [{ kind: 'board.delete' }]);
    const res = await call(id, `?since=${before}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.reset).toBe(false);
    expect(body.changes).toEqual([
      expect.objectContaining({ entity: 'board', entityId: id, op: 'delete' }),
    ]);
  });

  it('is 404 for an id no board has', async () => {
    expect((await call('board-missing-1')).status).toBe(404);
  });

  it('is 404 for an id not shaped like one, without querying', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    expect((await call('x')).status).toBe(404);
    expect(store).not.toHaveBeenCalled();
  });
});

// RQ-0022: presence and the held request. The hold is shortened to HOLD ms and
// checks every CHECK ms; a colleague's tab is written straight to tl_presence.
describe('live sync and presence', () => {
  const HOLD = 400;
  const CHECK = 20;
  const MINE = 'tab-mine-00000001';
  const THEIRS = 'tab-theirs-000001';
  const COLLEAGUE = VIEWER_NONE.sub;

  beforeEach(() => {
    access.mockResolvedValue({ status: 'signed-in', user: READER });
    setLiveTimingForTests({ holdMs: HOLD, checkMs: CHECK });
  });
  afterEach(() => {
    setLiveTimingForTests(null);
    vi.unstubAllEnvs();
  });

  const colleagueOn = (id: string, row: string | null = null) =>
    touchPresence(db, id, THEIRS, COLLEAGUE, row, new Date());

  async function timed(p: Promise<Response>): Promise<{
    ms: number;
    status: number;
    body: Record<string, unknown> & {
      presence: Array<{ name: string; rowIds: string[] }>;
      changes: unknown[];
      live: boolean;
      rev: number;
    };
  }> {
    const t = Date.now();
    const res = await p;
    return { ms: Date.now() - t, status: res.status, body: await res.json() };
  }

  it('answers as before when no tab is sent, and records no presence', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    expect(await (await call(id, `?since=${rev}&wait=1`)).json()).toEqual({
      rev,
      changes: [],
      reset: false,
    });
    expect(await db.query('SELECT * FROM tl_presence')).toEqual([]);
  });

  it('records the tab and its selected row', async () => {
    const id = await newBoard();
    await call(id, `?since=0&tab=${MINE}&row=item-aaaa-01`);
    expect(await db.query('SELECT tab_id, user_sub, row_id FROM tl_presence')).toEqual([
      { tab_id: MINE, user_sub: READER.sub, row_id: 'item-aaaa-01' },
    ]);
  });

  it('returns at once for a tab alone, even asked to wait, with live false', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    const out = await timed(call(id, `?since=${rev}&tab=${MINE}&wait=1`));
    expect(out.ms).toBeLessThan(HOLD / 2);
    expect(out.body).toEqual({ rev, changes: [], reset: false, presence: [], live: false });
  });

  it('returns at once when the rev already moved, with the colleague listed', async () => {
    const id = await newBoard();
    const r0 = await revOf(id);
    await apply(id, [group('group-g1')]);
    await colleagueOn(id, 'group-g1');
    const out = await timed(call(id, `?since=${r0}&tab=${MINE}&wait=1`));
    expect(out.ms).toBeLessThan(HOLD / 2);
    expect(out.body.changes).toHaveLength(1);
    expect(out.body.live).toBe(true);
    expect(out.body.presence).toEqual([{ name: 'Viewer None', rowIds: ['group-g1'] }]);
  });

  it('holds while a colleague is on the board and answers with their batch', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    await colleagueOn(id);
    const held = timed(call(id, `?since=${rev}&tab=${MINE}&wait=1`));
    await new Promise((r) => setTimeout(r, 80));
    await apply(id, [group('group-g1')], COLLEAGUE);
    const out = await held;
    expect(out.ms).toBeGreaterThanOrEqual(80);
    expect(out.ms).toBeLessThan(HOLD);
    expect(out.body.rev).toBe(rev + 1);
    expect(out.body.changes).toEqual([
      expect.objectContaining({ entity: 'row', entityId: 'group-g1', op: 'create' }),
    ]);
    expect(out.body.live).toBe(true);
  });

  it('answers when presence moves: the colleague selects a task', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    await colleagueOn(id);
    const held = timed(call(id, `?since=${rev}&tab=${MINE}&wait=1`));
    await new Promise((r) => setTimeout(r, 80));
    await colleagueOn(id, 'item-aaaa-01');
    const out = await held;
    expect(out.ms).toBeLessThan(HOLD);
    expect(out.body.changes).toEqual([]);
    expect(out.body.presence).toEqual([{ name: 'Viewer None', rowIds: ['item-aaaa-01'] }]);
  });

  it('does not answer just because the colleague polled again', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    await colleagueOn(id);
    const held = timed(call(id, `?since=${rev}&tab=${MINE}&wait=1`));
    await new Promise((r) => setTimeout(r, 80));
    await colleagueOn(id);
    const out = await held;
    expect(out.ms).toBeGreaterThanOrEqual(HOLD - CHECK);
  });

  it('answers with nothing when the hold runs out', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    await colleagueOn(id);
    const out = await timed(call(id, `?since=${rev}&tab=${MINE}&wait=1`));
    expect(out.ms).toBeGreaterThanOrEqual(HOLD - CHECK);
    expect(out.body).toEqual({
      rev,
      changes: [],
      reset: false,
      presence: [{ name: 'Viewer None', rowIds: [] }],
      live: true,
    });
  });

  it('answers at once when the presence the tab holds is not the current one', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    await colleagueOn(id);
    const stale = presenceKey({ live: false, people: [] });
    const out = await timed(call(id, `?since=${rev}&tab=${MINE}&wait=1&seen=${stale}`));
    expect(out.ms).toBeLessThan(HOLD / 2);
    expect(out.body.live).toBe(true);
    const current = presenceKey({ live: true, people: out.body.presence });
    const held = await timed(call(id, `?since=${rev}&tab=${MINE}&wait=1&seen=${current}`));
    expect(held.ms).toBeGreaterThanOrEqual(HOLD - CHECK);
  });

  it('stops holding when the client leaves', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    await colleagueOn(id);
    const leave = new AbortController();
    const t = Date.now();
    const held = GET(
      new NextRequest(
        `https://cockpit.test/api/timelines/boards/${id}/changes?since=${rev}&tab=${MINE}&wait=1`,
        { signal: leave.signal },
      ),
      { params: Promise.resolve({ boardId: id }) },
    );
    setTimeout(() => leave.abort(), 60);
    await held;
    expect(Date.now() - t).toBeLessThan(HOLD / 2);
  });

  it('never holds with TL_LIVE_SYNC=off, and says live false', async () => {
    vi.stubEnv('TL_LIVE_SYNC', 'off');
    const id = await newBoard();
    const rev = await revOf(id);
    await colleagueOn(id);
    const out = await timed(call(id, `?since=${rev}&tab=${MINE}&wait=1`));
    expect(out.ms).toBeLessThan(HOLD / 2);
    expect(out.body.live).toBe(false);
    expect(out.body.presence).toEqual([{ name: 'Viewer None', rowIds: [] }]);
  });

  it('caps held requests per person and answers past the cap at once', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    await colleagueOn(id);
    const ctl = new AbortController();
    const open = (n: number) =>
      GET(
        new NextRequest(
          `https://cockpit.test/api/timelines/boards/${id}/changes?since=${rev}&tab=tab-cap-${String(n).padStart(8, '0')}&wait=1`,
          { signal: ctl.signal },
        ),
        { params: Promise.resolve({ boardId: id }) },
      );
    const held = Array.from({ length: MAX_HOLDS_PER_SUB }, (_, n) => open(n));
    await new Promise((r) => setTimeout(r, 80));
    expect(holdsOpenForTests(READER.sub)).toBe(MAX_HOLDS_PER_SUB);
    const t = Date.now();
    const over = await open(99);
    expect(Date.now() - t).toBeLessThan(HOLD / 2);
    expect(await over.json()).toMatchObject({ changes: [], live: true });
    expect(holdsOpenForTests(READER.sub)).toBe(MAX_HOLDS_PER_SUB);
    ctl.abort();
    await Promise.all(held);
    expect(holdsOpenForTests(READER.sub)).toBe(0);
  });

  it('releases the hold slot after a normal timeout', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    await colleagueOn(id);
    await timed(call(id, `?since=${rev}&tab=${MINE}&wait=1`));
    expect(holdsOpenForTests(READER.sub)).toBe(0);
  });

  it('refuses presence for a new tab past the per-person tab bound', async () => {
    const id = await newBoard();
    const rev = await revOf(id);
    for (let n = 0; n < MAX_TABS_PER_SUB; n++) {
      await call(id, `?since=${rev}&tab=tab-bound-${String(n).padStart(6, '0')}`);
    }
    const out = await (await call(id, `?since=${rev}&tab=tab-bound-extra0001`)).json();
    expect(out).toEqual({ rev, changes: [], reset: false, presence: [], live: false });
    const rows = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM tl_presence WHERE user_sub = $1',
      [READER.sub],
    );
    expect(rows[0]!.n).toBe(MAX_TABS_PER_SUB);
    // A tab already registered still refreshes.
    const again = await call(id, `?since=${rev}&tab=tab-bound-000000`);
    expect(again.status).toBe(200);
  });

  it('never puts an Auth0 sub in a change entry', async () => {
    const id = await newBoard();
    const r0 = await revOf(id);
    await apply(id, [group('group-g1')]);
    await apply(id, [group('group-g2', 2000)], 'auth0|other');
    const body = await (await call(id, `?since=${r0}`)).json();
    const text = JSON.stringify(body);
    expect(text).not.toContain('auth0|');
    const actors = body.changes.map((c: { actor: string }) => c.actor);
    expect(actors[0]).toMatch(/^[0-9a-f]{24}$/);
    expect(actors[1]).not.toBe(actors[0]);
  });

  for (const [name, query] of [
    ['tab', '&tab=x'],
    ['tab', '&tab=has%20space1'],
    ['row', `&tab=${MINE}&row=bad`],
  ] as const) {
    it(`is 400 for a malformed ${name} (${query})`, async () => {
      const id = await newBoard();
      const res = await call(id, `?since=0${query}`);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: expect.stringContaining(name) });
    });
  }
});
