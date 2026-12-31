// Typed fetch helpers for /api/timelines, and the one place a failed request is
// classified. Every other file in this folder talks to the server through the
// TimelinesApi it builds and sees TimelinesFailure, never a Response.
//
// SAME CLASSIFICATION AS planSources.ts, COPIED NOT SHARED. That file's failure
// type is a class with a different code set (no 'not-found') and lives in a
// hook module; importing it would couple the Timelines client to the cockpit
// store's file. The table is eight lines; the house pattern is the contract:
// 401 unauthenticated, 403 forbidden, 404 not-found, 413 too-large, 400
// invalid, 409 invalid (a reused batch id: resending cannot help), 503
// unavailable, any other status server, a throw network.
//
// FETCH IS INJECTED AND LOOKED UP LATE. `createTimelinesApi(fetchFn)` defaults
// to a wrapper that reads `globalThis.fetch` per call, so a test can stub the
// global after the store was built and a store built in tests can take a fake
// directly. `credentials: 'same-origin'` and `cache: 'no-store'` are set here
// once: a cached change feed would be the worst kind of stale.
//
// A BODY THAT IS NOT JSON IS A SERVER FAILURE, not a crash. A 200 whose body
// does not parse (a proxy's HTML page) would otherwise surface as a SyntaxError
// the queue cannot classify, and an unclassified throw must never be retried
// as "offline" forever.

import type {
  TlAccess,
  TlActivityEntry,
  TlBaselineRow,
  TlBoardOp,
  TlBoardPayload,
  TlChangesResponse,
  TlOpBatch,
  TlOpResult,
  TlWorkspaceOp,
  TlWorkspacePayload,
} from '@/domain/timelines';
import type { TimelinesFailure, TimelinesFailureCode } from './types';

export const TIMELINES_API = '/api/timelines';

/** What the fetch layer throws. The queue and the stores catch it and read `failure`. */
export class TimelinesApiError extends Error {
  failure: TimelinesFailure;

  constructor(failure: TimelinesFailure) {
    super(failure.message);
    this.name = 'TimelinesApiError';
    this.failure = failure;
  }
}

export function codeFor(status: number): TimelinesFailureCode {
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not-found';
  if (status === 413) return 'too-large';
  if (status === 400 || status === 409) return 'invalid';
  if (status === 503) return 'unavailable';
  return 'server';
}

/** The server's `error` sentence when the body is the JSON it sends, else a fallback. */
export async function messageOf(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const { error } = body as { error: unknown };
      if (typeof error === 'string') return error;
    }
  } catch {
    // Not JSON (a 403 is an empty body on purpose): fall through.
  }
  return `The server answered ${response.status}.`;
}

/** Any thrown value as a failure; an unknown throw is a network failure. */
export function toFailure(e: unknown): TimelinesFailure {
  if (e instanceof TimelinesApiError) return e.failure;
  return { code: 'network', status: null, message: 'The request did not reach the server.' };
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

const lateFetch: FetchFn = (input, init) => globalThis.fetch(input, init);

/** Live sync and presence (RQ-0022); the change-feed route's header explains each. */
export interface BoardChangesOptions {
  /** This tab's id: records presence and asks for `presence` and `live`. */
  tab?: string;
  /** The task this tab has selected. */
  row?: string | null;
  /** presenceKey of the presence this tab holds. */
  seen?: string;
  /** Ask the server to hold until something moves (it does only while others are here). */
  wait?: boolean;
  signal?: AbortSignal;
}

export interface TimelinesApi {
  fetchAccess(): Promise<TlAccess>;
  fetchBoard(boardId: string): Promise<TlBoardPayload>;
  postBoardOps(boardId: string, batch: TlOpBatch<TlBoardOp>): Promise<TlOpResult>;
  fetchBoardChanges(
    boardId: string,
    since: number,
    opts?: BoardChangesOptions,
  ): Promise<TlChangesResponse>;
  fetchBaseline(boardId: string, baselineId: string): Promise<TlBaselineRow[]>;
  fetchWorkspace(): Promise<TlWorkspacePayload>;
  postWorkspaceOps(batch: TlOpBatch<TlWorkspaceOp>): Promise<TlOpResult>;
  fetchWorkspaceChanges(since: number): Promise<TlChangesResponse>;
  /**
   * The newest activity entries for one row, newest first: who changed it. Used
   * to name the person when an undo is refused. Optional so test fakes can omit it.
   */
  fetchRowActivity?(boardId: string, rowId: string): Promise<TlActivityEntry[]>;
}

export function createTimelinesApi(fetchFn: FetchFn = lateFetch): TimelinesApi {
  async function send<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetchFn(`${TIMELINES_API}${path}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        ...init,
      });
    } catch {
      throw new TimelinesApiError({
        code: 'network',
        status: null,
        message: 'The request did not reach the server.',
      });
    }
    if (!response.ok) {
      throw new TimelinesApiError({
        code: codeFor(response.status),
        status: response.status,
        message: await messageOf(response),
      });
    }
    try {
      return (await response.json()) as T;
    } catch {
      throw new TimelinesApiError({
        code: 'server',
        status: response.status,
        message: 'The server answered with something that is not JSON.',
      });
    }
  }

  const post = (body: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const board = (id: string): string => `/boards/${encodeURIComponent(id)}`;

  return {
    fetchAccess: () => send<TlAccess>('/access'),
    fetchBoard: (id) => send<TlBoardPayload>(board(id)),
    postBoardOps: (id, batch) => send<TlOpResult>(`${board(id)}/ops`, post(batch)),
    fetchBoardChanges: (id, since, opts = {}) => {
      const q = new URLSearchParams({ since: String(since) });
      if (opts.tab) q.set('tab', opts.tab);
      if (opts.tab && opts.row) q.set('row', opts.row);
      if (opts.tab && opts.wait) q.set('wait', '1');
      if (opts.tab && opts.wait && opts.seen) q.set('seen', opts.seen);
      return send<TlChangesResponse>(
        `${board(id)}/changes?${q.toString()}`,
        opts.signal ? { signal: opts.signal } : undefined,
      );
    },
    fetchBaseline: async (id, baselineId) => {
      const body = await send<TlBaselineRow[] | { rows: TlBaselineRow[] }>(
        `${board(id)}/baselines/${encodeURIComponent(baselineId)}`,
      );
      return Array.isArray(body) ? body : body.rows;
    },
    fetchWorkspace: () => send<TlWorkspacePayload>('/workspace'),
    postWorkspaceOps: (batch) => send<TlOpResult>('/workspace/ops', post(batch)),
    fetchWorkspaceChanges: (since) => send<TlChangesResponse>(`/workspace/changes?since=${since}`),
    fetchRowActivity: async (id, rowId) =>
      (
        await send<{ entries: TlActivityEntry[] }>(
          `${board(id)}/activity?row=${encodeURIComponent(rowId)}`,
        )
      ).entries,
  };
}
