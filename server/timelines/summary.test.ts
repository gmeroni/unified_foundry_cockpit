// server/timelines/summary.ts over a real PGlite store: one summary per live
// board, computed against the WORKSPACE's today (plan D20), with quotation ids
// only. Names are invented.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from '../../db/pg.ts';
import { applyBoardOps, createBoard } from '../../db/timelinesOps.ts';
import type { TlBoardOp } from '../../src/domain/timelines.ts';
import { listBoardSummaries } from './summary.ts';

const NOW = '2026-12-18T10:00:00.000Z';
let db: PgDatabase;
let seq = 0;
const opId = () => `op-summary-${String(++seq).padStart(6, '0')}`;

beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.script(
    "DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_board; UPDATE tl_workspace SET timezone = 'Europe/Rome';",
  );
});

async function board(name: string, ops: TlBoardOp[]): Promise<string> {
  const out = await createBoard(db, { opId: opId(), name, from: null, actor: null, now: NOW });
  if (out.status !== 'ok') throw new Error('no board');
  if (ops.length > 0) {
    const r = await applyBoardOps(db, {
      boardId: out.board.id,
      batch: { opId: opId(), baseRev: 0, ops },
      actor: null,
      canLinkQuotations: true,
      now: NOW,
    });
    if (r.status !== 'ok' || r.result.rejected.length > 0) throw new Error('ops refused');
  }
  return out.board.id;
}

const leaf = (id: string, end: string, extra: Record<string, unknown> = {}): TlBoardOp => ({
  kind: 'row.create',
  row: { id, parentId: null, level: 1, position: 1, start: '2026-12-01', end, ...extra },
});

describe('listBoardSummaries', () => {
  it('counts overdue against the workspace date, not UTC', async () => {
    const b = await board('Harbour Intake', [
      leaf('row-00001', '2026-12-18'),
      leaf('row-00002', '2026-12-31'),
      { kind: 'link.add', projectId: 'prj-01' },
    ]);
    // 23:30 UTC on the 18th is already the 19th in Rome: the first row is overdue there.
    const late = await listBoardSummaries(db, new Date('2026-12-18T23:30:00.000Z'));
    expect(late).toEqual([
      expect.objectContaining({
        id: b,
        overdueCount: 1,
        dueIn14Count: 1,
        status: 'late',
        leafCount: 2,
        quotationIds: ['prj-01'],
        archived: false,
      }),
    ]);
    await db.query("UPDATE tl_workspace SET timezone = 'America/New_York'");
    const onTime = await listBoardSummaries(db, new Date('2026-12-18T23:30:00.000Z'));
    expect(onTime[0]).toMatchObject({ overdueCount: 0, dueIn14Count: 2 });
  });

  it('lists an empty board with no status and leaves deleted boards out', async () => {
    const empty = await board('Beacon Rollout', []);
    await board('Cinder Migration', [{ kind: 'board.delete' }]);
    const list = await listBoardSummaries(db, new Date(NOW));
    expect(list).toEqual([
      expect.objectContaining({
        id: empty,
        name: 'Beacon Rollout',
        status: null,
        leafCount: 0,
        pct: 0,
        start: null,
        end: null,
        effortTenths: null,
        missingEffortCount: 0,
        quotationIds: [],
      }),
    ]);
  });

  it('totals leaf effort, without deleted rows, on archived boards too', async () => {
    const live = await board('Delta Intake', [
      leaf('row-00001', '2026-12-31', { effortTenths: 120, status: 'done', pct: 100 }),
      leaf('row-00002', '2026-12-31', { effortTenths: 5, status: 'on-hold' }),
      leaf('row-00003', '2026-12-31'),
      leaf('row-00004', '2026-12-31', { effortTenths: 300 }),
      { kind: 'row.delete', id: 'row-00004' },
    ]);
    const archived = await board('Ember Archive', [
      leaf('row-00005', '2026-12-31', { effortTenths: 40 }),
      { kind: 'board.archive' },
    ]);
    const list = await listBoardSummaries(db, new Date(NOW));
    expect(list.find((b) => b.id === live)).toMatchObject({
      leafCount: 3,
      effortTenths: 125,
      missingEffortCount: 1,
    });
    expect(list.find((b) => b.id === archived)).toMatchObject({
      archived: true,
      effortTenths: 40,
      missingEffortCount: 0,
    });
  });
});
