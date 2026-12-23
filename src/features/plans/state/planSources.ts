'use client';

// The imported planning sources, as the Plans page reads and extends them.
//
// NOT PART OF THE STORE. The imports are not in the AppState snapshot
// (db/migrations/0008_plans.sql), so they are not in Zustand, not autosaved and
// not cleared by Data -> Import: they are fetched from `/api/plans` and held in
// this hook's own state, and `refresh()` fetches them again.
//
// THE HOOK TAKES A PARSED PAYLOAD. Reading a file is src/importers/parse*.ts's job;
// `importSource` receives the `PlanExport` / `DevopsExport` it produced, which is
// what the route validates.
//
// FAILURES ARE TYPED so the view can say what happened instead of "something went
// wrong". `PlanSourcesFailure.code` is the decision the view makes; `message` is
// the server's own sentence when it sent one (it names paths, never values).
//
//   unauthenticated  401: the session is gone -- sign in again
//   forbidden        403: signed in, but not allowed (a viewer importing)
//   too-large        413: past the 2 MB cap
//   invalid          400: the server refused the payload's shape
//   unavailable      503: the store is unreachable -- try again
//   server           any other non-2xx
//   network          the request never got an answer

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlanSources, PlanSourceUpload } from '@/domain/plan';

export type PlanSourcesFailureCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'too-large'
  | 'invalid'
  | 'unavailable'
  | 'server'
  | 'network';

export class PlanSourcesFailure extends Error {
  code: PlanSourcesFailureCode;
  /** The HTTP status, or null when there was no response. */
  status: number | null;

  constructor(code: PlanSourcesFailureCode, status: number | null, message: string) {
    super(message);
    this.name = 'PlanSourcesFailure';
    this.code = code;
    this.status = status;
  }
}

const ENDPOINT = '/api/plans';

function codeFor(status: number): PlanSourcesFailureCode {
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 413) return 'too-large';
  if (status === 400) return 'invalid';
  if (status === 503) return 'unavailable';
  return 'server';
}

/** The server's `error` sentence when the body is the JSON it sends, else a fallback. */
async function messageOf(response: Response): Promise<string> {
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

async function send(init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(ENDPOINT, { credentials: 'same-origin', cache: 'no-store', ...init });
  } catch {
    throw new PlanSourcesFailure('network', null, 'The request did not reach the server.');
  }
  if (!response.ok) {
    throw new PlanSourcesFailure(
      codeFor(response.status),
      response.status,
      await messageOf(response),
    );
  }
  return response;
}

/** GET /api/plans. Exported for the one caller that is not a component. */
export async function fetchPlanSources(): Promise<PlanSources> {
  return (await (await send()).json()) as PlanSources;
}

/** POST /api/plans: 201 is 'imported', 200 `{ duplicate: true }` is 'duplicate'. */
export async function postPlanSource(upload: PlanSourceUpload): Promise<'imported' | 'duplicate'> {
  const response = await send({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(upload),
  });
  return response.status === 201 ? 'imported' : 'duplicate';
}

export interface PlanSourcesState {
  status: 'loading' | 'ready' | 'error';
  sources: PlanSources | null;
  error: PlanSourcesFailure | null;
  /** Fetch again. Keeps the sources already held while it runs. */
  refresh: () => void;
  /**
   * Upload one parsed file. Resolves 'imported' or 'duplicate' (no new row;
   * the server re-dated the stored one) and refreshes on either; REJECTS with
   * a PlanSourcesFailure.
   * An import that fails does not move `status` to 'error': the page still has
   * its sources, and the caller owns the message for the upload it attempted.
   */
  importSource: (upload: PlanSourceUpload) => Promise<'imported' | 'duplicate'>;
}

export function usePlanSources(): PlanSourcesState {
  const [sources, setSources] = useState<PlanSources | null>(null);
  const [error, setError] = useState<PlanSourcesFailure | null>(null);
  const [status, setStatus] = useState<PlanSourcesState['status']>('loading');
  // Bumped to re-run the fetch effect. A counter and not a boolean so two
  // refreshes in a row are two fetches.
  const [nonce, setNonce] = useState(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let current = true;
    fetchPlanSources().then(
      (next) => {
        if (!current) return;
        setSources(next);
        setError(null);
        setStatus('ready');
      },
      (failure: unknown) => {
        if (!current) return;
        setError(
          failure instanceof PlanSourcesFailure
            ? failure
            : new PlanSourcesFailure('server', null, 'Unexpected failure reading the plans.'),
        );
        setStatus('error');
      },
    );
    return () => {
      current = false;
      mounted.current = false;
    };
  }, [nonce]);

  const refresh = useCallback(() => {
    setStatus('loading');
    setNonce((n) => n + 1);
  }, []);

  const importSource = useCallback(async (upload: PlanSourceUpload) => {
    const outcome = await postPlanSource(upload);
    // A duplicate refreshes too: the server moved that import's date to now.
    if (mounted.current) {
      setStatus('loading');
      setNonce((n) => n + 1);
    }
    return outcome;
  }, []);

  return { status, sources, error, refresh, importSource };
}
