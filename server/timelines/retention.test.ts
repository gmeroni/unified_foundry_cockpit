// server/timelines/retention.ts: the purge runs at most once an hour per
// instance, and a failing purge never throws into the write that triggered it.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMemoryDb, type PgDatabase } from '../../db/pg.ts';
import { maybePurge, resetRetentionClock } from './retention.ts';

let db: PgDatabase;
beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(() => resetRetentionClock());

describe('maybePurge', () => {
  it('purges on the first call, skips within the hour, purges again after it', async () => {
    const t0 = new Date('2026-12-18T10:00:00.000Z');
    expect(await maybePurge(db, t0)).toEqual({
      changes: 0,
      ops: 0,
      rows: 0,
      boards: 0,
      versions: 0,
      versionBytes: 0,
      presence: 0,
    });
    expect(await maybePurge(db, new Date('2026-12-18T10:59:59.000Z'))).toBeNull();
    expect(await maybePurge(db, new Date('2026-12-18T11:00:00.000Z'))).not.toBeNull();
  });

  it('swallows a failure and tries again on the next call', async () => {
    const broken = {
      transact: () => Promise.reject(new Error('down')),
    } as unknown as PgDatabase;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = new Date('2026-12-18T10:00:00.000Z');
    expect(await maybePurge(broken, t)).toBeNull();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
    expect(await maybePurge(db, t)).not.toBeNull();
  });
});
