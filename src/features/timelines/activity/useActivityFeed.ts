'use client';

// The paged activity feed of one board, newest first, with the page loop the
// page needs: keep fetching until the oldest loaded entry is older than `until`
// (a 'YYYY-MM-DD' cut-off, workspace-zone) or there is no next page. The
// endpoint filters by a single day or a single row, never a range, so a 7, 30
// or 90 day range is "everything, stopped at the cut-off".
//
// LOADING IS DERIVED from a key, as in useJsonResource. `loadMore` is an event
// handler, so it may set state directly. A hard cap of MAX_PAGES per call keeps
// a very busy board from fetching its whole history for one click; when the cap
// is hit `hasMore` stays true and the page offers "Show older changes".

import { useCallback, useEffect, useState } from 'react';
import type { TlActivityEntry } from '@/domain/timelines';
import type { TimelinesFailure } from '@/features/timelines/state';
import { activityUrl, dayOf } from './activityModel';
import { getJson } from './useJsonResource';

export const MAX_PAGES = 20;

interface Page {
  entries: TlActivityEntry[];
  nextCursor: string | null;
}

export interface ActivityFeed {
  status: 'loading' | 'ready' | 'error';
  entries: TlActivityEntry[];
  failure: TimelinesFailure | null;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore(): void;
  reload(): void;
}

interface Settled {
  key: string;
  entries: TlActivityEntry[];
  cursor: string | null;
  failure: TimelinesFailure | null;
}

function asFailure(e: unknown): TimelinesFailure {
  if (typeof e === 'object' && e !== null && 'code' in e && 'message' in e) {
    return e as TimelinesFailure;
  }
  return { code: 'network', status: null, message: 'The request did not reach the server.' };
}

/** Fetches pages from `cursor` until the cut-off or the end; returns what it got. */
async function fetchPages(
  boardId: string,
  q: { day: string | null; row: string | null },
  cursor: string | null,
  until: string | null,
  timeZone: string,
  signal: AbortSignal,
  pages: number,
): Promise<{ entries: TlActivityEntry[]; cursor: string | null }> {
  const entries: TlActivityEntry[] = [];
  let next = cursor;
  for (let i = 0; i < pages; i += 1) {
    const page = await getJson<Page>(activityUrl(boardId, { ...q, cursor: next }), signal);
    entries.push(...page.entries);
    next = page.nextCursor;
    const oldest = page.entries[page.entries.length - 1];
    const pastCutoff = until !== null && oldest !== undefined && dayOf(oldest.at, timeZone) < until;
    // Past the cut-off there is nothing more to offer: older pages are out of range.
    if (pastCutoff) next = null;
    if (next === null || until === null) break;
  }
  return { entries, cursor: next };
}

export function useActivityFeed(
  boardId: string,
  q: { day: string | null; row: string | null },
  until: string | null,
  timeZone: string,
): ActivityFeed {
  const [tick, setTick] = useState(0);
  const [settled, setSettled] = useState<Settled | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const key = `${tick}|${boardId}|${q.day ?? ''}|${q.row ?? ''}|${until ?? ''}`;

  useEffect(() => {
    const ctl = new AbortController();
    fetchPages(boardId, q, null, until, timeZone, ctl.signal, MAX_PAGES).then(
      (r) => setSettled({ key, entries: r.entries, cursor: r.cursor, failure: null }),
      (e: unknown) => {
        if (!ctl.signal.aborted) {
          setSettled({ key, entries: [], cursor: null, failure: asFailure(e) });
        }
      },
    );
    return () => ctl.abort();
    // `q` is an object literal in the caller; its two fields are in `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, boardId, until, timeZone]);

  const loadMore = useCallback(() => {
    if (!settled || settled.key !== key || settled.cursor === null || loadingMore) return;
    const from = settled;
    setLoadingMore(true);
    fetchPages(boardId, q, from.cursor, null, timeZone, new AbortController().signal, 1)
      .then(
        (r) =>
          setSettled({
            key,
            entries: [...from.entries, ...r.entries],
            cursor: r.cursor,
            failure: null,
          }),
        (e: unknown) => setSettled({ ...from, failure: asFailure(e) }),
      )
      .finally(() => setLoadingMore(false));
  }, [settled, key, loadingMore, boardId, q, timeZone]);

  const reload = useCallback(() => setTick((n) => n + 1), []);

  if (settled === null || settled.key !== key) {
    return {
      status: 'loading',
      entries: [],
      failure: null,
      hasMore: false,
      loadingMore: false,
      loadMore,
      reload,
    };
  }
  return {
    status: settled.failure && settled.entries.length === 0 ? 'error' : 'ready',
    entries: settled.entries,
    failure: settled.failure,
    hasMore: settled.cursor !== null,
    loadingMore,
    loadMore,
    reload,
  };
}
