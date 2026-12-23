'use client';

// One GET of a /api/timelines JSON resource with its loading and failure state,
// for the Home list and the quotation picker.
//
// LOADING IS DERIVED, NOT SET. The hook keeps the last settled answer together
// with the key it answered; `status` is 'loading' whenever the current key (url
// plus reload counter) differs from it. No effect sets state synchronously (the
// lint rule forbids it) and a changed url can never show the previous url's data
// as ready. A null url is idle.
//
// FAILURES USE THE STATE LAYER'S CLASSIFICATION (`codeFor`, `messageOf`) so a 403
// here is the same `forbidden` the board store reports.

import { useCallback, useEffect, useState } from 'react';
import { codeFor, messageOf } from '@/features/timelines/state/api';
import type { TimelinesFailure } from '@/features/timelines/state';

export type JsonStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface JsonGet<T> {
  status: JsonStatus;
  data: T | null;
  failure: TimelinesFailure | null;
  reload(): void;
}

interface Settled<T> {
  key: string;
  data: T | null;
  failure: TimelinesFailure | null;
}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw {
      code: 'network',
      status: null,
      message: 'The request did not reach the server.',
    } satisfies TimelinesFailure;
  }
  if (!response.ok) {
    throw {
      code: codeFor(response.status),
      status: response.status,
      message: await messageOf(response),
    } satisfies TimelinesFailure;
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw {
      code: 'server',
      status: response.status,
      message: 'The server answered with something that is not JSON.',
    } satisfies TimelinesFailure;
  }
}

export function useJsonGet<T>(url: string | null): JsonGet<T> {
  const [nonce, setNonce] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const key = url === null ? null : `${nonce}:${url}`;

  useEffect(() => {
    if (key === null || url === null) return;
    const controller = new AbortController();
    fetchJson<T>(url, controller.signal).then(
      (data) => setSettled({ key, data, failure: null }),
      (e: unknown) => {
        if (controller.signal.aborted) return;
        const failure =
          typeof e === 'object' && e !== null && 'code' in e
            ? (e as TimelinesFailure)
            : ({
                code: 'network',
                status: null,
                message: 'The request did not reach the server.',
              } as const);
        setSettled({ key, data: null, failure });
      },
    );
    return () => controller.abort();
  }, [key, url]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  if (key === null) return { status: 'idle', data: null, failure: null, reload };
  if (settled === null || settled.key !== key) {
    return { status: 'loading', data: settled?.data ?? null, failure: null, reload };
  }
  return {
    status: settled.failure ? 'error' : 'ready',
    data: settled.data,
    failure: settled.failure,
    reload,
  };
}
