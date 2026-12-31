// db/timelinesOps.ts against a real PGlite store: the merge matrix, the
// idempotency ledger, rev ordering, the structural rules (depth, cycles,
// ancestors), restore numbering, person deletion, board duplication, the
// careful-mode fallback and the retention purge.
//
// REAL SQL, NO MOCKS. Every rule here is a promise about what a second person's
// tab will see, and a mocked database would only prove the mock agrees.
// Names are invented ("Harbour Intake", "Person A").

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import {
  SAY,
  applyBoardOps,
  applyWorkspaceOps,
  createBoard,
  lowestFree,
  purgeExpired,
  type ApplyOutcome,
} from './timelinesOps.ts';
import { opaqueActorId, readBoardPayload, readChanges, readWorkspace } from './timelines.ts';
import type {
  BoardCopyReset,
  TlBoardOp,
  TlOpResult,
  TlRow,
  TlWorkspaceOp,
} from '../src/domain/timelines.ts';
import type { LinkRefusal } from '../src/domain/timelinesLinks.ts';
import { LINK_CASES, LINK_CASE_DEPS, LINK_CASE_ROWS } from '../src/domain/timelinesLinks.cases.ts';

const NOW = '2026-12-18T10:00:00.000Z';
const ACTOR = 'auth0|person-a';

let db: PgDatabase;
let opSeq = 0;
const nextOpId = () => `op-test-${String(++opSeq).padStart(6, '0')}`;

beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.script(`
    DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_board_version; DELETE FROM tl_board;
    DELETE FROM tl_person; DELETE FROM tl_area; DELETE FROM tl_budget_group;
    UPDATE tl_workspace SET rev = 0, timezone = 'Europe/Rome', ado_base_url = NULL, ado_iteration_pattern = NULL;
  `);
});

function ok(outcome: ApplyOutcome): TlOpResult {
  if (outcome.status !== 'ok') throw new Error(`expected ok, got ${outcome.status}`);
  return outcome.result;
}

async function newBoard(name = 'Harbour Intake'): Promise<string> {
  const out = await createBoard(db, { opId: nextOpId(), name, from: null, actor: ACTOR, now: NOW });
  if (out.status !== 'ok') throw new Error('board not created');
  return out.board.id;
}

async function apply(
  boardId: string,
  ops: TlBoardOp[],
  opts: { baseRev?: number; opId?: string; canLink?: boolean; now?: string } = {},
): Promise<TlOpResult> {
  const rev = opts.baseRev ?? (await boardRev(boardId));
  return ok(
    await applyBoardOps(db, {
      boardId,
      batch: { opId: opts.opId ?? nextOpId(), baseRev: rev, ops },
      actor: ACTOR,
      canLinkQuotations: opts.canLink ?? true,
      now: opts.now ?? NOW,
    }),
  );
}

async function applyWs(ops: TlWorkspaceOp[], isAdmin = false): Promise<TlOpResult> {
  return ok(
    await applyWorkspaceOps(db, {
      batch: { opId: nextOpId(), baseRev: 0, ops },
      actor: ACTOR,
      isAdmin,
      now: NOW,
    }),
  );
}

async function boardRev(boardId: string): Promise<number> {
  const rows = await db.query<{ rev: number }>('SELECT rev FROM tl_board WHERE id = $1', [boardId]);
  return rows[0]?.rev ?? 0;
}

async function rowOf(id: string): Promise<TlRow> {
  const payload = await db.query<{ board_id: string }>(
    'SELECT board_id FROM tl_row WHERE id = $1',
    [id],
  );
  const board = await readBoardPayload(db, payload[0]!.board_id);
  const row = board!.rows.find((r) => r.id === id);
  if (row === undefined) throw new Error(`row ${id} not live`);
  return row;
}

const group = (id: string, position = 1000, extra: Partial<TlRow> = {}): TlBoardOp => ({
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

/** A board with group G (#1), items A (#2), B (#3) and sub-item A1 (#4) under A. */
async function seeded(): Promise<string> {
  const b = await newBoard();
  const r = await apply(b, [
    group('group-g1'),
    item('item-aaa', 'group-g1'),
    item('item-bbb', 'group-g1'),
    item('subitem-a1', 'item-aaa', 3),
  ]);
  expect(r.rejected).toEqual([]);
  return b;
}

describe('row.create', () => {
  it('assigns the lowest free number, keeps a free requested one and reassigns a taken one', async () => {
    const b = await newBoard();
    const r = await apply(b, [
      group('group-g1'),
      {
        kind: 'row.create',
        row: { id: 'group-g2', parentId: null, level: 1, position: 2, num: 7 },
      },
      {
        kind: 'row.create',
        row: { id: 'group-g3', parentId: null, level: 1, position: 3, num: 7 },
      },
    ]);
    expect(r.applied).toEqual([0, 1, 2]);
    expect(r.assigned).toEqual([
      { opIndex: 0, rowId: 'group-g1', num: 1 },
      { opIndex: 2, rowId: 'group-g3', num: 2 },
    ]);
    expect((await rowOf('group-g2')).num).toBe(7);
  });

  it('refuses a level that does not match its parent, and a parent that is gone', async () => {
    const b = await seeded();
    const r = await apply(b, [
      {
        kind: 'row.create',
        row: { id: 'bad-level', parentId: 'subitem-a1', level: 3, position: 1 },
      },
      { kind: 'row.create', row: { id: 'bad-group', parentId: 'group-g1', level: 1, position: 1 } },
      {
        kind: 'row.create',
        row: { id: 'bad-parent', parentId: 'nowhere-x', level: 2, position: 1 },
      },
    ]);
    expect(r.applied).toEqual([]);
    expect(r.rejected.map((x) => x.reason)).toEqual([SAY.depth, SAY.levelParent, SAY.parentGone]);
    expect(r.rev).toBe(await boardRev(b));
  });

  it('refuses reversed dates, unknown people and a DevOps id already on the board', async () => {
    const b = await seeded();
    await apply(b, [
      { kind: 'row.update', id: 'item-aaa', fields: { adoId: { from: null, to: 42 } } },
    ]);
    const r = await apply(b, [
      item('item-ccc', 'group-g1', 2, { start: '2026-03-10', end: '2026-03-02' }),
      item('item-ddd', 'group-g1', 2, { ownerId: 'person-nobody' }),
      item('item-eee', 'group-g1', 2, { adoId: 42 }),
    ]);
    expect(r.rejected.map((x) => x.reason)).toEqual([
      SAY.datesReversed,
      SAY.unknownPerson,
      SAY.adoTaken(2),
    ]);
  });
});

describe('the field merge matrix', () => {
  it('keeps both edits when two people change different fields of one row', async () => {
    const b = await seeded();
    const base = await boardRev(b);
    const first = await apply(
      b,
      [
        {
          kind: 'row.update',
          id: 'item-aaa',
          fields: { name: { from: 'Item item-aaa', to: 'Intake' } },
        },
      ],
      { baseRev: base },
    );
    const second = await apply(
      b,
      [{ kind: 'row.update', id: 'item-aaa', fields: { pct: { from: 0, to: 40 } } }],
      { baseRev: base },
    );
    expect(first.applied).toEqual([0]);
    expect(second.applied).toEqual([0]);
    expect(second.conflicts).toEqual([]);
    const row = await rowOf('item-aaa');
    expect(row).toMatchObject({ name: 'Intake', pct: 40, updatedRev: second.rev });
  });

  it('answers a same-field clash with the server value and leaves it in place', async () => {
    const b = await seeded();
    const base = await boardRev(b);
    await apply(
      b,
      [
        {
          kind: 'row.update',
          id: 'item-aaa',
          fields: { name: { from: 'Item item-aaa', to: 'Mine' } },
        },
      ],
      { baseRev: base },
    );
    const late = await apply(
      b,
      [
        {
          kind: 'row.update',
          id: 'item-aaa',
          fields: { name: { from: 'Item item-aaa', to: 'Yours' }, pct: { from: 0, to: 10 } },
        },
      ],
      { baseRev: base },
    );
    expect(late.conflicts).toEqual([
      { opIndex: 0, field: 'name', server: 'Mine', reason: 'changed' },
    ]);
    expect(late.applied).toEqual([0]);
    expect(await rowOf('item-aaa')).toMatchObject({ name: 'Mine', pct: 10 });
  });

  it('treats an edit that already landed as settled, and a full clash as not applied', async () => {
    const b = await seeded();
    await apply(b, [{ kind: 'row.update', id: 'item-aaa', fields: { pct: { from: 0, to: 50 } } }]);
    const revBefore = await boardRev(b);
    const same = await apply(b, [
      { kind: 'row.update', id: 'item-aaa', fields: { pct: { from: 0, to: 50 } } },
    ]);
    expect(same).toMatchObject({ applied: [0], conflicts: [], rev: revBefore });
    const clash = await apply(b, [
      { kind: 'row.update', id: 'item-aaa', fields: { pct: { from: 0, to: 60 } } },
    ]);
    expect(clash.applied).toEqual([]);
    expect(clash.conflicts).toEqual([{ opIndex: 0, field: 'pct', server: 50, reason: 'changed' }]);
    expect(clash.rev).toBe(revBefore);
  });

  it('compares tags as arrays', async () => {
    const b = await seeded();
    await apply(b, [
      { kind: 'row.update', id: 'item-aaa', fields: { tags: { from: [], to: ['infra', 'q3'] } } },
    ]);
    const clash = await apply(b, [
      {
        kind: 'row.update',
        id: 'item-aaa',
        fields: { tags: { from: ['q3', 'infra'], to: ['x'] } },
      },
    ]);
    expect(clash.conflicts[0]).toMatchObject({ field: 'tags', server: ['infra', 'q3'] });
    const fine = await apply(b, [
      {
        kind: 'row.update',
        id: 'item-aaa',
        fields: { tags: { from: ['infra', 'q3'], to: ['x'] } },
      },
    ]);
    expect(fine.applied).toEqual([0]);
    expect((await rowOf('item-aaa')).tags).toEqual(['x']);
  });

  it('answers an edit of a row someone deleted with `deleted` and the row', async () => {
    const b = await seeded();
    const base = await boardRev(b);
    await apply(b, [{ kind: 'row.delete', id: 'item-bbb' }], { baseRev: base });
    const edit = await apply(
      b,
      [{ kind: 'row.update', id: 'item-bbb', fields: { pct: { from: 0, to: 20 } } }],
      { baseRev: base },
    );
    expect(edit.applied).toEqual([]);
    expect(edit.conflicts).toHaveLength(1);
    expect(edit.conflicts[0]).toMatchObject({ opIndex: 0, field: null, reason: 'deleted' });
    expect((edit.conflicts[0]!.server as TlRow).id).toBe('item-bbb');
    const move = await apply(b, [
      {
        kind: 'row.move',
        id: 'item-bbb',
        from: { parentId: 'group-g1', level: 2, position: 1000 },
        to: { parentId: 'group-g1', level: 2, position: 5 },
      },
    ]);
    expect(move.conflicts[0]).toMatchObject({ reason: 'deleted' });
  });

  it('refuses to delete a row (or a descendant) changed after the client last synced', async () => {
    const b = await seeded();
    const base = await boardRev(b);
    await apply(b, [
      { kind: 'row.update', id: 'subitem-a1', fields: { pct: { from: 0, to: 30 } } },
    ]);
    const stale = await apply(b, [{ kind: 'row.delete', id: 'item-aaa' }], { baseRev: base });
    expect(stale.applied).toEqual([]);
    expect(stale.conflicts).toEqual([
      expect.objectContaining({ opIndex: 0, field: null, reason: 'changed' }),
    ]);
    const fresh = await apply(b, [{ kind: 'row.delete', id: 'item-aaa' }]);
    expect(fresh.applied).toEqual([0]);
  });

  it('lets a batch delete a row it edited itself earlier in the same batch', async () => {
    const b = await seeded();
    const r = await apply(b, [
      { kind: 'row.update', id: 'item-bbb', fields: { pct: { from: 0, to: 5 } } },
      { kind: 'row.delete', id: 'item-bbb' },
    ]);
    expect(r.applied).toEqual([0, 1]);
    expect(r.conflicts).toEqual([]);
  });
});

describe('idempotency and rev order', () => {
  it('answers a replayed opId with the stored result, replayed, and no second rev bump', async () => {
    const b = await seeded();
    const ops: TlBoardOp[] = [
      { kind: 'row.update', id: 'item-aaa', fields: { pct: { from: 0, to: 25 } } },
    ];
    const first = await apply(b, ops, { opId: 'op-replay-0001' });
    const changesAfterFirst = await db.query('SELECT * FROM tl_change');
    const again = await apply(b, ops, { opId: 'op-replay-0001' });
    expect(again).toEqual({ ...first, replayed: true });
    expect(first.replayed).toBe(false);
    expect(await boardRev(b)).toBe(first.rev);
    expect(await db.query('SELECT * FROM tl_change')).toHaveLength(changesAfterFirst.length);
  });

  it('refuses an opId already used on another board', async () => {
    const b1 = await seeded();
    const b2 = await newBoard('Beacon Rollout');
    await apply(b1, [group('group-zz')], { opId: 'op-shared-001' });
    const out = await applyBoardOps(db, {
      boardId: b2,
      batch: { opId: 'op-shared-001', baseRev: 0, ops: [group('group-yy')] },
      actor: ACTOR,
      canLinkQuotations: true,
      now: NOW,
    });
    expect(out.status).toBe('op-id-reused');
  });

  it('gives two sequential batches consecutive revs and a gapless feed', async () => {
    const b = await newBoard();
    const one = await apply(b, [group('group-g1'), group('group-g2', 2000)]);
    const two = await apply(b, [
      {
        kind: 'row.update',
        id: 'group-g1',
        fields: { name: { from: 'Group group-g1', to: 'Build' } },
      },
    ]);
    expect([one.rev, two.rev]).toEqual([1, 2]);
    const feed = await readChanges(db, 'board', b, 0);
    expect(feed!.reset).toBe(false);
    expect(feed!.changes.map((c) => [c.rev, c.seq, c.entity, c.op])).toEqual([
      [1, 0, 'row', 'create'],
      [1, 1, 'row', 'create'],
      [2, 0, 'row', 'update'],
    ]);
    expect(feed!.changes[2]).toMatchObject({
      actor: opaqueActorId(ACTOR),
      fields: { name: { from: 'Group group-g1', to: 'Build' } },
      after: { id: 'group-g1', name: 'Build', updatedRev: 2 },
    });
    expect(feed!.changes[0]!.opId).not.toBe(feed!.changes[2]!.opId);
  });

  it('keeps the rev and writes no change when nothing applied, but remembers the answer', async () => {
    const b = await seeded();
    const rev = await boardRev(b);
    const r = await apply(
      b,
      [{ kind: 'row.update', id: 'nowhere-1', fields: { pct: { from: 0, to: 1 } } }],
      {
        opId: 'op-nothing-01',
      },
    );
    expect(r).toMatchObject({ rev, applied: [], rejected: [{ opIndex: 0, reason: SAY.rowGone }] });
    expect(await db.query("SELECT op_id FROM tl_op WHERE op_id = 'op-nothing-01'")).toHaveLength(1);
  });

  it('answers not-found for a board that does not exist', async () => {
    const out = await applyBoardOps(db, {
      boardId: 'missing-board',
      batch: { opId: nextOpId(), baseRev: 0, ops: [group('group-g1')] },
      actor: ACTOR,
      canLinkQuotations: false,
      now: NOW,
    });
    expect(out.status).toBe('not-found');
  });
});

describe('dependencies', () => {
  const dep = (id: string, predId: string, succId: string): TlBoardOp => ({
    kind: 'dep.create',
    dep: { id, predId, succId, type: 'FS', lagDays: 0, strictness: null },
  });

  it('refuses a self link, a family link, a duplicate and a cycle', async () => {
    const b = await seeded();
    const r = await apply(b, [
      dep('dep-00001', 'item-aaa', 'item-bbb'),
      dep('dep-00002', 'item-bbb', 'item-bbb'),
      dep('dep-00003', 'group-g1', 'subitem-a1'),
      dep('dep-00004', 'item-aaa', 'item-bbb'),
      dep('dep-00005', 'item-bbb', 'item-aaa'),
    ]);
    expect(r.applied).toEqual([0]);
    expect(r.rejected.map((x) => x.reason)).toEqual([
      SAY.depSelf,
      SAY.depFamily,
      SAY.depDuplicate,
      SAY.depCycle,
    ]);
  });

  it('sees a loop through a group: a group cannot wait on a row that waits on its child', async () => {
    const b = await seeded();
    await apply(b, [group('group-g2', 2000), item('item-xxx', 'group-g2')]);
    expect((await apply(b, [dep('dep-00010', 'group-g1', 'item-xxx')])).applied).toEqual([0]);
    const loop = await apply(b, [dep('dep-00011', 'item-xxx', 'subitem-a1')]);
    expect(loop.rejected).toEqual([{ opIndex: 0, reason: SAY.depCycle }]);
  });

  // The same table src/features/timelines/engine/deps.test.ts runs against the
  // client's canDepend: the picker offers exactly what this applier accepts.
  describe('agrees with the client (shared case table)', () => {
    const SAY_OF: Record<LinkRefusal, string> = {
      self: SAY.depSelf,
      gone: SAY.depRowGone,
      family: SAY.depFamily,
      duplicate: SAY.depDuplicate,
      loop: SAY.depCycle,
    };
    async function caseBoard(): Promise<string> {
      const b = await newBoard();
      const built = await apply(b, [
        ...LINK_CASE_ROWS.map(
          (r, i): TlBoardOp => ({
            kind: 'row.create',
            row: {
              id: r.id,
              parentId: r.parentId,
              level: r.level,
              position: 1000 * (i + 1),
              name: r.id,
            },
          }),
        ),
        ...LINK_CASE_DEPS.map((d) => dep(d.id, d.predId, d.succId)),
        ...LINK_CASE_ROWS.filter((r) => r.deleted).map(
          (r): TlBoardOp => ({ kind: 'row.delete', id: r.id }),
        ),
      ]);
      expect(built.rejected).toEqual([]);
      return b;
    }
    it.each(LINK_CASES)('$name', async (c) => {
      const b = await caseBoard();
      const r = await apply(b, [dep('dep-case-01', c.predId, c.succId)]);
      if (c.expect === null) {
        expect(r.applied).toEqual([0]);
      } else {
        expect(r.rejected).toEqual([{ opIndex: 0, reason: SAY_OF[c.expect] }]);
      }
    });
  });

  it('updates with the merge rule and answers a vanished link as deleted', async () => {
    const b = await seeded();
    await apply(b, [dep('dep-00020', 'item-aaa', 'item-bbb')]);
    const up = await apply(b, [
      {
        kind: 'dep.update',
        id: 'dep-00020',
        fields: { lagDays: { from: 0, to: 2 }, type: { from: 'FS', to: 'SS' } },
      },
    ]);
    expect(up.applied).toEqual([0]);
    const payload = await readBoardPayload(db, b);
    expect(payload!.deps[0]).toMatchObject({ type: 'SS', lagDays: 2, strictness: null });
    const strictly = await apply(b, [
      {
        kind: 'dep.update',
        id: 'dep-00020',
        fields: { strictness: { from: null, to: 'strict' } },
      },
    ]);
    expect(strictly.applied).toEqual([0]);
    expect((await readBoardPayload(db, b))!.deps[0]).toMatchObject({ strictness: 'strict' });
    // A stale `from` is a field-level conflict, like the other dependency fields.
    const stale = await apply(b, [
      {
        kind: 'dep.update',
        id: 'dep-00020',
        fields: { strictness: { from: null, to: 'flexible' } },
      },
    ]);
    expect(stale.conflicts).toEqual([
      expect.objectContaining({ opIndex: 0, field: 'strictness', server: 'strict' }),
    ]);
    await apply(b, [{ kind: 'dep.delete', id: 'dep-00020' }]);
    const gone = await apply(b, [
      { kind: 'dep.update', id: 'dep-00020', fields: { lagDays: { from: 2, to: 3 } } },
    ]);
    expect(gone.conflicts).toEqual([{ opIndex: 0, field: null, server: null, reason: 'deleted' }]);
    const again = await apply(b, [{ kind: 'dep.delete', id: 'dep-00020' }]);
    expect(again.applied).toEqual([0]);
  });

  it('removes a deleted subtree’s links and records each removal', async () => {
    const b = await seeded();
    await apply(b, [dep('dep-00030', 'subitem-a1', 'item-bbb')]);
    const r = await apply(b, [{ kind: 'row.delete', id: 'item-aaa' }]);
    expect(r.applied).toEqual([0]);
    const feed = await readChanges(db, 'board', b, r.rev - 1);
    expect(feed!.changes.map((c) => [c.entity, c.entityId, c.op])).toEqual([
      ['row', 'item-aaa', 'delete'],
      ['row', 'subitem-a1', 'delete'],
      ['dependency', 'dep-00030', 'delete'],
    ]);
    expect((await readBoardPayload(db, b))!.deps).toEqual([]);
  });
});

describe('row.move', () => {
  it('moves a subtree and shifts every descendant level by the same delta', async () => {
    const b = await seeded();
    const r = await apply(b, [
      {
        kind: 'row.move',
        id: 'item-aaa',
        from: { parentId: 'group-g1', level: 2, position: 1000 },
        to: { parentId: null, level: 1, position: 5000 },
      },
    ]);
    expect(r.applied).toEqual([0]);
    expect(await rowOf('item-aaa')).toMatchObject({ parentId: null, level: 1, position: 5000 });
    expect(await rowOf('subitem-a1')).toMatchObject({ parentId: 'item-aaa', level: 2 });
    expect((await rowOf('item-aaa')).num).toBe(2);
  });

  it('refuses a move that would nest deeper than three levels, or into the row itself', async () => {
    const b = await seeded();
    const deep = await apply(b, [
      {
        kind: 'row.move',
        id: 'item-aaa',
        from: { parentId: 'group-g1', level: 2, position: 1000 },
        to: { parentId: 'item-bbb', level: 3, position: 1 },
      },
    ]);
    expect(deep.rejected).toEqual([{ opIndex: 0, reason: SAY.depth }]);
    const inside = await apply(b, [
      {
        kind: 'row.move',
        id: 'group-g1',
        from: { parentId: null, level: 1, position: 1000 },
        to: { parentId: 'item-aaa', level: 3, position: 1 },
      },
    ]);
    expect(inside.rejected).toHaveLength(1);
  });

  it('conflicts when someone else moved the row to another parent meanwhile', async () => {
    const b = await seeded();
    await apply(b, [group('group-g2', 2000)]);
    await apply(b, [
      {
        kind: 'row.move',
        id: 'item-bbb',
        from: { parentId: 'group-g1', level: 2, position: 1000 },
        to: { parentId: 'group-g2', level: 2, position: 1 },
      },
    ]);
    const late = await apply(b, [
      {
        kind: 'row.move',
        id: 'item-bbb',
        from: { parentId: 'group-g1', level: 2, position: 1000 },
        to: { parentId: 'group-g1', level: 2, position: 9 },
      },
    ]);
    // A whole-op conflict: the client replaces its row with the server's.
    expect(late.conflicts).toEqual([
      {
        opIndex: 0,
        field: null,
        server: expect.objectContaining({
          id: 'item-bbb',
          parentId: 'group-g2',
          level: 2,
          position: 1,
        }),
        reason: 'changed',
      },
    ]);
    expect(late.applied).toEqual([]);
  });

  it('drops a link that the move turned into a link to its own group', async () => {
    const b = await seeded();
    await apply(b, [
      {
        kind: 'dep.create',
        dep: {
          id: 'dep-00040',
          predId: 'item-bbb',
          succId: 'subitem-a1',
          type: 'FS',
          lagDays: 0,
          strictness: null,
        },
      },
    ]);
    const r = await apply(b, [
      {
        kind: 'row.move',
        id: 'subitem-a1',
        from: { parentId: 'item-aaa', level: 3, position: 1000 },
        to: { parentId: 'item-bbb', level: 3, position: 1 },
      },
    ]);
    expect(r.applied).toEqual([0]);
    expect((await readBoardPayload(db, b))!.deps).toEqual([]);
  });
});

describe('row.restore', () => {
  it('restores the row with the descendants deleted with it and renumbers a taken number', async () => {
    const b = await seeded();
    await apply(b, [{ kind: 'row.delete', id: 'item-aaa' }]);
    const add = await apply(b, [item('item-new', 'group-g1')]);
    expect(add.assigned).toEqual([{ opIndex: 0, rowId: 'item-new', num: 2 }]);
    const r = await apply(b, [{ kind: 'row.restore', id: 'item-aaa' }]);
    expect(r.applied).toEqual([0]);
    expect(r.assigned).toEqual([{ opIndex: 0, rowId: 'item-aaa', num: 5 }]);
    expect((await rowOf('item-aaa')).num).toBe(5);
    expect((await rowOf('subitem-a1')).num).toBe(4);
  });

  it('leaves out a descendant that was deleted separately before', async () => {
    const b = await seeded();
    await apply(b, [{ kind: 'row.delete', id: 'subitem-a1' }], { now: '2026-12-18T09:00:00.000Z' });
    await apply(b, [{ kind: 'row.delete', id: 'item-aaa' }]);
    await apply(b, [{ kind: 'row.restore', id: 'item-aaa' }]);
    const live = (await readBoardPayload(db, b))!.rows.map((r) => r.id);
    expect(live).toContain('item-aaa');
    expect(live).not.toContain('subitem-a1');
  });

  it('refuses to restore a row whose DevOps work item another live row has taken since', async () => {
    const b = await seeded();
    const link = (id: string, from: number | null, to: number | null): TlBoardOp => ({
      kind: 'row.update',
      id,
      fields: { adoId: { from, to } },
    });
    await apply(b, [link('item-aaa', null, 4242)]);
    await apply(b, [{ kind: 'row.delete', id: 'item-aaa' }]);
    expect((await apply(b, [link('item-bbb', null, 4242)])).applied).toEqual([0]);
    const r = await apply(b, [{ kind: 'row.restore', id: 'item-aaa' }]);
    expect(r.rejected).toEqual([{ opIndex: 0, reason: SAY.restoreAdoTaken(3) }]);
    const live = (await readBoardPayload(db, b))!.rows.map((x) => x.id);
    expect(live).not.toContain('item-aaa');
  });

  it('refuses to restore under a parent that is still deleted', async () => {
    const b = await seeded();
    await apply(b, [{ kind: 'row.delete', id: 'subitem-a1' }], { now: '2026-12-18T09:00:00.000Z' });
    await apply(b, [{ kind: 'row.delete', id: 'item-aaa' }]);
    const r = await apply(b, [{ kind: 'row.restore', id: 'subitem-a1' }]);
    expect(r.rejected).toEqual([{ opIndex: 0, reason: SAY.restoreParentFirst }]);
  });
});

describe('board ops, baselines and links', () => {
  it('copies the live rows into a baseline', async () => {
    const b = await seeded();
    await apply(b, [
      {
        kind: 'row.update',
        id: 'item-aaa',
        fields: { start: { from: null, to: '2026-03-02' }, end: { from: null, to: '2026-03-06' } },
      },
      { kind: 'row.delete', id: 'item-bbb' },
      { kind: 'baseline.create', id: 'baseline-1', name: 'Kick-off' },
    ]);
    const rows = await db.query<{ row_id: string; start_date: string | null }>(
      "SELECT row_id, start_date FROM tl_baseline_row WHERE baseline_id = 'baseline-1' ORDER BY row_id",
    );
    expect(rows.map((r) => r.row_id)).toEqual(['group-g1', 'item-aaa', 'subitem-a1']);
    expect(rows.find((r) => r.row_id === 'item-aaa')!.start_date).toBe('2026-03-02');
    expect((await readBoardPayload(db, b))!.baselines).toEqual([
      expect.objectContaining({ id: 'baseline-1', name: 'Kick-off' }),
    ]);
  });

  it('refuses quotation links without cockpit access and accepts them with it', async () => {
    const b = await seeded();
    const refused = await apply(b, [{ kind: 'link.add', projectId: 'prj-01' }], { canLink: false });
    expect(refused.rejected).toEqual([{ opIndex: 0, reason: SAY.linkNeedsCockpit }]);
    const fine = await apply(b, [
      { kind: 'link.add', projectId: 'prj-01' },
      { kind: 'link.add', projectId: 'prj-02' },
    ]);
    expect(fine.applied).toEqual([0, 1]);
    expect((await readBoardPayload(db, b))!.links.map((l) => [l.projectId, l.position])).toEqual([
      ['prj-01', 0],
      ['prj-02', 1],
    ]);
    await apply(b, [{ kind: 'link.remove', projectId: 'prj-01' }]);
    expect((await readBoardPayload(db, b))!.links.map((l) => l.projectId)).toEqual(['prj-02']);
  });

  it('makes an archived board read-only and a deleted one refuse all but restore', async () => {
    const b = await seeded();
    await apply(b, [{ kind: 'board.archive' }]);
    const r = await apply(b, [
      { kind: 'row.update', id: 'item-aaa', fields: { pct: { from: 0, to: 1 } } },
    ]);
    expect(r.rejected).toEqual([{ opIndex: 0, reason: SAY.boardArchived }]);
    await apply(b, [{ kind: 'board.delete' }]);
    expect(await readBoardPayload(db, b)).toBeNull();
    const blocked = await apply(b, [
      { kind: 'board.update', fields: { name: { from: 'Harbour Intake', to: 'X' } } },
    ]);
    expect(blocked.rejected).toEqual([{ opIndex: 0, reason: SAY.boardDeleted }]);
    const back = await apply(b, [{ kind: 'board.restore' }]);
    expect(back.applied).toEqual([0]);
    const payload = await readBoardPayload(db, b);
    expect(payload!.board).toMatchObject({ archivedAt: null, deletedAt: null, rev: back.rev });
  });

  it('checks every key contact against the people list and records the board in the feed', async () => {
    const b = await seeded();
    await applyWs([{ kind: 'person.create', person: { id: 'person-aa', name: 'Person A' } }]);
    for (const field of ['functionalContactId', 'backendContactId', 'frontendContactId']) {
      const bad = await apply(b, [
        { kind: 'board.update', fields: { [field]: { from: null, to: 'person-zz' } } },
      ]);
      expect(bad.rejected).toEqual([{ opIndex: 0, reason: SAY.unknownContact }]);
    }
    const good = await apply(b, [
      {
        kind: 'board.update',
        fields: {
          functionalContactId: { from: null, to: 'person-aa' },
          frontendContactId: { from: null, to: 'person-aa' },
          dependencyMode: { from: 'flexible', to: 'strict' },
        },
      },
    ]);
    expect(good.applied).toEqual([0]);
    const feed = await readChanges(db, 'board', b, good.rev - 1);
    expect(feed!.changes[0]).toMatchObject({
      entity: 'board',
      after: {
        functionalContactId: 'person-aa',
        backendContactId: null,
        frontendContactId: 'person-aa',
        dependencyMode: 'strict',
        rev: good.rev,
      },
    });
    const stored = await db.query<{ lead_id: string | null; frontend_contact_id: string | null }>(
      'SELECT lead_id, frontend_contact_id FROM tl_board WHERE id = $1',
      [b],
    );
    // The retired lead_id is neither read nor written.
    expect(stored).toEqual([{ lead_id: null, frontend_contact_id: 'person-aa' }]);
  });

  it('merges two people editing different key contacts, and conflicts on the same one', async () => {
    const b = await seeded();
    await applyWs([
      { kind: 'person.create', person: { id: 'person-aa', name: 'Person A' } },
      { kind: 'person.create', person: { id: 'person-bb', name: 'Person B' } },
    ]);
    const one = await apply(b, [
      { kind: 'board.update', fields: { functionalContactId: { from: null, to: 'person-aa' } } },
    ]);
    const two = await apply(b, [
      { kind: 'board.update', fields: { backendContactId: { from: null, to: 'person-bb' } } },
    ]);
    expect([one.applied, two.applied]).toEqual([[0], [0]]);
    const late = await apply(b, [
      { kind: 'board.update', fields: { functionalContactId: { from: null, to: 'person-bb' } } },
    ]);
    expect(late.applied).toEqual([]);
    expect((await readBoardPayload(db, b))!.board).toMatchObject({
      functionalContactId: 'person-aa',
      backendContactId: 'person-bb',
      frontendContactId: null,
    });
  });
});

describe('careful mode', () => {
  it('rejects the one op a table constraint refuses and still applies the rest', async () => {
    const b = await seeded();
    const r = await apply(b, [
      { kind: 'row.update', id: 'item-aaa', fields: { pct: { from: 0, to: 15 } } },
      // Past the 255-character CHECK: the wire would refuse it, the table must too.
      {
        kind: 'row.update',
        id: 'item-bbb',
        fields: { name: { from: 'Item item-bbb', to: 'x'.repeat(300) } },
      },
      { kind: 'row.update', id: 'subitem-a1', fields: { pct: { from: 0, to: 35 } } },
    ]);
    expect(r.applied).toEqual([0, 2]);
    expect(r.rejected).toEqual([{ opIndex: 1, reason: SAY.constraint }]);
    expect((await rowOf('item-aaa')).pct).toBe(15);
    expect((await rowOf('subitem-a1')).pct).toBe(35);
    expect((await rowOf('item-bbb')).name).toBe('Item item-bbb');
    const feed = await readChanges(db, 'board', b, r.rev - 1);
    expect(feed!.changes.map((c) => c.entityId)).toEqual(['item-aaa', 'subitem-a1']);
  });
});

describe('workspace ops', () => {
  it('reassigns owners, co-owners and key contacts on person.delete, clearing a co-owner equal to the new owner', async () => {
    const b = await seeded();
    const w = await applyWs([
      { kind: 'person.create', person: { id: 'person-aa', name: 'Person A' } },
      { kind: 'person.create', person: { id: 'person-bb', name: 'Person B' } },
      { kind: 'person.create', person: { id: 'person-cc', name: 'Person C' } },
    ]);
    expect(w.applied).toEqual([0, 1, 2]);
    await apply(b, [
      {
        kind: 'board.update',
        fields: {
          functionalContactId: { from: null, to: 'person-aa' },
          backendContactId: { from: null, to: 'person-cc' },
          frontendContactId: { from: null, to: 'person-aa' },
        },
      },
      {
        kind: 'row.update',
        id: 'item-aaa',
        fields: {
          ownerId: { from: null, to: 'person-aa' },
          coOwnerId: { from: null, to: 'person-bb' },
        },
      },
      {
        kind: 'row.update',
        id: 'item-bbb',
        fields: {
          ownerId: { from: null, to: 'person-bb' },
          coOwnerId: { from: null, to: 'person-aa' },
        },
      },
      {
        kind: 'row.update',
        id: 'subitem-a1',
        fields: {
          ownerId: { from: null, to: 'person-cc' },
          coOwnerId: { from: null, to: 'person-aa' },
        },
      },
    ]);
    const revBefore = await boardRev(b);
    const del = await applyWs([
      { kind: 'person.delete', id: 'person-aa', reassignTo: 'person-bb' },
    ]);
    expect(del.applied).toEqual([0]);
    expect(await rowOf('item-aaa')).toMatchObject({ ownerId: 'person-bb', coOwnerId: null });
    expect(await rowOf('item-bbb')).toMatchObject({ ownerId: 'person-bb', coOwnerId: null });
    expect(await rowOf('subitem-a1')).toMatchObject({
      ownerId: 'person-cc',
      coOwnerId: 'person-bb',
    });
    const payload = await readBoardPayload(db, b);
    expect(payload!.board).toMatchObject({
      functionalContactId: 'person-bb',
      backendContactId: 'person-cc',
      frontendContactId: 'person-bb',
      rev: revBefore + 1,
    });
    expect(payload!.rev).toBe(revBefore + 1);
    const feed = await readChanges(db, 'board', b, revBefore);
    expect(feed!.changes.map((c) => [c.entity, c.entityId])).toEqual([
      ['row', 'item-aaa'],
      ['row', 'item-bbb'],
      ['row', 'subitem-a1'],
      ['board', b],
    ]);
    // One board entry naming each role that moved, and only those.
    expect(feed!.changes[3]!.fields).toEqual({
      functionalContactId: { from: 'person-aa', to: 'person-bb' },
      frontendContactId: { from: 'person-aa', to: 'person-bb' },
    });
    const ws = await readWorkspace(db);
    expect(ws.people.map((p) => p.id)).toEqual(['person-bb', 'person-cc']);
    expect(ws.wrev).toBe(del.rev);
    const wsFeed = await readChanges(db, 'workspace', 'default', del.rev - 1);
    expect(wsFeed!.changes).toEqual([
      expect.objectContaining({
        entity: 'person',
        entityId: 'person-aa',
        op: 'delete',
        after: null,
      }),
    ]);
  });

  it('refuses a duplicate person name, an unknown reassignee and settings from a non-admin', async () => {
    await applyWs([{ kind: 'person.create', person: { id: 'person-aa', name: 'Person A' } }]);
    const r = await applyWs([
      { kind: 'person.create', person: { id: 'person-a2', name: 'person a' } },
      { kind: 'person.delete', id: 'person-aa', reassignTo: 'person-zz' },
      {
        kind: 'settings.update',
        fields: { timezone: { from: 'Europe/Rome', to: 'Europe/London' } },
      },
    ]);
    expect(r.rejected.map((x) => x.reason)).toEqual([
      SAY.personNameTaken,
      SAY.reassignUnknown,
      SAY.settingsAdminOnly,
    ]);
    const admin = await applyWs(
      [
        {
          kind: 'settings.update',
          fields: { timezone: { from: 'Europe/Rome', to: 'Europe/London' } },
        },
      ],
      true,
    );
    expect(admin.applied).toEqual([0]);
    expect((await readWorkspace(db)).settings.timezone).toBe('Europe/London');
  });

  it('an admin sets the iteration path pattern; a non-admin is refused; a stale edit conflicts', async () => {
    const PATTERN = 'Programme\\{yyyy}\\{pp}\\{sprint}';
    const set = (from: string | null, to: string | null, isAdmin: boolean) =>
      applyWs(
        [{ kind: 'settings.update', fields: { adoIterationPattern: { from, to } } }],
        isAdmin,
      );

    const reader = await set(null, PATTERN, false);
    expect(reader.rejected.map((x) => x.reason)).toEqual([SAY.settingsAdminOnly]);
    expect((await readWorkspace(db)).settings.adoIterationPattern).toBeNull();

    const admin = await set(null, PATTERN, true);
    expect(admin.applied).toEqual([0]);
    const ws = await readWorkspace(db);
    expect(ws.settings).toMatchObject({ adoIterationPattern: PATTERN, adoBaseUrl: null });
    const feed = await readChanges(db, 'workspace', 'default', admin.rev - 1);
    expect(feed!.changes).toEqual([expect.objectContaining({ entity: 'settings', op: 'update' })]);

    // A second admin who still saw null and wants something else.
    const stale = await set(null, 'Other\\{pp}\\{sprint}', true);
    expect(stale.applied).toEqual([]);
    expect(stale.conflicts).toEqual([
      { opIndex: 0, field: 'adoIterationPattern', server: PATTERN, reason: 'changed' },
    ]);
    expect((await readWorkspace(db)).settings.adoIterationPattern).toBe(PATTERN);

    const cleared = await set(PATTERN, null, true);
    expect(cleared.applied).toEqual([0]);
    expect((await readWorkspace(db)).settings.adoIterationPattern).toBeNull();
  });

  it('clears an area from its people and a budget group from its boards', async () => {
    const b = await seeded();
    await applyWs([
      { kind: 'area.create', area: { id: 'area-0001', name: 'Data', position: 1 } },
      { kind: 'person.create', person: { id: 'person-aa', name: 'Person A', areaId: 'area-0001' } },
      {
        kind: 'budgetGroup.create',
        group: { id: 'budget-001', name: 'Run', plannedMdTenths: 100 },
      },
    ]);
    await apply(b, [
      { kind: 'board.update', fields: { budgetGroupId: { from: null, to: 'budget-001' } } },
    ]);
    const rev = await boardRev(b);
    const r = await applyWs([
      { kind: 'area.delete', id: 'area-0001' },
      { kind: 'budgetGroup.delete', id: 'budget-001' },
    ]);
    expect(r.applied).toEqual([0, 1]);
    const ws = await readWorkspace(db);
    expect(ws.people[0]!.areaId).toBeNull();
    expect(ws.areas).toEqual([]);
    expect(ws.budgetGroups).toEqual([]);
    const payload = await readBoardPayload(db, b);
    expect(payload!.board.budgetGroupId).toBeNull();
    expect(payload!.rev).toBe(rev + 1);
  });
});

describe('createBoard', () => {
  it('names a blank board uniquely and replays its opId', async () => {
    const one = await createBoard(db, {
      opId: 'op-create-01',
      name: 'Harbour Intake',
      from: null,
      actor: ACTOR,
      now: NOW,
    });
    const two = await createBoard(db, {
      opId: 'op-create-02',
      name: 'harbour intake',
      from: null,
      actor: ACTOR,
      now: NOW,
    });
    const again = await createBoard(db, {
      opId: 'op-create-01',
      name: 'Other',
      from: null,
      actor: ACTOR,
      now: NOW,
    });
    if (one.status !== 'ok' || two.status !== 'ok' || again.status !== 'ok')
      throw new Error('not ok');
    expect(one.board).toMatchObject({
      name: 'Harbour Intake',
      rev: 0,
      dependencyMode: 'flexible',
      workingDays: 31,
    });
    expect(two.board.name).toBe('harbour intake (2)');
    expect(two.board.position).toBe(one.board.position + 1000);
    expect(again).toEqual({ status: 'ok', board: one.board, replayed: true });
  });

  it('duplicates rows with new ids, remaps parents and internal links, drops DevOps ids and baselines', async () => {
    const b = await seeded();
    await apply(b, [
      { kind: 'row.update', id: 'item-aaa', fields: { adoId: { from: null, to: 77 } } },
      {
        kind: 'dep.create',
        dep: {
          id: 'dep-00050',
          predId: 'subitem-a1',
          succId: 'item-bbb',
          type: 'SS',
          lagDays: 3,
          strictness: 'strict',
        },
      },
      { kind: 'baseline.create', id: 'baseline-2', name: 'Plan' },
    ]);
    const out = await createBoard(db, {
      opId: nextOpId(),
      name: 'Harbour Intake',
      from: { boardId: b, withRows: true },
      actor: ACTOR,
      now: NOW,
    });
    if (out.status !== 'ok') throw new Error('not ok');
    expect(out.board.name).toBe('Harbour Intake (copy)');
    const copy = await readBoardPayload(db, out.board.id);
    const orig = await readBoardPayload(db, b);
    expect(copy!.rows).toHaveLength(4);
    expect(copy!.rows.every((r) => !orig!.rows.some((o) => o.id === r.id))).toBe(true);
    expect(copy!.rows.every((r) => r.adoId === null)).toBe(true);
    const byNum = new Map(copy!.rows.map((r) => [r.num, r]));
    expect(byNum.get(4)!.parentId).toBe(byNum.get(2)!.id);
    expect(copy!.deps).toEqual([
      expect.objectContaining({
        predId: byNum.get(4)!.id,
        succId: byNum.get(3)!.id,
        type: 'SS',
        lagDays: 3,
        strictness: 'strict',
      }),
    ]);
    expect(copy!.baselines).toEqual([]);

    const groupsOnly = await createBoard(db, {
      opId: nextOpId(),
      name: 'Skeleton',
      from: { boardId: b, withRows: false },
      actor: ACTOR,
      now: NOW,
    });
    if (groupsOnly.status !== 'ok') throw new Error('not ok');
    const skeleton = await readBoardPayload(db, groupsOnly.board.id);
    expect(skeleton!.rows.map((r) => r.level)).toEqual([1]);
    expect(skeleton!.deps).toEqual([]);
  });

  describe('reset on duplicate', () => {
    /** A dated, owned, progressed board with a link, a milestone and a container override. */
    async function filled(): Promise<string> {
      await applyWs([
        { kind: 'person.create', person: { id: 'person-aa', name: 'Person A' } },
        { kind: 'person.create', person: { id: 'person-bb', name: 'Person B' } },
      ]);
      const b = await seeded();
      await apply(b, [
        {
          kind: 'row.update',
          id: 'item-bbb',
          fields: {
            ownerId: { from: null, to: 'person-aa' },
            coOwnerId: { from: null, to: 'person-bb' },
            start: { from: null, to: '2026-03-02' },
            end: { from: null, to: '2026-03-06' },
            status: { from: 'not-started', to: 'done' },
            pct: { from: 0, to: 100 },
            effortTenths: { from: null, to: 50 },
            tags: { from: [], to: ['x'] },
            milestone: { from: false, to: true },
          },
        },
        {
          kind: 'row.update',
          id: 'subitem-a1',
          fields: {
            start: { from: null, to: '2026-03-02' },
            end: { from: null, to: '2026-03-04' },
            status: { from: 'not-started', to: 'in-progress' },
            pct: { from: 0, to: 40 },
          },
        },
        {
          kind: 'row.update',
          id: 'item-aaa',
          fields: { statusOverride: { from: null, to: 'on-hold' } },
        },
        {
          kind: 'dep.create',
          dep: {
            id: 'dep-00060',
            predId: 'subitem-a1',
            succId: 'item-bbb',
            type: 'SS',
            lagDays: 3,
            strictness: 'strict',
          },
        },
      ]);
      return b;
    }
    async function copyOf(b: string, withRows: boolean, reset?: BoardCopyReset) {
      const out = await createBoard(db, {
        opId: nextOpId(),
        name: 'Template',
        from: reset === undefined ? { boardId: b, withRows } : { boardId: b, withRows, reset },
        actor: ACTOR,
        now: NOW,
      });
      if (out.status !== 'ok') throw new Error('not ok');
      return (await readBoardPayload(db, out.board.id))!;
    }
    const byNum = (p: { rows: TlRow[] }, n: number) => p.rows.find((r) => r.num === n)!;

    it('with no flag ticked gives the same copy as before', async () => {
      const b = await filled();
      const orig = await readBoardPayload(db, b);
      const none = await copyOf(b, true, { dates: false, owners: false, progress: false });
      const plain = await copyOf(b, true);
      for (const copy of [none, plain]) {
        expect(
          copy.rows.map((r) => ({ ...r, id: '', boardId: '', parentId: '', updatedRev: 0 })),
        ).toEqual(
          orig!.rows.map((r) => ({ ...r, id: '', boardId: '', parentId: '', updatedRev: 0 })),
        );
      }
    });

    it('clears dates only, and keeps rows, effort, tags, milestone flags and every link', async () => {
      const b = await filled();
      const orig = await readBoardPayload(db, b);
      const copy = await copyOf(b, true, { dates: true, owners: false, progress: false });
      expect(copy.rows).toHaveLength(orig!.rows.length);
      expect(copy.rows.every((r) => r.start === null && r.end === null)).toBe(true);
      expect(byNum(copy, 3)).toMatchObject({
        ownerId: 'person-aa',
        status: 'done',
        pct: 100,
        effortTenths: 50,
        tags: ['x'],
        milestone: true,
        name: byNum(orig!, 3).name,
      });
      expect(copy.deps).toEqual([
        expect.objectContaining({
          predId: byNum(copy, 4).id,
          succId: byNum(copy, 3).id,
          type: 'SS',
          lagDays: 3,
          strictness: 'strict',
        }),
      ]);
      expect(byNum(copy, 4).parentId).toBe(byNum(copy, 2).id);
    });

    it('clears owners and co-owners but not the key contacts', async () => {
      const b = await filled();
      await apply(b, [
        {
          kind: 'board.update',
          fields: {
            functionalContactId: { from: null, to: 'person-aa' },
            frontendContactId: { from: null, to: 'person-bb' },
          },
        },
      ]);
      const copy = await copyOf(b, true, { dates: false, owners: true, progress: false });
      expect(copy.rows.every((r) => r.ownerId === null && r.coOwnerId === null)).toBe(true);
      expect(byNum(copy, 3).start).toBe('2026-03-02');
      expect(copy.board).toMatchObject({
        functionalContactId: 'person-aa',
        backendContactId: null,
        frontendContactId: 'person-bb',
      });
    });

    it('clears progress including a container override', async () => {
      const b = await filled();
      const copy = await copyOf(b, true, { dates: false, owners: false, progress: true });
      expect(
        copy.rows.every(
          (r) => r.status === 'not-started' && r.statusOverride === null && r.pct === 0,
        ),
      ).toBe(true);
      expect(byNum(copy, 3).end).toBe('2026-03-06');
    });

    it('combines with Groups only', async () => {
      const b = await filled();
      const copy = await copyOf(b, false, { dates: true, owners: true, progress: true });
      expect(copy.rows.map((r) => r.level)).toEqual([1]);
      expect(copy.deps).toEqual([]);
    });
  });

  it('answers not-found for a missing source', async () => {
    const out = await createBoard(db, {
      opId: nextOpId(),
      name: 'Copy',
      from: { boardId: 'missing-board', withRows: true },
      actor: ACTOR,
      now: NOW,
    });
    expect(out.status).toBe('not-found');
  });
});

describe('purgeExpired', () => {
  it('drops old feed entries, old answers and long-deleted rows and boards, and nothing younger', async () => {
    const keep = await seeded();
    const gone = await newBoard('Beacon Rollout');
    const old = '2026-09-01T00:00:00.000Z';
    await apply(keep, [{ kind: 'row.delete', id: 'item-bbb' }], { now: old, opId: 'op-old-00001' });
    await apply(keep, [{ kind: 'row.delete', id: 'subitem-a1' }]);
    await apply(gone, [{ kind: 'board.delete' }], { now: old });
    const counts = await purgeExpired(db, new Date('2026-12-18T12:00:00.000Z'));
    expect(counts.boards).toBe(1);
    expect(counts.rows).toBe(1);
    expect(counts.ops).toBeGreaterThanOrEqual(1);
    expect(await db.query("SELECT id FROM tl_row WHERE id = 'item-bbb'")).toEqual([]);
    expect(await db.query("SELECT id FROM tl_row WHERE id = 'subitem-a1'")).toHaveLength(1);
    expect(await db.query('SELECT id FROM tl_board WHERE id = $1', [gone])).toEqual([]);
    expect(await db.query("SELECT op_id FROM tl_op WHERE op_id = 'op-old-00001'")).toEqual([]);
    expect(await db.query('SELECT 1 FROM tl_change WHERE scope_id = $1', [gone])).toEqual([]);
  });

  it('removes time machine versions past 30 days and keeps younger ones', async () => {
    const b = await newBoard();
    // Three sessions (each more than 30 minutes apart), each opening a version.
    await apply(b, [group('group-g1')], { now: '2026-11-17T09:00:00.000Z' }); // 31 days before
    await apply(b, [group('group-g2', 2000)], { now: '2026-11-19T12:00:00.000Z' }); // 29 days before
    await apply(b, [group('group-g3', 3000)], { now: '2026-12-18T09:00:00.000Z' });
    const counts = await purgeExpired(db, new Date('2026-12-18T12:00:00.000Z'));
    expect(counts.versions).toBe(1);
    expect(counts.versionBytes).toBeGreaterThan(0);
    const left = await db.query<{ taken_at: string }>(
      'SELECT taken_at FROM tl_board_version WHERE board_id = $1 ORDER BY taken_at',
      [b],
    );
    expect(left.map((v) => v.taken_at)).toEqual([
      '2026-11-19T12:00:00.000Z',
      '2026-12-18T09:00:00.000Z',
    ]);
  });

  it('removes feed entries past 90 days', async () => {
    const b = await newBoard();
    await apply(b, [group('group-g1')], { now: '2026-08-01T00:00:00.000Z' });
    await apply(b, [group('group-g2', 2000)]);
    const counts = await purgeExpired(db, new Date('2026-12-18T12:00:00.000Z'));
    expect(counts.changes).toBe(1);
    expect((await readChanges(db, 'board', b, 0))!.reset).toBe(true);
    expect((await readChanges(db, 'board', b, 1))!.changes).toHaveLength(1);
  });
});

describe('lowestFree', () => {
  it('finds the first gap', () => {
    expect(lowestFree(new Set())).toBe(1);
    expect(lowestFree(new Set([1, 2, 4]))).toBe(3);
  });
});
