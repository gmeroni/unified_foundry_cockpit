'use client';

// Delivery Monitor's feed, the part that is not a component: the two requests,
// their failure type, the state every consumer reads, and the hook. Apart from
// ./monitorFeed.tsx (the provider and the bar's save indicator) because a file
// that exports components may export nothing else, or Fast Refresh reloads the
// page on every edit (eslint.config.js, react-refresh/only-export-components).
// ./monitorFeed.tsx's header says how the queue works.

import { createContext, useContext } from 'react';
import type { MonitorFeed, MonitorOp } from '@/domain/monitor';

export type MonitorFailureCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'invalid'
  | 'unavailable'
  | 'server'
  | 'network';

export class MonitorFailure extends Error {
  code: MonitorFailureCode;
  /** The HTTP status, or null when there was no response. */
  status: number | null;

  constructor(code: MonitorFailureCode, status: number | null, message: string) {
    super(message);
    this.name = 'MonitorFailure';
    this.code = code;
    this.status = status;
  }
}

const ENDPOINT = '/api/monitor';

function codeFor(status: number): MonitorFailureCode {
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 400 || status === 413) return 'invalid';
  if (status === 503) return 'unavailable';
  return 'server';
}

/** The sentence a person reads for a failure: the server's when it sent one. */
async function messageOf(response: Response): Promise<string> {
  if (response.status === 401) return 'Your session has ended. Sign in again to save.';
  if (response.status === 403) return 'Your account may not change Delivery Monitor.';
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const { error } = body as { error: unknown };
      if (typeof error === 'string') return error;
    }
  } catch {
    // Not JSON: fall through.
  }
  return `The server answered ${response.status}.`;
}

async function send(init?: RequestInit): Promise<MonitorFeed> {
  let response: Response;
  try {
    response = await fetch(ENDPOINT, { credentials: 'same-origin', cache: 'no-store', ...init });
  } catch {
    throw new MonitorFailure('network', null, 'The request did not reach the server.');
  }
  if (!response.ok) {
    throw new MonitorFailure(codeFor(response.status), response.status, await messageOf(response));
  }
  return (await response.json()) as MonitorFeed;
}

/** GET /api/monitor. */
export function fetchMonitorFeed(): Promise<MonitorFeed> {
  return send();
}

/** POST /api/monitor with one op; resolves the feed as stored after it. */
export function postMonitorOp(op: MonitorOp): Promise<MonitorFeed> {
  return send({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(op),
  });
}

export interface MonitorFeedState {
  /** 'loading' until the first answer; 'error' only when there is no feed to show. */
  status: 'loading' | 'ready' | 'error';
  /** The feed with every unconfirmed op applied. Null until the first answer. */
  feed: MonitorFeed | null;
  /** Why the feed could not be read. */
  error: MonitorFailure | null;
  /** True while an op is queued or in flight. */
  saving: boolean;
  /** Why the last op was not saved, until the next op is saved or it is dismissed. */
  saveError: MonitorFailure | null;
  /** Fetch the feed again. Keeps the feed already held while it runs. */
  refresh: () => void;
  /** Make one change: shown at once, then sent. No-op when it changes nothing. */
  apply: (op: MonitorOp) => void;
  /** Clear `saveError`. */
  dismissSaveError: () => void;
}

export const MonitorFeedContext = createContext<MonitorFeedState | null>(null);

/** The Monitor's data, inside `<MonitorFeedProvider>`. */
export function useMonitorFeed(): MonitorFeedState {
  const state = useContext(MonitorFeedContext);
  if (state === null) throw new Error('useMonitorFeed outside <MonitorFeedProvider>');
  return state;
}
