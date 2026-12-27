// `/api/timelines/boards/:boardId/changes?since=<rev>` -- the poll.
//
//   GET  TlChangesResponse: every change after `since`, in rev order, or
//        `reset: true` when the retained feed cannot prove it is complete   timelines read
//
// A SOFT-DELETED BOARD STILL ANSWERS, so a tab left open on it receives the
// board.delete change and shows its banner; only a board that no longer exists
// at all is 404. `since` must be a non-negative integer (400 otherwise).
//
// LIVE SYNC AND PRESENCE (RQ-0022). Optional query parameters:
//
//   tab=<id>    a random id per open tab. Records presence for (board, tab) and
//               adds `presence` (the other people here) and `live` to the answer.
//   row=<id>    the task this tab has selected; shown to others as a badge.
//   seen=<key>  src/domain/presence.ts presenceKey of the presence the tab holds.
//   wait=1      hold the request until the board's rev or presence moves, or
//               LIVE_HOLD_MS passes -- but ONLY when another tab is on this board
//               and live sync is on (server/timelines/live.ts says why). A tab
//               alone is answered at once with `live: false`.
//
// The hold re-reads rev and presence every LIVE_CHECK_MS with no query open in
// between, and stops when the client leaves (`request.signal`, which Vercel
// aborts because vercel.json sets `supportsCancellation` for this route).
// Without `tab` the route answers exactly as before RQ-0022.
//
// LIMITS. One person holds at most MAX_HOLDS_PER_SUB requests at once (per
// instance; server/timelines/live.ts says why that suffices); past it the
// answer is the immediate "nothing yet" one and the client re-polls. The slot
// is released in `finally`, which also runs when the client aborts. A `tab`
// that would be a person's MAX_TABS_PER_SUB+1-th live tab is answered without
// recording presence (db/timelinesPresence.ts), so a read-only user cannot
// fill tl_presence with random ids. The GET path also runs the hourly purge.

import type { NextRequest } from 'next/server';
import { readChanges } from '../../../../../../db/timelines.ts';
import { readPresence, touchPresence } from '../../../../../../db/timelinesPresence.ts';
import { adminStore, apiAccess, openStore } from '../../../../../../server/auth/guard.ts';
import { maybePurge } from '../../../../../../server/timelines/retention.ts';
import {
  NOT_FOUND_BOARD,
  internalError,
  isPathId,
  json,
  sinceParam,
  timelinesGate,
} from '../../../../../../server/timelines/http.ts';
import {
  acquireHold,
  holdUntilChanged,
  liveSyncEnabled,
  liveTiming,
} from '../../../../../../server/timelines/live.ts';
import { isPresenceKey, presenceKey } from '../../../../../../src/domain/presence.ts';

export const dynamic = 'force-dynamic';
/** A held request ends after LIVE_HOLD_MS (20 s); this is the ceiling, not the plan. */
export const maxDuration = 30;

const BAD_PARAM = (name: string): Response =>
  json(400, { error: `\`${name}\` must be an id: 8 to 40 letters, digits, - or _.` });

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ boardId: string }> },
): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/boards/:boardId/changes');
  const gate = await timelinesGate(access, 'read');
  if (!gate.ok) return gate.response;
  // The gate admits only a signed-in caller; this narrows the type.
  const sub = access.status === 'signed-in' ? access.user.sub : '';
  const { boardId } = await context.params;
  if (!isPathId(boardId)) return NOT_FOUND_BOARD();
  const url = new URL(request.url);
  const since = sinceParam(url);
  if (since === null) {
    return json(400, { error: '`since` must be the last rev you saw, a whole number from 0.' });
  }
  const tab = url.searchParams.get('tab');
  const row = url.searchParams.get('row');
  const seen = url.searchParams.get('seen');
  if (tab !== null && !isPathId(tab)) return BAD_PARAM('tab');
  if (row !== null && row !== '' && !isPathId(row)) return BAD_PARAM('row');
  const wait = url.searchParams.get('wait') === '1';
  try {
    const db = (await openStore()).db;
    let feed = await readChanges(db, 'board', boardId, since);
    if (feed === null) return NOT_FOUND_BOARD();
    if (tab === null) return json(200, feed);

    const clock = liveTiming();
    const recorded = await touchPresence(db, boardId, tab, sub, row || null, new Date(clock.now()));
    if (!recorded) return json(200, { ...feed, presence: [], live: false });
    await maybePurge(await adminStore());
    const enabled = liveSyncEnabled();
    const look = async () => {
      const read = await readPresence(db, boardId, { tabId: tab, sub }, new Date(clock.now()));
      const live = enabled && read.othersPresent > 0;
      return { live, people: read.people, key: presenceKey({ live, people: read.people }) };
    };
    let presence = await look();

    const nothingYet = feed.changes.length === 0 && !feed.reset;
    const clientIsCurrent = seen === null || !isPresenceKey(seen) || seen === presence.key;
    const release =
      wait && presence.live && nothingYet && clientIsCurrent ? acquireHold(sub) : null;
    if (release !== null) {
      try {
        const startKey = presence.key;
        let gone = false;
        await holdUntilChanged(async () => {
          const next = await readChanges(db, 'board', boardId, since);
          if (next === null) {
            gone = true;
            return true;
          }
          if (next.rev !== since || next.reset) {
            feed = next;
            return true;
          }
          presence = await look();
          return presence.key !== startKey;
        }, request.signal);
        if (gone) return NOT_FOUND_BOARD();
      } finally {
        release();
      }
    }
    return json(200, { ...feed, presence: presence.people, live: presence.live });
  } catch (error) {
    return internalError('GET board changes', error);
  }
}
