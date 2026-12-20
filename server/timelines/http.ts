// The plumbing every /api/timelines route handler shares: the module gate, the
// JSON response with `no-store`, the redacted 500, the byte-counted body cap
// and the SQL-error mapping. A Next route file may export only handlers and
// config, so the shared parts live here (app/api/plans/route.ts keeps its own
// copy for the same reason; this is that copy, once, for fifteen handlers).
//
// THE GATE COMES FIRST AND READS NOTHING ELSE. `timelinesGate` takes the access
// decision a handler has already made with `apiAccess` and turns it into a
// module level -- admin is write, otherwise the stored grant -- refusing with
// the one body requireAccess uses. A refused request has not read its body or
// touched a Timelines table. A store that fails while reading the grant is the
// 503 a failing session check would give, never a 500 with a driver message.
//
// ERRORS NAME A CATEGORY, NEVER A VALUE. A 400 says what kind of thing was
// wrong and lists paths (db/timelinesWire.ts); a 500 carries only a reference
// that joins it to the server log (db/reference.ts).

import { failureReference } from '../../db/reference.ts';
import type { ModuleLevel } from '../../db/modules.ts';
import { isSqlClientError } from '../../db/timelinesOps.ts';
import type { Access } from '../auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../auth/auth0.ts';
import { openStore } from '../auth/guard.ts';
import { moduleLevelOf, requireModule } from '../auth/module-access.ts';

/** 1 MB: a 500-op batch of full rows is a few hundred KB. */
export const MAX_BODY_BYTES = 1024 * 1024;

export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}

/** The redacted 500: the reference goes to the client, the cause to the log. */
export function internalError(where: string, error: unknown): Response {
  const reference = failureReference();
  console.error(`[timelines] ${where} failed (ref ${reference}):`, error);
  return json(500, {
    error: 'The server could not complete this request. Nothing was saved; try again shortly.',
    reference,
  });
}

/** A database failure: a constraint the request broke is 400, anything else the redacted 500. */
export function dbError(where: string, error: unknown): Response {
  if (isSqlClientError(error)) {
    return json(400, {
      error:
        'The change breaks a rule of the plan, so nothing was saved. Reload the board and try again.',
    });
  }
  return internalError(where, error);
}

export const NOT_FOUND_BOARD = (): Response =>
  json(404, {
    error:
      'This board does not exist or was deleted. Nothing was changed; go back to the board list.',
  });

export type Gate = { ok: true; level: ModuleLevel } | { ok: false; response: Response };

/** Module level for `access`, or the refusal. Call right after `apiAccess`. */
export async function timelinesGate(
  access: Access,
  required: Exclude<ModuleLevel, 'none'>,
): Promise<Gate> {
  let level: ModuleLevel;
  try {
    level = await moduleLevelOf(access, 'timelines', openStore);
  } catch (error) {
    console.error('[timelines] module grant read failed:', error);
    return {
      ok: false,
      response: json(503, { error: UNAUTHENTICATED_ERROR }, { 'Retry-After': '2' }),
    };
  }
  const refused = requireModule(access, level, required);
  return refused === null ? { ok: true, level } : { ok: false, response: refused };
}

type Body = { ok: true; text: string } | { ok: false; response: Response };

const TOO_LARGE = (): Response =>
  json(413, {
    error: `The request is larger than ${MAX_BODY_BYTES / (1024 * 1024)} MB. Nothing was saved; send fewer changes at once.`,
  });

/** The request body as text, or the 413 for one past the cap. Counts bytes as they arrive. */
export async function readCapped(request: Request): Promise<Body> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return { ok: false, response: TOO_LARGE() };
  }
  if (request.body === null) return { ok: true, text: '' };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return { ok: false, response: TOO_LARGE() };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}

/** Read, cap and parse a JSON body. The parser's own message is never echoed (V8 quotes the input). */
export async function readJson(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const body = await readCapped(request);
  if (!body.ok) return body;
  try {
    return { ok: true, value: JSON.parse(body.text) as unknown };
  } catch {
    return {
      ok: false,
      response: json(400, { error: 'The request body is not valid JSON. Nothing was saved.' }),
    };
  }
}

/** A 400 for a body the wire parser refused: the category plus its path list. */
export function invalidBody(errors: readonly string[]): Response {
  return json(400, {
    error:
      'The request is not a valid Project Planning change. Nothing was saved; `details` lists what to fix.',
    details: errors,
  });
}

/** `?since=` as a non-negative integer, or null. */
export function sinceParam(url: URL): number | null {
  const raw = url.searchParams.get('since');
  if (raw === null || !/^\d{1,10}$/.test(raw)) return null;
  const n = Number(raw);
  return n <= 2147483647 ? n : null;
}

/** A path id as the wire accepts it; anything else is a 404 without a query. */
export function isPathId(value: string): boolean {
  return /^[A-Za-z0-9_-]{8,40}$/.test(value);
}
