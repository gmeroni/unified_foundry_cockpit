// db/timelinesPresence.ts (RQ-0022): touch, read within and after the TTL, one
// entry per person, the caller left out, tab ownership, cascade, purge.
// A real PGlite database; names are invented.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import { createBoard } from './timelinesOps.ts';
import {
  PRESENCE_TTL_MS,
  purgePresence,
  readPresence,
  touchPresence,
} from './timelinesPresence.ts';

const T0 = new Date('2026-12-24T10:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const ANN = 'auth0|ann';
const BOB = 'auth0|bob';
const CAT = 'auth0|cat';

let db: PgDatabase;
let seq = 0;

async function newBoard(): Promise<string> {
  const out = await createBoard(db, {
    opId: `op-presence-${String(++seq).padStart(6, '0')}`,
    name: 'Harbour Intake',
    from: null,
    actor: ANN,
    now: T0.toISOString(),
  });
  if (out.status !== 'ok') throw new Error('board not created');
  return out.board.id;
}

beforeAll(async () => {
  db = await openMemoryDb();
  for (const [sub, email] of [
    [ANN, 'ann.lee@example.test'],
    [BOB, 'bob.ray@example.test'],
  ] as const) {
    await db.query(
      `INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, $2, 'viewer', $3, $3)`,
      [sub, email, T0.toISOString()],
    );
  }
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.script(
    'DELETE FROM tl_presence; DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_board;',
  );
});

describe('readPresence', () => {
  it('lists other people by their activity name, never the caller', async () => {
    const b = await newBoard();
    await touchPresence(db, b, 'tab-ann-0001', ANN, null, T0);
    await touchPresence(db, b, 'tab-bob-0001', BOB, 'row-aaaa-01', T0);
    const read = await readPresence(db, b, { tabId: 'tab-ann-0001', sub: ANN }, T0);
    expect(read).toEqual({
      othersPresent: 1,
      people: [{ name: 'Bob Ray', rowIds: ['row-aaaa-01'] }],
    });
  });

  it('is empty for a tab alone', async () => {
    const b = await newBoard();
    await touchPresence(db, b, 'tab-ann-0001', ANN, null, T0);
    expect(await readPresence(db, b, { tabId: 'tab-ann-0001', sub: ANN }, T0)).toEqual({
      othersPresent: 0,
      people: [],
    });
  });

  it("counts the caller's own second tab as present but does not list the caller", async () => {
    const b = await newBoard();
    await touchPresence(db, b, 'tab-ann-0001', ANN, null, T0);
    await touchPresence(db, b, 'tab-ann-0002', ANN, 'row-aaaa-01', T0);
    expect(await readPresence(db, b, { tabId: 'tab-ann-0001', sub: ANN }, T0)).toEqual({
      othersPresent: 1,
      people: [],
    });
  });

  it('drops a tab not seen within the TTL, and keeps one seen exactly at it', async () => {
    const b = await newBoard();
    await touchPresence(db, b, 'tab-bob-0001', BOB, null, T0);
    const me = { tabId: 'tab-ann-0001', sub: ANN };
    expect((await readPresence(db, b, me, at(PRESENCE_TTL_MS))).people).toHaveLength(1);
    expect(await readPresence(db, b, me, at(PRESENCE_TTL_MS + 1))).toEqual({
      othersPresent: 0,
      people: [],
    });
  });

  it("shows one entry per person, with every task that person's tabs have selected", async () => {
    const b = await newBoard();
    await touchPresence(db, b, 'tab-bob-0001', BOB, 'row-zzzz-01', T0);
    await touchPresence(db, b, 'tab-bob-0002', BOB, 'row-aaaa-01', at(500));
    await touchPresence(db, b, 'tab-bob-0003', BOB, null, at(900));
    await touchPresence(db, b, 'tab-cat-0001', CAT, null, T0);
    const read = await readPresence(db, b, { tabId: 'tab-ann-0001', sub: ANN }, at(1000));
    expect(read.othersPresent).toBe(4);
    expect(read.people).toEqual([
      { name: 'Bob Ray', rowIds: ['row-aaaa-01', 'row-zzzz-01'] },
      // No app_user row: the activity log's name for a sub it cannot resolve.
      { name: 'Former user', rowIds: [] },
    ]);
  });

  it('does not depend on which tab polled last', async () => {
    const b = await newBoard();
    const me = { tabId: 'tab-ann-0001', sub: ANN };
    await touchPresence(db, b, 'tab-bob-0001', BOB, 'row-aaaa-01', T0);
    await touchPresence(db, b, 'tab-bob-0002', BOB, 'row-bbbb-01', at(10));
    const first = await readPresence(db, b, me, at(20));
    await touchPresence(db, b, 'tab-bob-0001', BOB, 'row-aaaa-01', at(30));
    expect(await readPresence(db, b, me, at(40))).toEqual(first);
  });

  it('only reads its own board', async () => {
    const a = await newBoard();
    const b = await newBoard();
    await touchPresence(db, a, 'tab-bob-0001', BOB, null, T0);
    expect((await readPresence(db, b, { tabId: 'tab-ann-0001', sub: ANN }, T0)).people).toEqual([]);
  });
});

describe('touchPresence', () => {
  it('updates the row and seen time of an existing tab', async () => {
    const b = await newBoard();
    await touchPresence(db, b, 'tab-bob-0001', BOB, 'row-aaaa-01', T0);
    await touchPresence(db, b, 'tab-bob-0001', BOB, null, at(1000));
    expect(await db.query('SELECT row_id, seen_at FROM tl_presence')).toEqual([
      { row_id: null, seen_at: at(1000).toISOString() },
    ]);
  });

  it("never moves another person's tab to the caller", async () => {
    const b = await newBoard();
    await touchPresence(db, b, 'tab-bob-0001', BOB, 'row-aaaa-01', T0);
    await touchPresence(db, b, 'tab-bob-0001', ANN, 'row-zzzz-01', at(1000));
    expect(await db.query('SELECT user_sub, row_id, seen_at FROM tl_presence')).toEqual([
      { user_sub: BOB, row_id: 'row-aaaa-01', seen_at: T0.toISOString() },
    ]);
  });
});

describe('cleanup', () => {
  it('goes with its board when the board is hard-deleted', async () => {
    const b = await newBoard();
    await touchPresence(db, b, 'tab-bob-0001', BOB, null, T0);
    await db.query('DELETE FROM tl_board WHERE id = $1', [b]);
    expect(await db.query('SELECT * FROM tl_presence')).toEqual([]);
  });

  it('purges rows older than a day and keeps the rest', async () => {
    const b = await newBoard();
    await touchPresence(db, b, 'tab-old-0001', BOB, null, T0);
    await touchPresence(db, b, 'tab-new-0001', BOB, null, at(2 * 60 * 60 * 1000));
    const now = at(24 * 60 * 60 * 1000 + 1);
    expect(await purgePresence(db, now)).toBe(1);
    expect(await db.query<{ tab_id: string }>('SELECT tab_id FROM tl_presence')).toEqual([
      { tab_id: 'tab-new-0001' },
    ]);
  });
});
