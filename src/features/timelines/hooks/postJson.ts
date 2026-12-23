// A JSON POST to /api/timelines that returns a result instead of throwing, and the
// request-id helper every write needs. Shared by the Home list and the board frame's
// board-level writes (duplicate, create).
//
// A RESULT, NEVER A THROW. The callers turn `{ok:false}` into one sentence, so the
// server's own `error` text (or a plain "did not reach the server") is the message.

import { codeFor, messageOf } from '@/features/timelines/state/api';

export type MutationResult<T = undefined> = { ok: true; value: T } | { ok: false; message: string };

export function newOpId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export async function postJson<T>(url: string, body: unknown): Promise<MutationResult<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, message: 'The request did not reach the server. Nothing was changed.' };
  }
  if (!response.ok) {
    const message = await messageOf(response);
    return {
      ok: false,
      message:
        codeFor(response.status) === 'forbidden'
          ? 'You have view-only access to Project Planning.'
          : message,
    };
  }
  try {
    return { ok: true, value: (await response.json()) as T };
  } catch {
    return { ok: false, message: 'The server answered with something that is not JSON.' };
  }
}
