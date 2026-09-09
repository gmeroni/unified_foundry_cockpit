// The /api/state wire contract.
//
// The body shape is unchanged from the JSON-file era, so these also guard against
// breaking the client without touching it: a bare AppState in, a bare AppState
// out, with the revision in headers.
//
// Called DIRECTLY, not over an HTTP server. `handleStateRequest` takes a Request
// and returns a Response, which is exactly what app/api/state/route.ts hands it
// and hands back -- so this exercises the production path rather than a test
// harness's impression of it. The version before Phase 2 stood a node:http
// server up in front of a connect middleware because that was the production
// path then.
//
// Two tests went with the middleware and are named here so their absence is a
// decision rather than an omission:
//   * "passes other paths through to the next handler" -- there is no `next` any
//     more. Next.js routes by file path, and app/api/state/route.ts is the only
//     thing mounted at this one.
//   * the chunk-boundary decode test is now a plain large-body round trip.
//     `readBody` used to concatenate stream chunks by hand, and decoding them
//     one at a time turned any multi-byte character straddling a boundary into
//     two U+FFFD. `Request.text()` owns that now; the body is still 40k
//     multi-byte characters, because the store has to survive one either way.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handleStateRequest, ROUTE } from './api.ts';
import { StateStore } from './store.ts';
import { seedState } from '../src/state/seed';
import type { AppState } from '../src/domain/types';

let store: StateStore;
const url = `http://localhost${ROUTE}`;

beforeAll(async () => {
  store = await StateStore.open({ log: () => {} });
});

afterAll(async () => {
  await store.close();
});

const send = (init?: RequestInit) => handleStateRequest(store, new Request(url, init));
const get = () => send();
const put = (data: AppState | string, ifMatch?: number) =>
  send({
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(ifMatch === undefined ? {} : { 'If-Match': String(ifMatch) }),
    },
    body: typeof data === 'string' ? data : JSON.stringify(data),
  });

describe('GET /api/state', () => {
  it('returns the snapshot and its revision', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(Number(res.headers.get('x-state-revision'))).toBe(await store.revision());
    const data = (await res.json()) as AppState;
    expect(data.projects).toHaveLength(seedState().projects.length);
  });

  it('answers HEAD with the revision and no body', async () => {
    const res = await send({ method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(Number(res.headers.get('x-state-revision'))).toBe(await store.revision());
    expect(await res.text()).toBe('');
  });

  it('is not cached', async () => {
    expect((await get()).headers.get('cache-control')).toBe('no-store');
  });
});

describe('PUT /api/state', () => {
  it('accepts a write and returns the new revision', async () => {
    const { data, revision } = await store.read();
    data.projects[0]!.name = 'Renamed by PUT';
    const res = await put(data, revision);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; revision: number };
    expect(body).toEqual({ ok: true, revision: revision + 1 });
    expect((await store.read()).data.projects[0]!.name).toBe('Renamed by PUT');
  });

  it('answers 409 when the client is behind, and reports where the store is', async () => {
    const stale = await store.read();
    await put(stale.data, stale.revision); // someone else commits first

    const res = await put(stale.data, stale.revision);
    expect(res.status).toBe(409);
    const body = (await res.json()) as { revision: number; expected: number };
    expect(body.expected).toBe(stale.revision);
    expect(body.revision).toBe(await store.revision());
    expect(Number(res.headers.get('x-state-revision'))).toBe(await store.revision());
  });

  it('writes unconditionally when If-Match is absent', async () => {
    const res = await put((await store.read()).data);
    expect(res.status).toBe(200);
  });

  it('rejects invalid JSON without touching the store', async () => {
    const before = await store.revision();
    const res = await put('{ not json');
    expect(res.status).toBe(400);
    expect(await store.revision()).toBe(before);
  });

  it('rejects a snapshot that violates the schema, and rolls back', async () => {
    const before = await store.read();
    const bad = (await store.read()).data;
    bad.estimates[0]!.fte = -1;

    const res = await put(bad, before.revision);
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: string }).toHaveProperty('error');
    expect((await store.read()).revision).toBe(before.revision);
    expect((await store.read()).data).toEqual(before.data);
  });

  it('round-trips a body of 40k multi-byte characters', async () => {
    const data = (await store.read()).data;
    data.projects[0]!.description = `Réunion — ${'ü'.repeat(40000)} €`;
    const res = await put(data);
    expect(res.status).toBe(200);
    expect((await store.read()).data.projects[0]!.description).toBe(data.projects[0]!.description);
  });
});

describe('a stale-revision refusal raised through a DUPLICATED module', () => {
  // The bug this pins cost an afternoon and only the browser suite saw it. Next
  // compiles server code into two module graphs, one for Server Components and
  // one for Route Handlers; db/store.ts is reached through both, so there are two
  // StaleRevisionError classes. The store instance is shared, so a 409 raised
  // through one copy failed `instanceof` against the other and fell through to
  // the 400 branch: the losing tab was told its snapshot was invalid instead of
  // being told someone else had committed, and adopted nothing.
  //
  // Everything else in this file runs under one module instance, which is
  // exactly why nothing else here could have caught it. The foreign error is
  // therefore built by hand — and as a real Error SUBCLASS, not a plain object,
  // because that is what the other module graph actually throws: a class that
  // extends Error, carries the same `name` and the same two fields, and fails
  // `instanceof` only because it came from a different copy of the module.
  class ForeignStaleRevisionError extends Error {
    readonly expected = 1;
    readonly actual = 2;
    constructor() {
      super('stale revision: client had 1, store is at 2');
      this.name = 'StaleRevisionError';
    }
  }
  const foreignStale = new ForeignStaleRevisionError();

  const storeThatRefuses = {
    has: () => Promise.resolve(true),
    revision: () => Promise.resolve(2),
    read: () => Promise.resolve({ data: seedState(), revision: 2 }),
    write: () => Promise.reject(foreignStale),
  } as unknown as StateStore;

  it('is still a 409, and still reports where the store is', async () => {
    const res = await handleStateRequest(
      storeThatRefuses,
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': '1' },
        body: JSON.stringify(seedState()),
      }),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get('x-state-revision')).toBe('2');
    expect(await res.json()).toEqual({
      error: foreignStale.message,
      revision: 2,
      expected: 1,
    });
  });
});

describe('methods it does not implement', () => {
  // Next answers 405 itself for a verb route.ts does not export, and without an
  // `Allow` header. DELETE and PATCH are exported there and land here for that
  // reason: the header is part of the contract, so something has to send it.
  it('answers 405 and says what is allowed', async () => {
    const res = await send({ method: 'DELETE' });
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toContain('PUT');
  });
});
