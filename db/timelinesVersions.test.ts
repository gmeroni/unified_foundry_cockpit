// db/timelinesVersions.ts and db/timelinesRestore.ts against a real PGlite
// store: when a version is taken, what it holds, the diff that puts a board
// back, and the restore that runs that diff through the op applier.
//
// REAL SQL, NO MOCKS, as in db/timelinesOps.test.ts: a restore is only correct
// if the APPLIER accepts its ops in the order the diff emits them, so the round
// trips below go through the real applier and compare what a reload returns.
// Names are invented ("Harbour Intake", "Person A").

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import { applyBoardOps, applyWorkspaceOps, createBoard, SAY } from './timelinesOps.ts';
import { opaqueActorId, readActivity, readBoardPayload, readChanges } from './timelines.ts';
import {
  SESSION_GAP_MS,
  capturePayload,
  describeOp,
  diffToOps,
  listVersions,
  readVersion,
  versionSummary,
  type DiffCurrent,
} from './timelinesVersions.ts';
import { restoreBoardVersion, restoreOpId, type RestoreOutcome } from './timelinesRestore.ts';
import type {
  TlBoardOp,
  TlBoardPayload,
  TlDependency,
  TlOpResult,
  TlRestoreResult,
  TlRow,
  TlVersionPayload,
} from '../src/domain/timelines.ts';

const T0 = '2026-12-18T09:00:00.000Z';
const ACTOR = 'auth0|person-a';
const OTHER = 'auth0|person-b';

const at = (minutes: number): string => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

let db: PgDatabase;
let opSeq = 0;
const nextOpId = () => `op-vers-${String(++opSeq).padStart(6, '0')}`;

beforeAll(async () => {
  db = await openMemoryDb();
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
});

async function newBoard(name = 'Harbour Intake'): Promise<string> {
  const out = await createBoard(db, { opId: nextOpId(), name, from: null, actor: ACTOR, now: T0 });
  if (out.status !== 'ok') throw new Error('board not created');
  return out.board.id;
}

async function boardRev(boardId: string): Promise<number> {
  const rows = await db.query<{ rev: number }>('SELECT rev FROM tl_board WHERE id = $1', [boardId]);
  return rows[0]?.rev ?? 0;
}

async function apply(
  boardId: string,
  ops: TlBoardOp[],
  opts: { now?: string; actor?: string; canLink?: boolean } = {},
): Promise<TlOpResult> {
  const out = await applyBoardOps(db, {
    boardId,
    batch: { opId: nextOpId(), baseRev: await boardRev(boardId), ops },
    actor: opts.actor ?? ACTOR,
    canLinkQuotations: opts.canLink ?? true,
    now: opts.now ?? T0,
  });
  if (out.status !== 'ok') throw new Error(`expected ok, got ${out.status}`);
  return out.result;
}

async function restore(
  boardId: string,
  versionId: string,
  opts: { now?: string; actor?: string; canLink?: boolean; opId?: string } = {},
): Promise<RestoreOutcome> {
  return restoreBoardVersion(db, {
    boardId,
    versionId,
    opId: opts.opId ?? nextOpId(),
    actor: opts.actor ?? ACTOR,
    canLinkQuotations: opts.canLink ?? true,
    now: opts.now ?? at(120),
  });
}

function restored(out: RestoreOutcome): TlRestoreResult {
  if (out.status !== 'ok') throw new Error(`expected ok, got ${out.status}`);
  return out.result;
}

async function versions(boardId: string, now = at(120)) {
  return listVersions(db, boardId, now);
}

async function payload(boardId: string): Promise<TlBoardPayload> {
  const p = await readBoardPayload(db, boardId);
  if (p === null) throw new Error('board gone');
  return p;
}

/** A board as a person sees it, without revs and timestamps. */
function comparable(p: TlBoardPayload | TlVersionPayload) {
  const v = capturePayload({ board: p.board, rows: p.rows, deps: p.deps, links: p.links });
  return {
    board: v.board,
    rows: v.rows
      .map(({ updatedRev: _u, deletedAt: _d, ...r }) => r)
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
    deps: v.deps.map(({ updatedRev: _u, ...d }) => d),
    links: v.links.map((l) => l.projectId).sort(),
  };
}

const group = (id: string, position = 1000, extra: Record<string, unknown> = {}): TlBoardOp => ({
  kind: 'row.create',
  row: { id, parentId: null, level: 1, position, name: `Group ${id}`, ...extra },
});
const item = (
  id: string,
  parentId: string,
  level: 2 | 3 = 2,
  extra: Record<string, unknown> = {},
): TlBoardOp => ({
  kind: 'row.create',
  row: { id, parentId, level, position: 1000, name: `Item ${id}`, ...extra },
});
const dep = (id: string, predId: string, succId: string): TlBoardOp => ({
  kind: 'dep.create',
  dep: { id, predId, succId, type: 'FS', lagDays: 0, strictness: null },
});

/**
 * Board state A at T0+0..: G1 { A { A1 }, B }, G2 { C }, a link A -> C, a
 * quotation link. Then a second session (T0+60) whose version holds exactly A.
 * Returns the board and that version's id.
 */
async function stateA(): Promise<{ b: string; versionA: string }> {
  const b = await newBoard();
  const r = await apply(b, [
    group('group-g1'),
    item('item-aaa', 'group-g1', 2, { effortTenths: 20, start: '2026-12-01', end: '2026-12-05' }),
    item('subitem-a1', 'item-aaa', 3),
    item('item-bbb', 'group-g1', 2, { tags: ['alpha', 'beta'], adoId: 101 }),
    group('group-g2', 2000),
    item('item-ccc', 'group-g2', 2, { pct: 40 }),
    dep('dep-aaa-ccc', 'item-aaa', 'item-ccc'),
    { kind: 'link.add', projectId: 'proj-alpha' },
  ]);
  expect(r.rejected).toEqual([]);
  await apply(
    b,
    [
      {
        kind: 'row.update',
        id: 'item-ccc',
        fields: { name: { from: 'Item item-ccc', to: 'Item C' } },
      },
    ],
    {
      now: at(60),
    },
  );
  const list = await versions(b);
  const v = list.find((x) => x.rev === 1);
  if (v === undefined) throw new Error('no version of state A');
  // The version holds A as it stood before the second session, i.e. the rename is not in it.
  return { b, versionA: v.id };
}

// ---------------------------------------------------------------------------

describe('version capture', () => {
  it('takes the pre-batch state on the first batch, and nothing more within the session', async () => {
    const b = await newBoard();
    await apply(b, [group('group-g1')], { now: at(0) });
    await apply(b, [group('group-g2', 2000)], { now: at(10) });
    await apply(b, [group('group-g3', 3000)], { now: at(39) });
    const list = await versions(b);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      rev: 0,
      rowCount: 0,
      reason: 'session',
      actor: opaqueActorId(ACTOR),
      takenAt: at(0),
    });
  });

  it('opens a new session for another actor, and after more than 30 minutes', async () => {
    const b = await newBoard();
    await apply(b, [group('group-g1')], { now: at(0) });
    await apply(b, [group('group-g2', 2000)], { now: at(5), actor: OTHER });
    await apply(b, [group('group-g3', 3000)], { now: at(6) });
    await apply(b, [group('group-g4', 4000)], { now: at(6 + SESSION_GAP_MS / 60_000 + 1) });
    const list = await versions(b);
    expect(list.map((v) => [v.rev, v.rowCount, v.actor])).toEqual([
      [3, 3, opaqueActorId(ACTOR)],
      [2, 2, opaqueActorId(ACTOR)],
      [1, 1, opaqueActorId(OTHER)],
      [0, 0, opaqueActorId(ACTOR)],
    ]);
  });

  it('captures nothing for a batch that changes nothing', async () => {
    const b = await newBoard();
    const r = await apply(b, [{ kind: 'row.update', id: 'no-such-row', fields: {} }], {
      now: at(0),
    });
    expect(r.applied).toEqual([]);
    expect(await versions(b)).toEqual([]);
  });

  it('keeps soft-deleted rows out of a version', async () => {
    const b = await newBoard();
    await apply(b, [group('group-g1'), group('group-g2', 2000)], { now: at(0) });
    await apply(b, [{ kind: 'row.delete', id: 'group-g2' }], { now: at(1) });
    await apply(b, [group('group-g3', 3000)], { now: at(60) });
    const v = (await versions(b))[0]!;
    const full = await readVersion(db, b, v.id, at(120));
    expect(full!.payload.rows.map((r) => r.id)).toEqual(['group-g1']);
    expect(v.rowCount).toBe(1);
  });

  it('captures exactly once when a constraint error re-runs the batch in CAREFUL mode', async () => {
    const b = await newBoard();
    // An effort the in-memory checks let through but the table refuses.
    const r = await apply(
      b,
      [group('group-g1'), item('item-bad', 'group-g1', 2, { effortTenths: 7 })],
      {
        now: at(0),
      },
    );
    expect(r.applied).toEqual([0]);
    expect(r.rejected).toEqual([{ opIndex: 1, reason: SAY.constraint }]);
    expect(await versions(b)).toHaveLength(1);
  });

  it('serialises a 500-row board quickly enough to stay off the edit path', async () => {
    const b = await newBoard();
    const ops: TlBoardOp[] = [];
    for (let g = 0; g < 50; g += 1) {
      ops.push(group(`group-${String(g).padStart(4, '0')}`, g * 1000));
      for (let i = 0; i < 9; i += 1) {
        ops.push(
          item(`item-${String(g).padStart(4, '0')}-${i}`, `group-${String(g).padStart(4, '0')}`),
        );
      }
    }
    expect((await apply(b, ops, { now: at(0) })).rejected).toEqual([]);
    const started = performance.now();
    await apply(b, [group('group-last', 99_000)], { now: at(60) });
    const ms = performance.now() - started;
    const v = (await versions(b))[0]!;
    expect(v.rowCount).toBe(500);
    // Generous bound for a WASM Postgres on a shared CI box; the point is "not seconds".
    expect(ms).toBeLessThan(3000);
  });
});

describe('listVersions and readVersion', () => {
  it('never lists or reads a version older than 30 days', async () => {
    const b = await newBoard();
    await apply(b, [group('group-g1')], { now: '2026-11-01T09:00:00.000Z' });
    await apply(b, [group('group-g2', 2000)], { now: '2026-12-10T09:00:00.000Z' });
    const now = '2026-12-18T09:00:00.000Z';
    const list = await listVersions(db, b, now);
    expect(list.map((v) => v.takenAt)).toEqual(['2026-12-10T09:00:00.000Z']);
    const old = await db.query<{ id: string }>(
      "SELECT id FROM tl_board_version WHERE taken_at = '2026-11-01T09:00:00.000Z'",
    );
    expect(await readVersion(db, b, old[0]!.id, now)).toBeNull();
  });

  it('lists a restore version with the id and time of the version it restored', async () => {
    const { b, versionA } = await stateA();
    await apply(b, [{ kind: 'row.delete', id: 'item-bbb' }], { now: at(70) });
    restored(await restore(b, versionA, { now: at(120) }));
    const list = await versions(b, at(121));
    const target = list.find((v) => v.id === versionA)!;
    const restoreVersion = list.find((v) => v.reason === 'restore')!;
    expect(restoreVersion.restoredToId).toBe(versionA);
    expect(restoreVersion.restoredToAt).toBe(target.takenAt);
    for (const v of list.filter((x) => x.reason === 'session')) {
      expect(v.restoredToId).toBeNull();
      expect(v.restoredToAt).toBeNull();
    }
  });

  it('matches an older restore by time when its changes carry no id', async () => {
    const { b, versionA } = await stateA();
    await apply(b, [{ kind: 'row.delete', id: 'item-bbb' }], { now: at(70) });
    restored(await restore(b, versionA, { now: at(120) }));
    await db.query("UPDATE tl_change SET diff = diff - 'restoredToId' WHERE diff ? 'restoredTo'");
    const list = await versions(b, at(121));
    const target = list.find((v) => v.id === versionA)!;
    const restoreVersion = list.find((v) => v.reason === 'restore')!;
    expect(restoreVersion.restoredToId).toBe(versionA);
    expect(restoreVersion.restoredToAt).toBe(target.takenAt);
  });

  it('breaks a takenAt tie by the highest rev', async () => {
    const { b, versionA } = await stateA();
    await apply(b, [{ kind: 'row.delete', id: 'item-bbb' }], { now: at(70) });
    restored(await restore(b, versionA, { now: at(120) }));
    await db.query("UPDATE tl_change SET diff = diff - 'restoredToId' WHERE diff ? 'restoredTo'");
    const target = (await versions(b, at(121))).find((v) => v.id === versionA)!;
    await db.query(
      "UPDATE tl_board_version SET taken_at = $2 WHERE board_id = $1 AND reason = 'session' AND id <> $3",
      [b, target.takenAt, versionA],
    );
    const list = await versions(b, at(121));
    const tied = list.filter((v) => v.takenAt === target.takenAt && v.reason === 'session');
    expect(tied.length).toBeGreaterThan(1);
    const highest = tied.reduce((a, c) => (c.rev > a.rev ? c : a));
    expect(list.find((v) => v.reason === 'restore')!.restoredToId).toBe(highest.id);
  });

  it("names the actor without an email, and does not read another board's version", async () => {
    await db.query(
      "INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, 'jane.doe@example.com', 'viewer', $2, $2) ON CONFLICT (sub) DO NOTHING",
      [ACTOR, T0],
    );
    const b = await newBoard();
    const other = await newBoard('Beacon Rollout');
    await apply(b, [group('group-g1')], { now: at(0) });
    const v = (await versions(b))[0]!;
    expect(v.actorName).toBe('Jane Doe');
    expect(await readVersion(db, other, v.id, at(10))).toBeNull();
  });

  it('is removed with its board', async () => {
    const b = await newBoard();
    await apply(b, [group('group-g1')], { now: at(0) });
    await db.query('DELETE FROM tl_board WHERE id = $1', [b]);
    expect(await db.query('SELECT 1 FROM tl_board_version WHERE board_id = $1', [b])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The pure diff
// ---------------------------------------------------------------------------

const ROW: TlRow = {
  id: 'x',
  boardId: 'board-1',
  parentId: null,
  level: 1,
  position: 1000,
  num: 1,
  name: '',
  color: null,
  ownerId: null,
  coOwnerId: null,
  status: 'not-started',
  statusOverride: null,
  start: null,
  end: null,
  pct: 0,
  effortTenths: null,
  milestone: false,
  tags: [],
  adoId: null,
  adoSnapshot: null,
  legacyId: null,
  updatedRev: 1,
  deletedAt: null,
};
const r = (id: string, num: number, extra: Partial<TlRow> = {}): TlRow => ({
  ...ROW,
  id,
  num,
  name: id,
  ...extra,
});
const BOARD = {
  name: 'Harbour Intake',
  functionalContactId: null,
  backendContactId: null,
  frontendContactId: null,
  plannedMdTenths: null,
  budgetGroupId: null,
  dependencyMode: 'flexible' as const,
  workingDays: 31,
  adoFeatureId: null,
  adoAreaPath: null,
};
const d = (
  id: string,
  predId: string,
  succId: string,
  extra: Partial<TlDependency> = {},
): TlDependency => ({
  id,
  boardId: 'board-1',
  predId,
  succId,
  type: 'FS',
  lagDays: 0,
  strictness: null,
  updatedRev: 1,
  ...extra,
});
const cur = (rows: TlRow[], deps: TlDependency[] = [], links: string[] = []): DiffCurrent => ({
  board: BOARD,
  rows,
  deps,
  links: links.map((projectId, position) => ({ projectId, position, linkedAt: T0 })),
});
const tgt = (rows: TlRow[], deps: TlDependency[] = [], links: string[] = []): TlVersionPayload => ({
  board: BOARD,
  rows,
  deps,
  links: links.map((projectId, position) => ({ projectId, position, linkedAt: T0 })),
});

describe('diffToOps', () => {
  it('emits nothing for an identical board', () => {
    const rows = [r('g', 1), r('a', 2, { parentId: 'g', level: 2 })];
    expect(diffToOps(cur(rows), tgt(rows))).toEqual([]);
  });

  it('turns field edits into one update per row, with owners and ADO ids apart', () => {
    const ops = diffToOps(
      cur([r('g', 1, { name: 'Now', pct: 50, ownerId: 'p2', adoId: 7 })]),
      tgt([r('g', 1, { name: 'Then', pct: 10, ownerId: 'p1', adoId: 8 })]),
    );
    expect(ops).toEqual([
      {
        kind: 'row.update',
        id: 'g',
        fields: { name: { from: 'Now', to: 'Then' }, pct: { from: 50, to: 10 } },
      },
      { kind: 'row.update', id: 'g', fields: { ownerId: { from: 'p2', to: 'p1' } } },
      { kind: 'row.update', id: 'g', fields: { adoId: { from: 7, to: null } } },
      { kind: 'row.update', id: 'g', fields: { adoId: { from: null, to: 8 } } },
    ]);
  });

  it('restores a soft-deleted row and re-creates a purged one with its id and number', () => {
    const ops = diffToOps(
      cur([r('g', 1), r('a', 2, { parentId: 'g', level: 2, deletedAt: T0 })]),
      tgt([
        r('g', 1),
        r('a', 2, { parentId: 'g', level: 2 }),
        r('b', 3, { parentId: 'g', level: 2, position: 2000 }),
      ]),
    );
    expect(ops.map((o) => o.kind)).toEqual(['row.restore', 'row.create']);
    expect(ops[1]).toMatchObject({
      row: { id: 'b', num: 3, parentId: 'g', level: 2, position: 2000 },
    });
  });

  it('deletes rows the version lacks, children before parents', () => {
    const ops = diffToOps(
      cur([
        r('g', 1),
        r('a', 2, { parentId: 'g', level: 2 }),
        r('a1', 3, { parentId: 'a', level: 3 }),
      ]),
      tgt([r('g', 1)]),
    );
    expect(ops).toEqual([
      { kind: 'row.delete', id: 'a1' },
      { kind: 'row.delete', id: 'a' },
    ]);
  });

  it('moves a row out from under a row it is about to delete, before deleting it', () => {
    const ops = diffToOps(
      cur([r('g', 1), r('h', 2, { position: 2000 }), r('a', 3, { parentId: 'h', level: 2 })]),
      tgt([r('g', 1), r('a', 3, { parentId: 'g', level: 2 })]),
    );
    expect(ops).toEqual([
      {
        kind: 'row.move',
        id: 'a',
        from: { parentId: 'h', level: 2, position: 1000 },
        to: { parentId: 'g', level: 2, position: 1000 },
      },
      { kind: 'row.delete', id: 'h' },
    ]);
  });

  it('orders moves across levels so no step breaks the depth rule', () => {
    // Now: X(1) > Y(2) > Z(3). Then: Y(1) > Z(2), and X(2) under Y.
    const now = [
      r('x', 1),
      r('y', 2, { parentId: 'x', level: 2 }),
      r('z', 3, { parentId: 'y', level: 3 }),
    ];
    const then = [
      r('y', 2, { position: 500 }),
      r('z', 3, { parentId: 'y', level: 2 }),
      r('x', 1, { parentId: 'y', level: 2, position: 2000 }),
    ];
    const ops = diffToOps(cur(now), tgt(then));
    expect(ops.every((o) => o.kind === 'row.move')).toBe(true);
    expect(ops.map((o) => (o as { id: string }).id)).toEqual(['y', 'x']);
  });

  it('deletes, re-creates and retypes dependencies; links come last', () => {
    const rows = [r('a', 1), r('b', 2), r('c', 3)];
    const ops = diffToOps(
      cur(
        rows,
        [d('d1', 'a', 'b'), d('d2', 'b', 'c', { lagDays: 2 }), d('d3', 'a', 'c')],
        ['p-now'],
      ),
      tgt(
        rows,
        [d('d2', 'b', 'c', { type: 'SS' }), d('d3', 'c', 'a'), d('d4', 'a', 'b')],
        ['p-then'],
      ),
    );
    expect(ops).toEqual([
      { kind: 'dep.delete', id: 'd1' },
      { kind: 'dep.delete', id: 'd3' },
      {
        kind: 'dep.update',
        id: 'd2',
        fields: { type: { from: 'FS', to: 'SS' }, lagDays: { from: 2, to: 0 } },
      },
      {
        kind: 'dep.create',
        dep: { id: 'd3', predId: 'c', succId: 'a', type: 'FS', lagDays: 0, strictness: null },
      },
      {
        kind: 'dep.create',
        dep: { id: 'd4', predId: 'a', succId: 'b', type: 'FS', lagDays: 0, strictness: null },
      },
      { kind: 'link.remove', projectId: 'p-now' },
      { kind: 'link.add', projectId: 'p-then' },
    ]);
  });

  it('puts board fields back, with each key contact and the budget group in ops of their own', () => {
    const current: DiffCurrent = {
      ...cur([]),
      board: {
        ...BOARD,
        name: 'Now',
        functionalContactId: 'p2',
        frontendContactId: null,
        budgetGroupId: 'g2',
        workingDays: 127,
      },
    };
    const target: TlVersionPayload = {
      ...tgt([]),
      board: {
        ...BOARD,
        name: 'Then',
        functionalContactId: 'p1',
        frontendContactId: 'p3',
        budgetGroupId: 'g1',
      },
    };
    const ops = diffToOps(current, target);
    expect(ops).toEqual([
      { kind: 'board.update', fields: { functionalContactId: { from: 'p2', to: 'p1' } } },
      { kind: 'board.update', fields: { frontendContactId: { from: null, to: 'p3' } } },
      { kind: 'board.update', fields: { budgetGroupId: { from: 'g2', to: 'g1' } } },
      {
        kind: 'board.update',
        fields: { name: { from: 'Now', to: 'Then' }, workingDays: { from: 127, to: 31 } },
      },
    ]);
    expect(ops.slice(0, 3).map((o) => describeOp(o, current, target))).toEqual([
      'Functional contact',
      'Frontend contact',
      'Budget group',
    ]);
  });

  it('leaves the key contacts alone when the version predates them, and ignores its lead', () => {
    // A version taken before migration 0017: a leadId, no contact fields.
    const { functionalContactId, backendContactId, frontendContactId, ...rest } = BOARD;
    void [functionalContactId, backendContactId, frontendContactId];
    const old = { ...rest, leadId: 'p9' } as unknown as TlVersionPayload['board'];
    const current: DiffCurrent = {
      ...cur([]),
      board: { ...BOARD, functionalContactId: 'p1', backendContactId: 'p2' },
    };
    expect(diffToOps(current, { ...tgt([]), board: old })).toEqual([]);
    const meta = {
      id: 'v0',
      boardId: 'board-1',
      rev: 1,
      takenAt: T0,
      actor: ACTOR,
      actorName: 'Person A',
      reason: 'session' as const,
      rowCount: 0,
      restoredToId: null,
      restoredToAt: null,
    };
    expect(
      versionSummary(meta, { ...tgt([]), board: current.board }, { ...tgt([]), board: old })
        .boardFields,
    ).toEqual([]);
  });

  it('creates parents before children', () => {
    const ops = diffToOps(
      cur([]),
      tgt([
        r('a1', 3, { parentId: 'a', level: 3 }),
        r('a', 2, { parentId: 'g', level: 2 }),
        r('g', 1),
      ]),
    );
    expect(ops.map((o) => (o as { row: { id: string } }).row.id)).toEqual(['g', 'a', 'a1']);
  });
});

describe('versionSummary', () => {
  it('counts what a restore would add, remove and change', () => {
    const meta = {
      id: 'v1',
      boardId: 'board-1',
      rev: 3,
      takenAt: T0,
      actor: ACTOR,
      actorName: 'Person A',
      reason: 'session' as const,
      rowCount: 2,
      restoredToId: null,
      restoredToAt: null,
    };
    const s = versionSummary(
      meta,
      tgt([r('g', 1, { name: 'Renamed' }), r('n', 3)], [d('d1', 'g', 'n')], ['p-now']),
      tgt([r('g', 1), r('a', 2)], [], ['p-then']),
    );
    expect(s.rows).toEqual({
      added: [{ id: 'a', num: 2, name: 'a' }],
      removed: [{ id: 'n', num: 3, name: 'n' }],
      changed: [{ id: 'g', num: 1, name: 'g' }],
    });
    expect(s.deps).toEqual({ added: 0, removed: 1, changed: 0 });
    expect(s.links).toEqual({ added: ['p-then'], removed: ['p-now'] });
    expect(s.boardFields).toEqual([]);
  });

  it('summarises a version with its row dates', () => {
    const meta = {
      id: 'v1',
      boardId: 'board-1',
      rev: 3,
      takenAt: T0,
      actor: ACTOR,
      actorName: 'Person A',
      reason: 'session' as const,
      rowCount: 2,
      restoredToId: null,
      restoredToAt: null,
    };
    const then = tgt(
      [
        r('g', 1, {
          start: '2026-12-01',
          end: '2026-12-09',
          effortTenths: 30,
          status: 'in-progress',
          pct: 40,
        }),
        r('a', 2),
      ],
      [],
      [],
    );
    const s = versionSummary(meta, tgt([r('g', 1)], [], []), then);
    expect(s.rowDates).toHaveLength(2);
    expect(s.rowDates[0]).toEqual({
      rowId: 'g',
      start: '2026-12-01',
      end: '2026-12-09',
      effortTenths: 30,
      status: 'in-progress',
      pct: 40,
    });
  });
});

// ---------------------------------------------------------------------------
// Restore, through the real applier
// ---------------------------------------------------------------------------

describe('restoreBoardVersion', () => {
  it('round trip: A, edit to B, restore to A', async () => {
    const { b, versionA } = await stateA();
    const a = comparable((await readVersion(db, b, versionA, at(120)))!.payload);
    // B: delete, add, move across levels, edit, relink, retype, unlink, rename the board.
    const edit = await apply(
      b,
      [
        { kind: 'row.delete', id: 'item-bbb' },
        group('group-g3', 3000),
        {
          kind: 'row.move',
          id: 'subitem-a1',
          from: { parentId: 'item-aaa', level: 3, position: 1000 },
          to: { parentId: 'group-g2', level: 2, position: 500 },
        },
        {
          kind: 'row.update',
          id: 'item-aaa',
          fields: { effortTenths: { from: 20, to: 50 }, pct: { from: 0, to: 80 } },
        },
        { kind: 'dep.update', id: 'dep-aaa-ccc', fields: { type: { from: 'FS', to: 'SS' } } },
        dep('dep-g3-ccc', 'group-g3', 'item-ccc'),
        { kind: 'link.remove', projectId: 'proj-alpha' },
        { kind: 'link.add', projectId: 'proj-beta' },
        {
          kind: 'board.update',
          fields: { name: { from: 'Harbour Intake', to: 'Harbour Intake v2' } },
        },
      ],
      { now: at(70) },
    );
    expect(edit.rejected).toEqual([]);
    expect(comparable(await payload(b))).not.toEqual(a);

    const result = restored(await restore(b, versionA));
    expect(result.refused).toEqual([]);
    expect(comparable(await payload(b))).toEqual(a);
  });

  it('is one rev bump, every change under the restore opId and stamped with the version time', async () => {
    const { b, versionA } = await stateA();
    await apply(b, [{ kind: 'row.delete', id: 'item-bbb' }, group('group-g3', 3000)], {
      now: at(70),
    });
    const before = await boardRev(b);
    const opId = nextOpId();
    const v = (await readVersion(db, b, versionA, at(120)))!;
    const result = restored(await restore(b, versionA, { opId }));
    expect(result.rev).toBe(before + 1);
    const feed = (await readChanges(db, 'board', b, before))!;
    expect(feed.changes.length).toBeGreaterThan(0);
    expect(new Set(feed.changes.map((c) => c.rev))).toEqual(new Set([before + 1]));
    expect(feed.changes.every((c) => c.opId === restoreOpId(versionA, opId))).toBe(true);
    expect(feed.changes.every((c) => c.restoredTo === v.meta.takenAt)).toBe(true);
    const activity = await readActivity(db, b);
    expect(activity.entries[0]!.restoredTo).toBe(v.meta.takenAt);
  });

  it('takes a restore version first, and restoring it returns to B', async () => {
    const { b, versionA } = await stateA();
    await apply(
      b,
      [
        { kind: 'row.delete', id: 'item-bbb' },
        { kind: 'row.update', id: 'item-ccc', fields: { pct: { from: 40, to: 90 } } },
      ],
      { now: at(70) },
    );
    const bState = comparable(await payload(b));
    const result = restored(await restore(b, versionA, { now: at(120) }));
    expect(result.undoVersionId).not.toBeNull();
    const list = await versions(b, at(121));
    expect(list[0]).toMatchObject({
      id: result.undoVersionId,
      reason: 'restore',
      actor: opaqueActorId(ACTOR),
    });

    const undo = restored(await restore(b, result.undoVersionId!, { now: at(121) }));
    expect(undo.refused).toEqual([]);
    expect(comparable(await payload(b))).toEqual(bState);
  });

  it('can restore the same version twice, with a new request id', async () => {
    const { b, versionA } = await stateA();
    await apply(b, [{ kind: 'row.delete', id: 'item-bbb' }], { now: at(70) });
    restored(await restore(b, versionA, { now: at(120) }));
    await apply(b, [{ kind: 'row.delete', id: 'item-bbb' }], { now: at(200) });
    const again = restored(await restore(b, versionA, { now: at(210) }));
    expect(again.replayed).toBe(false);
    expect((await payload(b)).rows.some((r2) => r2.id === 'item-bbb')).toBe(true);
  });

  it('lists a deleted person and a missing cockpit grant as refusals, and restores the rest', async () => {
    const b = await newBoard();
    const ws = await applyWorkspaceOps(db, {
      batch: {
        opId: nextOpId(),
        baseRev: 0,
        ops: [{ kind: 'person.create', person: { id: 'person-aa', name: 'Person A' } }],
      },
      actor: ACTOR,
      isAdmin: false,
      now: T0,
    });
    expect(ws.status).toBe('ok');
    await apply(
      b,
      [
        group('group-g1', 1000, { ownerId: 'person-aa' }),
        { kind: 'link.add', projectId: 'proj-alpha' },
        {
          kind: 'board.update',
          fields: { backendContactId: { from: null, to: 'person-aa' } },
        },
      ],
      {
        now: at(0),
      },
    );
    // Second session: its version holds the owner and the link.
    await apply(
      b,
      [
        {
          kind: 'row.update',
          id: 'group-g1',
          fields: { name: { from: 'Group group-g1', to: 'Renamed' } },
        },
        { kind: 'link.remove', projectId: 'proj-alpha' },
      ],
      { now: at(60) },
    );
    const v = (await versions(b)).find((x) => x.rev === 1)!;
    await applyWorkspaceOps(db, {
      batch: {
        opId: nextOpId(),
        baseRev: 1,
        ops: [{ kind: 'person.delete', id: 'person-aa', reassignTo: null }],
      },
      actor: ACTOR,
      isAdmin: false,
      now: at(70),
    });

    const result = restored(await restore(b, v.id, { canLink: false }));
    expect(result.refused).toEqual([
      { what: 'Row #1 "Group group-g1", owner', reason: SAY.unknownPerson },
      { what: 'Backend contact', reason: SAY.unknownContact },
      { what: 'Quotation link', reason: SAY.linkNeedsCockpit },
    ]);
    expect(result.applied).toBeGreaterThan(0);
    const row = (await payload(b)).rows.find((x) => x.id === 'group-g1')!;
    expect(row).toMatchObject({ name: 'Group group-g1', ownerId: null });
  });

  it('answers a replayed request with the stored result', async () => {
    const { b, versionA } = await stateA();
    await apply(b, [{ kind: 'row.delete', id: 'item-bbb' }], { now: at(70) });
    const first = restored(await restore(b, versionA, { opId: 'op-replay-0001' }));
    const rev = await boardRev(b);
    const second = restored(await restore(b, versionA, { opId: 'op-replay-0001' }));
    expect(second).toEqual({ ...first, replayed: true });
    expect(await boardRev(b)).toBe(rev);
  });

  it("refuses an archived board and does not find a deleted one or another board's version", async () => {
    const { b, versionA } = await stateA();
    await apply(b, [{ kind: 'board.archive' }], { now: at(70) });
    expect(await restore(b, versionA)).toEqual({ status: 'archived' });
    await apply(b, [{ kind: 'board.restore' }, { kind: 'board.delete' }], { now: at(80) });
    expect(await restore(b, versionA)).toEqual({ status: 'not-found' });
    const other = await newBoard('Beacon Rollout');
    expect(await restore(other, versionA)).toEqual({ status: 'not-found' });
  });

  it('keeps rows and links consistent when part of a restore is refused', async () => {
    const { b, versionA } = await stateA();
    // Another row takes item-bbb's DevOps id after the version.
    await apply(
      b,
      [
        { kind: 'row.update', id: 'item-bbb', fields: { adoId: { from: 101, to: null } } },
        { kind: 'row.update', id: 'item-ccc', fields: { adoId: { from: null, to: 101 } } },
      ],
      { now: at(70) },
    );
    const result = restored(await restore(b, versionA));
    // The swap is undone in order (clear, then set), so nothing is refused.
    expect(result.refused).toEqual([]);
    const rows = (await payload(b)).rows;
    expect(rows.find((x) => x.id === 'item-bbb')!.adoId).toBe(101);
    expect(rows.find((x) => x.id === 'item-ccc')!.adoId).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Fuzz: random boards, random edits, restore, compare. Seeded, so a failure
// reproduces; the seed is in the test name.
// ---------------------------------------------------------------------------

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

async function randomEdits(b: string, rand: () => number, startMinute: number): Promise<void> {
  const pick = <T>(xs: readonly T[]): T | undefined => xs[Math.floor(rand() * xs.length)];
  for (let round = 0; round < 6; round += 1) {
    const p = await payload(b);
    const rows = p.rows;
    const ops: TlBoardOp[] = [];
    const roll = rand();
    const row = pick(rows);
    if (roll < 0.25 && row !== undefined) {
      ops.push({ kind: 'row.delete', id: row.id });
    } else if (roll < 0.45) {
      const parent = pick(rows.filter((x) => x.level < 3));
      const id = `fz-${round}-${Math.floor(rand() * 1e9).toString(36)}`.padEnd(10, 'x');
      ops.push(
        parent === undefined || rand() < 0.3
          ? group(id, Math.floor(rand() * 9000))
          : item(id, parent.id, (parent.level + 1) as 2 | 3),
      );
    } else if (roll < 0.75 && row !== undefined) {
      const parent = pick(rows.filter((x) => x.level < 3 && x.id !== row.id));
      const to =
        parent === undefined || rand() < 0.3
          ? { parentId: null, level: 1 as const, position: Math.floor(rand() * 9000) }
          : {
              parentId: parent.id,
              level: (parent.level + 1) as 2 | 3,
              position: Math.floor(rand() * 9000),
            };
      ops.push({
        kind: 'row.move',
        id: row.id,
        from: { parentId: row.parentId, level: row.level, position: row.position },
        to,
      });
    } else if (roll < 0.9 && row !== undefined) {
      ops.push({
        kind: 'row.update',
        id: row.id,
        fields: {
          name: { from: row.name, to: `${row.name}*` },
          pct: { from: row.pct, to: Math.floor(rand() * 100) },
        },
      });
    } else {
      const [x, y] = [pick(rows), pick(rows)];
      if (x !== undefined && y !== undefined && x.id !== y.id) {
        ops.push(dep(`fzdep-${Math.floor(rand() * 1e9).toString(36)}`.padEnd(10, 'x'), x.id, y.id));
      }
    }
    // Each round at its own time: rows deleted by different batches never share a deletion stamp.
    if (ops.length > 0) await apply(b, ops, { now: at(startMinute + round) });
  }
}

/**
 * Row numbers are compared everywhere else, but not here: a live row's number
 * never changes (no op sets it), so a row that history renumbered -- deleted,
 * its number taken, then restored under a new one -- keeps its new number
 * after a restore. Everything a person plans with is still exact.
 */
function withoutNums(c: ReturnType<typeof comparable>) {
  return { ...c, rows: c.rows.map(({ num: _n, ...row }) => row) };
}

describe('restore round trip, fuzzed', () => {
  for (const seed of [
    1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597, 2584, 4181, 6765, 10946,
  ]) {
    it(`seed ${seed}: any edit sequence restores to exactly the version`, async () => {
      const rand = rng(seed);
      const { b, versionA } = await stateA();
      await randomEdits(b, rand, 70);
      const a = withoutNums(comparable((await readVersion(db, b, versionA, at(120)))!.payload));
      const result = restored(await restore(b, versionA));
      expect(result.refused).toEqual([]);
      expect(withoutNums(comparable(await payload(b)))).toEqual(a);
    });
  }
});
