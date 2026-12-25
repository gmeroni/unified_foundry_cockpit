'use client';

// What restoring one version would do, for the version the panel has picked.
//
// SCRUBBING IS CHEAP. Holding an arrow key picks a version every few milliseconds, so a
// fetch starts only after 150 ms without a new pick, a superseded fetch is aborted, and
// an answer is kept per version for the board's current revision (it is dropped when the
// revision moves, because the summary compares against the live board).
//
// THE ANSWER ALWAYS BELONGS TO THE PICKED VERSION. The cache is read by the current
// version id and the failure carries the key it answered, so a response that arrives
// after the person has moved on can fill the cache but can never be shown for another pick.

import { useCallback, useEffect, useState } from 'react';
import type { TlVersionSummary } from '@/domain/timelines';
import type { TimelinesFailure } from '@/features/timelines/state';
import { getJson } from '../activity/useJsonResource';
import { versionUrl } from './timeMachineModel';

export const SUMMARY_DEBOUNCE_MS = 150;

export interface VersionSummaryState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  data: TlVersionSummary | null;
  failure: TimelinesFailure | null;
  retry(): void;
}

interface Cache {
  rev: number;
  byId: ReadonlyMap<string, TlVersionSummary>;
}

export function useVersionSummary(
  boardId: string,
  versionId: string | null,
  rev: number,
): VersionSummaryState {
  const [cache, setCache] = useState<Cache>({ rev, byId: new Map() });
  const [failed, setFailed] = useState<{ key: string; failure: TimelinesFailure } | null>(null);
  const [tick, setTick] = useState(0);
  const retry = useCallback(() => setTick((n) => n + 1), []);

  const data = versionId !== null && cache.rev === rev ? (cache.byId.get(versionId) ?? null) : null;
  const key = `${tick}:${rev}:${versionId ?? ''}`;
  const needFetch = versionId !== null && data === null;

  useEffect(() => {
    if (!needFetch || versionId === null) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      getJson<TlVersionSummary>(versionUrl(boardId, versionId), ctl.signal).then(
        (summary) =>
          setCache((c) => {
            const byId = new Map(c.rev === rev ? c.byId : []);
            byId.set(versionId, summary);
            return { rev, byId };
          }),
        (e: unknown) => {
          if (ctl.signal.aborted) return;
          const failure =
            typeof e === 'object' && e !== null && 'message' in e
              ? (e as TimelinesFailure)
              : ({
                  code: 'network',
                  status: null,
                  message: 'The request did not reach the server.',
                } satisfies TimelinesFailure);
          setFailed({ key, failure });
        },
      );
    }, SUMMARY_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [boardId, versionId, rev, needFetch, key]);

  if (versionId === null) return { status: 'idle', data: null, failure: null, retry };
  if (data !== null) return { status: 'ready', data, failure: null, retry };
  if (failed !== null && failed.key === key) {
    return { status: 'error', data: null, failure: failed.failure, retry };
  }
  return { status: 'loading', data: null, failure: null, retry };
}
