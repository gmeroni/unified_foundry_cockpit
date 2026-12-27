// Board presence (RQ-0022): who else has a board open, and which task each of
// them has selected. db/migrations/0018_board_presence.sql has the table.
//
// ONE ROW PER TAB, ONE ENTRY PER PERSON. Every board change-feed call upserts
// its tab's row (`touchPresence`), so `seen_at` is that tab's last poll. A row
// older than PRESENCE_TTL_MS is absent. The read groups a person's tabs into one
// entry and lists every task those tabs have selected, so the answer depends on
// WHO is present and WHAT they selected, never on which tab polled last: the
// held change-feed request compares two answers to decide whether to wake, and
// an answer that moved with every poll would wake it every second.
//
// TWO QUESTIONS, ONE READ. `othersPresent` counts every other TAB, the caller's
// own second tab included -- it receives changes too, so it is a reason to go
// live -- while `people` lists other PEOPLE only, for the toolbar.
//
// A TAB ID BELONGS TO ITS FIRST WRITER. The upsert refuses to move an existing
// (board, tab) row to another sub, so a caller cannot overwrite someone else's
// presence by sending their tab id. Tab ids never leave the server.
//
// NO EMAILS IN A PLANNING PAYLOAD (db/timelines.ts says why): the name is
// `actorDisplayName`, the activity log's.
//
// PORTABLE UNDER BARE NODE (db/portability.test.ts): relative `.ts` imports, no
// enums, no parameter properties, no `@/` aliases.

import type { Queryable } from './pg.ts';
import { actorDisplayName } from './timelines.ts';
import type { TlPresence } from '../src/domain/timelines.ts';

/** A tab not seen for this long is not on the board. */
export const PRESENCE_TTL_MS = 30_000;
/** Live tabs (seen within the TTL) one person may have registered across all boards. */
export const MAX_TABS_PER_SUB = 20;
/** The retention purge drops presence rows older than this. */
export const PRESENCE_RETENTION_MS = 24 * 60 * 60 * 1000;

export interface PresenceRead {
  /** Other tabs on the board within the TTL, any person's (the caller's own second tab counts). */
  othersPresent: number;
  /** Other people (not the caller), one entry each, sorted by name. */
  people: TlPresence[];
}

/**
 * Record that `tabId` (signed in as `sub`) is on `boardId` now, with `rowId`
 * selected. Returns false, writing nothing, when `tabId` is new and `sub`
 * already has MAX_TABS_PER_SUB live tabs: a read-only caller cannot grow the
 * table with random tab ids. A tab already registered always refreshes.
 */
export async function touchPresence(
  db: Queryable,
  boardId: string,
  tabId: string,
  sub: string,
  rowId: string | null,
  now: Date,
): Promise<boolean> {
  const known = await db.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM tl_presence WHERE board_id = $1 AND tab_id = $2',
    [boardId, tabId],
  );
  if ((known[0]?.n ?? 0) === 0) {
    const live = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM tl_presence WHERE user_sub = $1 AND seen_at >= $2',
      [sub, new Date(now.getTime() - PRESENCE_TTL_MS).toISOString()],
    );
    if ((live[0]?.n ?? 0) >= MAX_TABS_PER_SUB) return false;
  }
  await db.query(
    `INSERT INTO tl_presence (board_id, tab_id, user_sub, row_id, seen_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (board_id, tab_id) DO UPDATE
       SET row_id = EXCLUDED.row_id, seen_at = EXCLUDED.seen_at
       WHERE tl_presence.user_sub = EXCLUDED.user_sub`,
    [boardId, tabId, sub, rowId, now.toISOString()],
  );
  return true;
}

interface PresenceDbRow {
  tab_id: string;
  user_sub: string;
  row_id: string | null;
  email: string | null;
  found: boolean;
}

/** Who else is on `boardId`, as `except` (the calling tab and its person) should see it. */
export async function readPresence(
  db: Queryable,
  boardId: string,
  except: { tabId: string; sub: string },
  now: Date,
): Promise<PresenceRead> {
  const cutoff = new Date(now.getTime() - PRESENCE_TTL_MS).toISOString();
  const rows = await db.query<PresenceDbRow>(
    `SELECT p.tab_id, p.user_sub, p.row_id, u.email, (u.sub IS NOT NULL) AS found
       FROM tl_presence p LEFT JOIN app_user u ON u.sub = p.user_sub
      WHERE p.board_id = $1 AND p.seen_at >= $2 AND p.tab_id <> $3`,
    [boardId, cutoff, except.tabId],
  );
  const bySub = new Map<string, { name: string; rowIds: Set<string> }>();
  for (const r of rows) {
    if (r.user_sub === except.sub) continue;
    let entry = bySub.get(r.user_sub);
    if (entry === undefined) {
      entry = { name: actorDisplayName(r.user_sub, r.found, r.email), rowIds: new Set() };
      bySub.set(r.user_sub, entry);
    }
    if (r.row_id !== null) entry.rowIds.add(r.row_id);
  }
  const people = [...bySub.entries()]
    .sort(([a, x], [b, y]) => x.name.localeCompare(y.name, 'en') || (a < b ? -1 : a > b ? 1 : 0))
    .map(([, e]) => ({ name: e.name, rowIds: [...e.rowIds].sort() }));
  return { othersPresent: rows.length, people };
}

/** Hard-delete presence rows older than a day; the count. Called by the retention purge. */
export async function purgePresence(db: Queryable, now: Date): Promise<number> {
  const rows = await db.query<{ n: number }>(
    'WITH d AS (DELETE FROM tl_presence WHERE seen_at < $1 RETURNING 1) SELECT count(*)::int AS n FROM d',
    [new Date(now.getTime() - PRESENCE_RETENTION_MS).toISOString()],
  );
  return rows[0]?.n ?? 0;
}
