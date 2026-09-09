// The /api/state HTTP surface, as a plain connect middleware.
//
//   GET  /api/state   200 + AppState JSON, `X-State-Revision: <n>`
//                     204 when the store is empty (nothing saved yet)
//   PUT  /api/state   200 { ok, revision } + `X-State-Revision`
//                     409 { error, revision } when `If-Match` is stale
//                     400 on invalid JSON or a constraint violation
//
// The body contract is unchanged from the JSON-file era -- a bare AppState -- so
// the client, engine and views did not have to learn anything new. The revision
// travels in headers instead, which is what lets a stale write be refused
// without changing the snapshot's shape.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { StaleRevisionError, type StateStore } from './store.ts';
import type { AppState } from '../src/domain/types.ts';

export const ROUTE = '/api/state';
export const REVISION_HEADER = 'x-state-revision';
const MAX_BODY = 25 * 1024 * 1024; // 25 MB guard against runaway bodies

/**
 * Collect the request body as UTF-8.
 *
 * Concatenates the BUFFERS and decodes once at the end. Decoding each chunk
 * separately (the previous implementation) turns any multi-byte character that
 * straddles a chunk boundary into two U+FFFD replacements -- and the live store
 * is 62 KB of non-ASCII-bearing JSON, well past the single-chunk regime.
 */
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown, revision?: number): void {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  if (revision !== undefined) res.setHeader('X-State-Revision', String(revision));
  res.statusCode = status;
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

/** `If-Match: 12` -> 12. Absent or unparseable -> undefined (an unconditional write). */
function ifMatch(req: IncomingMessage): number | undefined {
  const raw = req.headers['if-match'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || value === '*') return undefined;
  const n = Number(value.replace(/"/g, ''));
  return Number.isInteger(n) && n >= 0 ? n : undefined;
}

/**
 * The handler proper. Async because the store is: every method is a query
 * against a database that may be on the other side of a network. Nothing else
 * about the contract changed -- the same statuses, headers and bodies as when
 * the store was a local file.
 */
async function handle(store: StateStore, req: IncomingMessage, res: ServerResponse): Promise<void> {
  // HEAD is how a tab asks "has anyone written since revision N?" on every
  // focus. Answer from `meta` alone -- assembling the whole snapshot to throw
  // the body away would make the cheap poll the expensive one.
  if (req.method === 'HEAD') {
    const [present, revision] = await Promise.all([store.has(), store.revision()]);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-State-Revision', String(revision));
    res.statusCode = present ? 200 : 204;
    res.end();
    return;
  }

  if (req.method === 'GET') {
    if (!(await store.has())) {
      res.setHeader('X-State-Revision', String(await store.revision()));
      res.statusCode = 204;
      res.end();
      return;
    }
    const { data, revision } = await store.read();
    sendJson(res, 200, JSON.stringify(data), revision);
    return;
  }

  if (req.method === 'PUT' || req.method === 'POST') {
    const body = await readBody(req);
    let parsed: AppState;
    try {
      parsed = JSON.parse(body) as AppState;
    } catch {
      sendJson(res, 400, { error: 'invalid JSON' }, await store.revision());
      return;
    }
    try {
      const revision = await store.write(parsed, ifMatch(req));
      sendJson(res, 200, { ok: true, revision }, revision);
    } catch (e) {
      if (e instanceof StaleRevisionError) {
        // Another tab (or browser) committed first. The client refetches
        // and re-applies rather than clobbering that write.
        sendJson(
          res,
          409,
          { error: e.message, revision: e.actual, expected: e.expected },
          e.actual,
        );
        return;
      }
      // A constraint violation lands here: an unknown funding source, a
      // negative FTE, an estimate pointing at a row that is not there.
      // The transaction has already rolled back -- the store is untouched.
      sendJson(
        res,
        400,
        { error: e instanceof Error ? e.message : String(e) },
        await store.revision(),
      );
    }
    return;
  }

  res.statusCode = 405;
  res.setHeader('Allow', 'GET, HEAD, PUT, POST');
  res.end();
}

export function createStateMiddleware(store: StateStore) {
  return function stateMiddleware(
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ): void {
    if ((req.url ?? '').split('?')[0] !== ROUTE) {
      next();
      return;
    }
    // One catch for the whole handler. `headersSent` is the guard that matters:
    // a failure AFTER the response started cannot be turned into a 500, and
    // trying throws a second error on top of the first.
    handle(store, req, res).catch((e: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      sendJson(res, 500, { error: e instanceof Error ? e.message : String(e) });
    });
  };
}
