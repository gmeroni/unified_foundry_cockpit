'use client';

// The board's versions, read without ever blanking the list: a reload keeps the
// last answer on screen until the next one lands, so a live revision or a restore
// never turns a list the person is scrubbing through into a skeleton.

import { useCallback, useEffect, useState } from 'react';
import type { TlBoardVersionMeta } from '@/domain/timelines';
import type { TimelinesFailure } from '@/features/timelines/state';
import { getJson } from '../activity/useJsonResource';
import { versionsUrl } from './timeMachineModel';

export interface VersionList {
  status: 'loading' | 'ready' | 'error';
  versions: TlBoardVersionMeta[];
  failure: TimelinesFailure | null;
  reload(): void;
}

interface Settled {
  versions: TlBoardVersionMeta[] | null;
  failure: TimelinesFailure | null;
}

export function useVersionList(boardId: string): VersionList {
  const [tick, setTick] = useState(0);
  const [settled, setSettled] = useState<Settled | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    getJson<{ versions: TlBoardVersionMeta[] }>(versionsUrl(boardId), ctl.signal).then(
      (d) => setSettled({ versions: d.versions, failure: null }),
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
        setSettled((prev) => ({ versions: prev?.versions ?? null, failure }));
      },
    );
    return () => ctl.abort();
  }, [boardId, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const versions = settled?.versions ?? [];
  if (settled === null) return { status: 'loading', versions, failure: null, reload };
  if (settled.failure !== null) {
    return { status: 'error', versions, failure: settled.failure, reload };
  }
  return { status: 'ready', versions, failure: null, reload };
}
