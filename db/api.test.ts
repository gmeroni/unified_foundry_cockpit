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
//
// THE STAND-IN STORES ARE TYPED, not cast. `handleStateRequest` takes
// `StateStoreSurface` -- the four methods it actually calls -- so the stubs below
// are checked against the real signatures and a fifth method appearing in
// `handle()` is a compile error rather than a call on `undefined`. That was the
// gap the connect-era version of this file named and deferred until the route
// handler landed.
//
// TWO REFUSALS, MATCHED BY NAME. A stale write is 409 and a contended lock is
// 503, and both are recognised through a `name` guard rather than `instanceof`,
// because Next reaches db/ through two module graphs. Each has a
// DUPLICATED-module test near the bottom; those are the only tests here that can
// fail when the guard regresses to `instanceof`, and the 503 one is the whole
// reason this integration branch is not a fast-forward.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { handleStateRequest, RETRY_AFTER_SECONDS, ROUTE, type StateStoreSurface } from './api.ts';
import { LockUnavailableError, WRITE_LOCK_TIMEOUT_MS } from './locks.ts';
import { StaleRevisionError, StateStore } from './store.ts';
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

describe('PUT /api/state when the write lock is held', () => {
  // A STAND-IN FOR THE STORE, because the real one cannot lose a lock here: this
  // file runs on PGlite, which has a single connection and therefore nothing to
  // contend with. The division of labour is deliberate --
  // db/concurrency.test.ts proves the store RAISES LockUnavailableError against a
  // real Postgres, and this proves db/api.ts TRANSLATES it. Neither file can
  // cover both, and a comment claiming the translation is right is not a test.
  //
  // NO CAST. The stand-ins are plain `StateStoreSurface` values now, so their
  // four methods are checked against the real signatures AND a fifth method
  // appearing in `handle()` is a compile error rather than a call on `undefined`.
  // That is the gap the connect-era version of this file named and deferred
  // "because db/api.ts is being re-mounted as a Next.js route handler right now";
  // it has been, so the deferral is over.
  const contended: StateStoreSurface = {
    has: () => store.has(),
    read: () => store.read(),
    revision: () => store.revision(),
    // No advisory key, because a real mid-write stall has none -- the shape
    // db/api.ts has to render is the one with the least in it.
    write: () =>
      Promise.reject(
        new LockUnavailableError(WRITE_LOCK_TIMEOUT_MS, undefined, new Error('55P03')),
      ),
  };

  const putLocked = (data: AppState, ifMatch?: number) =>
    handleStateRequest(
      contended,
      new Request(url, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(ifMatch === undefined ? {} : { 'If-Match': String(ifMatch) }),
        },
        body: JSON.stringify(data),
      }),
    );

  it('answers 503 with Retry-After, and never 409', async () => {
    const { data, revision } = await store.read();
    const res = await putLocked(data, revision);

    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe(String(RETRY_AFTER_SECONDS));
    // Spelled out rather than left to the 503 above, because 409 is the specific
    // wrong answer and the reason is not cosmetic: `saveToServer` in
    // src/state/persistence.ts answers a 409 by calling
    // `adoptServerState('conflict')`, which replaces the local snapshot with the
    // server's. Nobody committed anything here, so the only copy of this edit is
    // the one that would be discarded. 503 falls into that function's `!res.ok`
    // branch instead: reported, kept, retried.
    expect(res.status).not.toBe(409);

    const body = (await res.json()) as { error: string; retryAfterSeconds: number };
    expect(body.error).toContain('retry');
    expect(body.retryAfterSeconds).toBe(RETRY_AFTER_SECONDS);
  });

  it('says nothing about the revision, because the client has nothing to adopt', async () => {
    // The 400 and 409 paths both carry `X-State-Revision`; this one deliberately
    // does not. There is nothing newer to adopt -- the revision the client holds
    // is still current, no write happened -- and reading it would be one more
    // query on a path whose entire purpose is to fail fast.
    const res = await putLocked((await store.read()).data);
    expect(res.headers.get('x-state-revision')).toBeNull();
  });

  it('does not answer a stale write this way', async () => {
    // The counter-test: 409 must still be 409. A single `catch` that treated
    // every store failure as contention would pass every assertion above and
    // silently stop refusing stale writes, which is the guarantee the revision
    // exists for.
    const stale: StateStoreSurface = {
      has: () => store.has(),
      read: () => store.read(),
      revision: () => store.revision(),
      write: () => Promise.reject(new StaleRevisionError(1, 2)),
    };

    const res = await handleStateRequest(
      stale,
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify((await store.read()).data),
      }),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get('retry-after')).toBeNull();
    expect((await res.json()) as { revision: number }).toMatchObject({ revision: 2 });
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

  const storeThatRefuses: StateStoreSurface = {
    has: () => Promise.resolve(true),
    revision: () => Promise.resolve(2),
    read: () => Promise.resolve({ data: seedState(), revision: 2 }),
    write: () => Promise.reject(foreignStale),
  };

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

describe('a CONTENDED-LOCK refusal raised through a DUPLICATED module', () => {
  // THE DEFECT THIS BRANCH EXISTS TO CATCH, and neither parent branch could have
  // seen it. The 503 was written where db/api.ts was a connect middleware behind
  // a Vite plugin -- one module graph, so `e instanceof LockUnavailableError` was
  // correct. The duplicated-graph fix was written where there was no 503. Merge
  // them naively and db/locks.ts joins db/store.ts as a module Next compiles
  // twice, the `instanceof` fails for a refusal raised through the other graph,
  // and the request falls into the 400 branch: "your snapshot violates the
  // schema", about a snapshot that is fine, with no `Retry-After` and no way for
  // the client to tell a stalled lock from bad input. Worse than the 409 version
  // of the same bug, because 400 does not even tell the user to try again.
  //
  // Same construction as the 409 test above: a real Error subclass with the same
  // `name` and the same own fields, failing `instanceof` only because it came
  // from a different copy of the module.
  class ForeignLockUnavailableError extends Error {
    readonly lock = undefined;
    readonly waitedMs = WRITE_LOCK_TIMEOUT_MS;
    constructor() {
      super(
        `a statement was cancelled after ${WRITE_LOCK_TIMEOUT_MS}ms waiting for a lock ` +
          `another transaction holds. Nothing was written -- retry.`,
      );
      this.name = 'LockUnavailableError';
    }
  }
  const foreignLocked = new ForeignLockUnavailableError();

  const storeThatIsContended: StateStoreSurface = {
    has: () => Promise.resolve(true),
    revision: () => Promise.resolve(2),
    read: () => Promise.resolve({ data: seedState(), revision: 2 }),
    write: () => Promise.reject(foreignLocked),
  };

  it('is still a 503, with Retry-After and no revision', async () => {
    const res = await handleStateRequest(
      storeThatIsContended,
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': '2' },
        body: JSON.stringify(seedState()),
      }),
    );
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe(String(RETRY_AFTER_SECONDS));
    // The two properties that distinguish this from the 400 it would otherwise
    // have become: no revision to adopt, and 400 is the specific wrong answer.
    expect(res.headers.get('x-state-revision')).toBeNull();
    expect(res.status).not.toBe(400);
    expect(await res.json()).toEqual({
      error: foreignLocked.message,
      retryAfterSeconds: RETRY_AFTER_SECONDS,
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
