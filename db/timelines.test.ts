// db/timelines.ts against a real PGlite store: the mapping, the board payload
// (live rows only), the change feed's reset rule, the activity log's actor
// names (never an address), baselines, the portfolio and the export read.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import {
  actorDisplayName,
  listBoards,
  parseCursor,
  readActivity,
  readBaselineRows,
  readBoardForExport,
  readBoardPayload,
  readChanges,
  readLinksByBoard,
  readLiveRowsByBoard,
  readPortfolio,
  readWorkspace,
  tagsFromDb,
  tagsToDb,
} from './timelines.ts';
import { applyBoardOps, applyWorkspaceOps, createBoard } from './timelinesOps.ts';
import type { TlBoardOp } from '../src/domain/timelines.ts';

const NOW = '2026-12-18T10:00:00.000Z';
let db: PgDatabase;
let seq = 0;
const opId = () => `op-read-${String(++seq).padStart(6, '0')}`;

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
    DELETE FROM app_user WHERE sub LIKE 'auth0|tl-%';
    UPDATE tl_workspace SET rev = 0, ado_iteration_pattern = NULL;
  `);
});

async function board(name = 'Harbour Intake'): Promise<string> {
  const out = await createBoard(db, { opId: opId(), name, from: null, actor: null, now: NOW });
  if (out.status !== 'ok') throw new Error('no board');
  return out.board.id;
}

async function apply(
  boardId: string,
  ops: TlBoardOp[],
  actor: string | null = 'auth0|tl-jane',
  now = NOW,
) {
  const rev = (
    await db.query<{ rev: number }>('SELECT rev FROM tl_board WHERE id = $1', [boardId])
  )[0]!.rev;
  const out = await applyBoardOps(db, {
    boardId,
    batch: { opId: opId(), baseRev: rev, ops },
    actor,
    canLinkQuotations: true,
    now,
  });
  if (out.status !== 'ok') throw new Error(out.status);
  return out.result;
}

const g = (id: string, extra: Record<string, unknown> = {}): TlBoardOp => ({
  kind: 'row.create',
  row: { id, parentId: null, level: 1, position: 1000, name: `Group ${id}`, ...extra },
});
const it2 = (id: string, parentId: string, extra: Record<string, unknown> = {}): TlBoardOp => ({
  kind: 'row.create',
  row: { id, parentId, level: 2, position: 1000, name: `Item ${id}`, ...extra },
});

describe('mappers', () => {
  it('round-trips tags through the joined text', () => {
    expect(tagsFromDb('')).toEqual([]);
    expect(tagsFromDb('a; b;;c ')).toEqual(['a', 'b', 'c']);
    expect(tagsFromDb(tagsToDb(['infra', 'q3']))).toEqual(['infra', 'q3']);
  });

  it('names an actor without ever showing the address', () => {
    expect(actorDisplayName(null, false, null)).toBe('Import');
    expect(actorDisplayName('auth0|gone', false, null)).toBe('Former user');
    expect(actorDisplayName('auth0|x', true, 'jane.doe@example.test')).toBe('Jane Doe');
    expect(actorDisplayName('auth0|x', true, 'ANNA_MARIA-ROSSI2@example.test')).toBe(
      'Anna Maria Rossi2',
    );
    expect(actorDisplayName('auth0|x', true, null)).toBe('Unnamed user');
    expect(actorDisplayName('auth0|x', true, '123@example.test')).toBe('Unnamed user');
  });

  it('parses a cursor and refuses anything else', () => {
    expect(parseCursor('12:3')).toEqual({ rev: 12, seq: 3 });
    expect(parseCursor('12')).toBeNull();
    expect(parseCursor("1:1' OR 1=1")).toBeNull();
  });
});

describe('boards and payloads', () => {
  it('lists live boards in order, flags archived ones and hides deleted ones', async () => {
    const a = await board('Harbour Intake');
    const b = await board('Beacon Rollout');
    const c = await board('Cinder Migration');
    await apply(b, [{ kind: 'board.archive' }]);
    await apply(c, [{ kind: 'board.delete' }]);
    const list = await listBoards(db);
    expect(list.map((x) => x.id)).toEqual([a, b]);
    expect(list[1]!.archivedAt).toBe(NOW);
  });

  it('serves live rows, live links between them, baselines and quotation links', async () => {
    const b = await board();
    await apply(b, [
      g('group-g1', { tags: ['infra', 'q3'], start: '2026-03-02', end: '2026-03-06' }),
      it2('item-aaa', 'group-g1'),
      it2('item-bbb', 'group-g1'),
      {
        kind: 'dep.create',
        dep: {
          id: 'dep-00001',
          predId: 'item-aaa',
          succId: 'item-bbb',
          type: 'FS',
          lagDays: 1,
          strictness: null,
        },
      },
      { kind: 'baseline.create', id: 'baseline-1', name: 'Kick-off' },
      { kind: 'link.add', projectId: 'prj-02' },
    ]);
    await apply(b, [{ kind: 'row.delete', id: 'item-bbb' }]);
    const payload = await readBoardPayload(db, b);
    expect(payload!.rev).toBe(2);
    expect(payload!.rows.map((r) => r.id)).toEqual(['group-g1', 'item-aaa']);
    expect(payload!.rows[0]).toMatchObject({
      tags: ['infra', 'q3'],
      start: '2026-03-02',
      end: '2026-03-06',
      level: 1,
      num: 1,
    });
    expect(payload!.deps).toEqual([]);
    expect(payload!.baselines.map((x) => x.name)).toEqual(['Kick-off']);
    expect(payload!.links).toEqual([{ projectId: 'prj-02', position: 0, linkedAt: NOW }]);
    expect(await readBoardPayload(db, 'missing-board')).toBeNull();
    expect((await readLinksByBoard(db)).get(b)).toEqual(['prj-02']);
    expect((await readLiveRowsByBoard(db)).get(b)!.map((r) => r.id)).toEqual([
      'group-g1',
      'item-aaa',
    ]);
  });

  it('reads a baseline of its own board only', async () => {
    const b = await board();
    const other = await board('Beacon Rollout');
    await apply(b, [
      g('group-g1', { pct: 40 }),
      { kind: 'baseline.create', id: 'baseline-1', name: 'Plan' },
    ]);
    const got = await readBaselineRows(db, b, 'baseline-1');
    expect(got!.rows).toEqual([
      {
        rowId: 'group-g1',
        start: null,
        end: null,
        effortTenths: null,
        status: 'not-started',
        pct: 40,
      },
    ]);
    expect(await readBaselineRows(db, other, 'baseline-1')).toBeNull();
  });
});

describe('the change feed', () => {
  it('serves what came after `since`, nothing when current, and reset when ahead', async () => {
    const b = await board();
    await apply(b, [g('group-g1')]);
    await apply(b, [g('group-g2')]);
    const all = await readChanges(db, 'board', b, 0);
    expect(all).toMatchObject({ rev: 2, reset: false });
    expect(all!.changes.map((c) => c.rev)).toEqual([1, 2]);
    expect(await readChanges(db, 'board', b, 2)).toEqual({ rev: 2, changes: [], reset: false });
    expect(await readChanges(db, 'board', b, 9)).toEqual({ rev: 2, changes: [], reset: true });
    expect(await readChanges(db, 'board', 'missing-board', 0)).toBeNull();
  });

  it('answers reset when the retained feed has lost the client’s starting point', async () => {
    const b = await board();
    await apply(b, [g('group-g1')]);
    await apply(b, [g('group-g2')]);
    await apply(b, [g('group-g3')]);
    await db.query("DELETE FROM tl_change WHERE scope = 'board' AND scope_id = $1 AND rev = 1", [
      b,
    ]);
    expect((await readChanges(db, 'board', b, 0))!.reset).toBe(true);
    expect((await readChanges(db, 'board', b, 1))!.changes.map((c) => c.rev)).toEqual([2, 3]);
  });

  it('keeps answering for a soft-deleted board so an open tab learns of it', async () => {
    const b = await board();
    await apply(b, [g('group-g1')]);
    await apply(b, [{ kind: 'board.delete' }]);
    const feed = await readChanges(db, 'board', b, 1);
    expect(feed!.changes).toEqual([
      expect.objectContaining({ entity: 'board', op: 'delete', after: null }),
    ]);
  });

  it('serves the workspace feed', async () => {
    await applyWorkspaceOps(db, {
      batch: {
        opId: opId(),
        baseRev: 0,
        ops: [{ kind: 'area.create', area: { id: 'area-0001', name: 'Data', position: 0 } }],
      },
      actor: 'auth0|tl-jane',
      isAdmin: false,
      now: NOW,
    });
    const feed = await readChanges(db, 'workspace', 'default', 0);
    expect(feed).toMatchObject({ rev: 1, reset: false });
    expect(feed!.changes[0]).toMatchObject({ entity: 'area', after: { name: 'Data' } });
  });
});

describe('activity', () => {
  it('resolves names at read time, pages newest first and filters by row and day', async () => {
    await db.query(
      `INSERT INTO app_user (sub, email, role, created_at, updated_at)
       VALUES ('auth0|tl-jane', 'jane.doe@example.test', 'editor', $1, $1)`,
      [NOW],
    );
    const b = await board();
    await apply(b, [g('group-g1')], 'auth0|tl-jane', '2026-12-16T10:00:00.000Z');
    await apply(b, [it2('item-aaa', 'group-g1')], 'auth0|tl-gone', '2026-12-17T10:00:00.000Z');
    await apply(
      b,
      [
        {
          kind: 'row.update',
          id: 'group-g1',
          fields: { name: { from: 'Group group-g1', to: 'Build' } },
        },
      ],
      null,
      '2026-12-17T23:30:00.000Z',
    );
    const page = await readActivity(db, b, {});
    expect(page.entries.map((e) => [e.rev, e.actorName])).toEqual([
      [3, 'Import'],
      [2, 'Former user'],
      [1, 'Jane Doe'],
    ]);
    expect(JSON.stringify(page)).not.toContain('@');
    expect(page.nextCursor).toBeNull();

    const first = await readActivity(db, b, { limit: 2 });
    expect(first.entries).toHaveLength(2);
    expect(first.nextCursor).toBe('2:0');
    const second = await readActivity(db, b, { limit: 2, cursor: first.nextCursor! });
    expect(second.entries.map((e) => e.rev)).toEqual([1]);

    const row = await readActivity(db, b, { rowId: 'group-g1' });
    expect(row.entries.map((e) => e.rev)).toEqual([3, 1]);
    // 23:30 UTC on the 17th is already the 18th in Rome.
    const day = await readActivity(db, b, { day: '2026-12-18' });
    expect(day.entries.map((e) => e.rev)).toEqual([3]);
  });
});

describe('portfolio and export', () => {
  it('serves light rows of every live board and their links', async () => {
    const b = await board();
    const gone = await board('Beacon Rollout');
    await apply(b, [
      g('group-g1', { tags: ['secret-tag'], adoId: 5 }),
      it2('item-aaa', 'group-g1'),
      it2('item-bbb', 'group-g1'),
      {
        kind: 'dep.create',
        dep: {
          id: 'dep-00001',
          predId: 'item-aaa',
          succId: 'item-bbb',
          type: 'FS',
          lagDays: 0,
          strictness: 'strict',
        },
      },
    ]);
    await apply(gone, [g('group-zz'), { kind: 'board.delete' }]);
    const p = await readPortfolio(db);
    expect(p.boards.map((x) => x.id)).toEqual([b]);
    expect(p.rows.map((r) => r.id)).toEqual(['group-g1', 'item-aaa', 'item-bbb']);
    expect(Object.keys(p.rows[0]!)).not.toContain('tags');
    expect(Object.keys(p.rows[0]!)).not.toContain('adoId');
    expect(p.deps).toEqual([
      {
        boardId: b,
        predId: 'item-aaa',
        succId: 'item-bbb',
        type: 'FS',
        lagDays: 0,
        strictness: 'strict',
      },
    ]);
  });

  it('exports the payload with only the people and areas it names', async () => {
    await applyWorkspaceOps(db, {
      batch: {
        opId: opId(),
        baseRev: 0,
        ops: [
          { kind: 'area.create', area: { id: 'area-0001', name: 'Data', position: 0 } },
          { kind: 'area.create', area: { id: 'area-0002', name: 'Apps', position: 1 } },
          {
            kind: 'person.create',
            person: { id: 'person-aa', name: 'Person A', areaId: 'area-0001' },
          },
          {
            kind: 'person.create',
            person: { id: 'person-bb', name: 'Person B', areaId: 'area-0002' },
          },
        ],
      },
      actor: null,
      isAdmin: false,
      now: NOW,
    });
    const b = await board();
    await apply(b, [g('group-g1', { ownerId: 'person-aa' })]);
    const out = await readBoardForExport(db, b);
    expect(out!.people.map((p) => p.id)).toEqual(['person-aa']);
    expect(out!.areas.map((a) => a.id)).toEqual(['area-0001']);
    expect(out!.payload.rows).toHaveLength(1);
    const ws = await readWorkspace(db);
    expect(ws.people).toHaveLength(2);
  });
});

describe('readWorkspace settings', () => {
  it('carries the iteration path pattern, null until an admin sets one', async () => {
    expect((await readWorkspace(db)).settings).toEqual({
      timezone: 'Europe/Rome',
      adoBaseUrl: null,
      adoIterationPattern: null,
    });
    await db.query(
      `UPDATE tl_workspace SET ado_iteration_pattern = 'Root\\{yyyy}\\{pp}\\{sprint}' WHERE id = 'default'`,
    );
    expect((await readWorkspace(db)).settings.adoIterationPattern).toBe(
      'Root\\{yyyy}\\{pp}\\{sprint}',
    );
    const out = await readBoardForExport(db, await board());
    expect(out!.settings.adoIterationPattern).toBe('Root\\{yyyy}\\{pp}\\{sprint}');
  });
});
