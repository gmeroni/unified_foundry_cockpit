// Opportunistic retention: run db/timelinesOps.ts purgeExpired at most once an
// hour per server instance, from the write path.
//
// NO CRON. The deployment has no scheduler worth adding for one DELETE an
// hour, and a fire-and-forget promise is not available on Vercel (the
// function may freeze the moment the response is sent). So the ops route
// calls this INLINE after a successful batch: the first write of each hour on
// each instance pays a few indexed deletes, every other write pays one clock
// comparison. Several instances may each purge in the same hour; the deletes
// are idempotent, so that costs a little work and nothing else.
//
// A PURGE NEVER FAILS A WRITE. It runs after the batch committed; an error is
// logged and swallowed, and the clock is NOT advanced so the next write tries
// again.
//
// PRESENCE TOO (RQ-0022): rows of db/timelinesPresence.ts older than a day go
// in the same pass. They are ephemeral and nothing else removes them.

import type { PgDatabase } from '../../db/pg.ts';
import { purgeExpired, type PurgeCounts } from '../../db/timelinesOps.ts';
import { purgePresence } from '../../db/timelinesPresence.ts';

/** What one purge removed: the Timelines retention counts plus stale presence rows. */
export type RetentionCounts = PurgeCounts & { presence: number };

export const RETENTION_INTERVAL_MS = 60 * 60 * 1000;

const clock: { lastRunAt: number | null } = { lastRunAt: null };

/** Purge if an hour has passed since this instance last did; the counts, or null when skipped. */
export async function maybePurge(
  db: PgDatabase,
  now: Date = new Date(),
): Promise<RetentionCounts | null> {
  const t = now.getTime();
  if (clock.lastRunAt !== null && t - clock.lastRunAt < RETENTION_INTERVAL_MS) return null;
  try {
    const counts = { ...(await purgeExpired(db, now)), presence: await purgePresence(db, now) };
    clock.lastRunAt = t;
    // RQ-0004: versions have no per-board cap, so their size is logged instead
    // -- the number to watch if a board ever makes them heavy.
    if (counts.versions > 0) {
      console.info(
        `[timelines] retention purged ${counts.versions} board versions (${counts.versionBytes} bytes)`,
      );
    }
    return counts;
  } catch (error) {
    console.error('[timelines] retention purge failed:', error);
    return null;
  }
}

/** For tests: forget the last run. */
export function resetRetentionClock(): void {
  clock.lastRunAt = null;
}
