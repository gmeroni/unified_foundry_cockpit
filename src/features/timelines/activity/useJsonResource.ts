'use client';

// One GET of a /api/timelines JSON resource, with its loading and failure state,
// shared by the surfaces that read an endpoint the store does not own (activity,
// commercial, portfolio, access).
//
// LOADING IS DERIVED, NOT SET. The hook keeps the last settled answer together
// with the key it answered, and `status` is "loading" whenever the current key
// differs from that one. So no effect sets state synchronously (the lint rule
// forbids it) and a changed url can never show the previous url's data as ready.
// A reload is a counter folded into the key.
//
// FAILURES USE THE STATE LAYER'S CLASSIFICATION (`codeFor`, `messageOf`) so a
// 403 here is the same `forbidden` the board store reports.

import { useCallback, useEffect, useState } from 'react';
import { codeFor, messageOf } from '@/features/timelines/state/api';
import type { TimelinesFailure } from '@/features/timelines/state';

export type ResourceStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface JsonResource<T> {
  status: ResourceStatus;
  data: T | null;
  failure: TimelinesFailure | null;
  reload(): void;
}

interface Settled<T> {
  key: string;
  data: T | null;
  failure: TimelinesFailure | null;
}

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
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

function asFailure(e: unknown): TimelinesFailure {
  if (typeof e === 'object' && e !== null && 'code' in e && 'message' in e) {
    return e as TimelinesFailure;
  }
  return { code: 'network', status: null, message: 'The request did not reach the server.' };
}

/** `url` null means "do not fetch" (status idle). */
export function useJsonResource<T>(url: string | null): JsonResource<T> {
  const [tick, setTick] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const key = url === null ? '' : `${tick}:${url}`;

  useEffect(() => {
    if (url === null) return;
    const ctl = new AbortController();
    getJson<T>(url, ctl.signal).then(
      (data) => setSettled({ key, data, failure: null }),
      (e: unknown) => {
        if (ctl.signal.aborted) return;
        setSettled({ key, data: null, failure: asFailure(e) });
      },
    );
    return () => ctl.abort();
  }, [url, key]);

  const reload = useCallback(() => setTick((n) => n + 1), []);

  if (url === null) return { status: 'idle', data: null, failure: null, reload };
  if (settled === null || settled.key !== key) {
    return { status: 'loading', data: null, failure: null, reload };
  }
  if (settled.failure) {
    return { status: 'error', data: null, failure: settled.failure, reload };
  }
  return { status: 'ready', data: settled.data, failure: null, reload };
}
