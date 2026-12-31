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
// THREE REFUSALS, MATCHED BY NAME. A stale write is 409, a contended lock is 503
// and an empty configured database is 503, and all three are recognised through
// a `name` guard rather than `instanceof`, because Next reaches db/ through two
// module graphs. Each has a DUPLICATED-module test near the bottom; those are the
// only tests here that can fail when a guard regresses to `instanceof`, and the
// contended-lock one is the whole reason this integration branch is not a
// fast-forward.
//
// AND WHAT A FAILURE IS ALLOWED TO SAY. The last two describes are about
// redaction rather than status codes: a 500 body carries a fixed sentence and a
// reference, never the driver's message, for the same reason the boot page does
// -- see `handleStateRequest`. Those tests assert against the SHAPES a driver
// error contains (a Neon hostname, ENOTFOUND, a path) rather than one literal
// string, because the point is the category.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  handleStateRequest,
  INTERNAL_ERROR,
  EMPTY_WRITE_REFUSED,
  INVALID_SNAPSHOT,
  RETRY_AFTER_SECONDS,
  ROUTE,
  type StateStoreSurface,
} from './api.ts';
import {
  LockUnavailableError,
  MIGRATION_LOCK,
  STARTUP_LOCK_TIMEOUT_MS,
  WRITE_LOCK_TIMEOUT_MS,
} from './locks.ts';
import { EMPTY_STORE_REMEDY, EmptyStoreError, StaleRevisionError, StateStore } from './store.ts';
import { seedState } from '../src/state/seed';
import type { AppState } from '../src/domain/types';
import { ALL_EDIT, NO_GRANTS, type PageGrants } from '../src/domain/pages.ts';

let store: StateStore;
const url = `http://localhost${ROUTE}`;

/**
 * `handleStateRequest` logs every failure it answers, and a third of this file
 * makes it fail on purpose.
 *
 * Silenced so a passing run is quiet -- it was printing a full stack per refusal
 * into the suite's stderr -- and SPIED rather than merely silenced, because what
 * the log says is itself a property here: an anticipated refusal gets one line
 * and an unanticipated failure keeps its stack. server/state.test.ts makes the
 * same trade for the boot page.
 */
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  logged.mockRestore();
});

/**
 * `mayAutoSeed` for every call in this file: this store is the embedded PGlite
 * one, which IS allowed to be filled by a client.
 *
 * Still named rather than inlined as `true`, even though the argument is an
 * options object now and `{ mayAutoSeed: true }` would already read: this says
 * WHICH DATABASE is open, which is the fact the policy is a property of. The
 * configured case -- and the 503 it now produces where a warm process used to
 * answer 204 -- has its own describe at the bottom.
 */
const EMBEDDED = true;

beforeAll(async () => {
  store = await StateStore.open({ log: () => {} });
});

afterAll(async () => {
  await store.close();
});

/**
 * The provider `handleStateRequest` takes, wrapped around a store that is
 * already open.
 *
 * It takes a provider rather than a store so that the OPEN is inside its catch
 * too -- app/api/state/route.ts used to await it outside, and every open failure
 * bypassed the whole contract this file tests. Most tests here have nothing to
 * say about the open, so they say it succeeded and move on; the ones at the
 * bottom are the ones that make it fail.
 */
const opened = (s: StateStoreSurface) => () => Promise.resolve(s);

const send = (init?: RequestInit) =>
  handleStateRequest(opened(store), new Request(url, init), { mayAutoSeed: EMBEDDED });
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

    // AND SAYS WHICH OF THE TWO 400s IT IS, which the first version of this
    // assertion could not: it read `body.errors`, a field the response has never
    // had under any implementation, so it passed unconditionally. The claim
    // being made is that `db/wire.ts` mints this text and the PARSER's own
    // message is not used -- `JSON.parse` quotes the offending fragment of the
    // input, and this body goes back over the wire.
    const body = (await res.json()) as { error: string; details: string[] };
    expect(body.error).toBe(INVALID_SNAPSHOT);
    expect(body.details).toEqual(['body is not valid JSON']);
    // V8's message is `Unexpected token ... in JSON at position N`. None of it.
    expect(JSON.stringify(body)).not.toContain('position');
    expect(JSON.stringify(body)).not.toContain('Unexpected');
    expect(JSON.stringify(body)).not.toContain('not json');
  });

  it('rejects a snapshot the SCHEMA refuses, and rolls back', async () => {
    // A DANGLING FOREIGN KEY, which is what still reaches the database now that
    // db/wire.ts parses the body first. This test used to set a negative `fte`;
    // that is a range check on a column and the wire schema catches it before the
    // store is touched, so it stopped exercising the rollback its own name
    // promises. A `rowId` pointing at an estimate row that is not in the payload
    // is the case only Postgres can know about -- 23503 -- and it is what
    // `isClientDataError` exists to let through.
    const before = await store.read();
    const bad = (await store.read()).data;
    bad.estimates[0]!.rowId = 'no-such-estimate-row';

    const res = await put(bad, before.revision);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    // The driver's own sentence, which is allowed here and only here: SQLSTATE
    // class 23 describes the client's own payload back to it.
    expect(body.error).toContain('violates foreign key constraint');
    expect((await store.read()).revision).toBe(before.revision);
    expect((await store.read()).data).toEqual(before.data);
  });

  it('refuses a snapshot the WIRE SCHEMA rejects before the store is written to', async () => {
    // THE COUNTER-TEST TO THE ONE ABOVE, and the point of db/wire.ts. A negative
    // `fte` used to travel all the way to Postgres: fourteen DELETEs, ~660
    // inserts, a check constraint, a rollback, and a 400 whose body was the
    // driver's sentence about a column name the client has never heard of. It is
    // now refused by a parse.
    //
    // A STORE THAT FAILS IF WRITTEN TO is how "before" is proved rather than
    // asserted. Checking that the revision did not move would pass either way --
    // the transaction rolls back -- so it would not distinguish the fix from the
    // bug it replaces.
    const refuses: StateStoreSurface = {
      has: () => Promise.resolve(true),
      read: () => Promise.resolve({ data: seedState(), revision: 2 }),
      revision: () => Promise.resolve(2),
      write: () => Promise.reject(new Error('write() must not be reached')),
    };
    const bad = seedState();
    bad.estimates[0]!.fte = -1;

    const res = await handleStateRequest(
      opened(refuses),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bad),
      }),
      { mayAutoSeed: EMBEDDED },
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: string[] };
    expect(body.error).toBe(INVALID_SNAPSHOT);
    expect(body.details).toContain('estimates[0].fte must be a finite number >= 0');
    // Not the redacted 500, which is what a TypeError from the mapper would have
    // produced for a body malformed in a different way.
    expect(body.error).not.toBe(INTERNAL_ERROR);
    expect(res.headers.get('x-state-revision')).toBe('2');
  });

  it('round-trips a body of 40k multi-byte characters', async () => {
    const data = (await store.read()).data;
    data.projects[0]!.description = `Réunion — ${'ü'.repeat(40000)} €`;
    const res = await put(data);
    expect(res.status).toBe(200);
    expect((await store.read()).data.projects[0]!.description).toBe(data.projects[0]!.description);
  });
});

describe('PUT /api/state inside a write scope', () => {
  // The caller holds edit on Team only. db/api.ts measures the change against
  // the stored snapshot, so what the body contains decides, not where it came from.
  const TEAM_ONLY: PageGrants = { ...NO_GRANTS, team: 'edit', estimates: 'view' };
  const scoped = (data: AppState, ifMatch?: number, writeScope: PageGrants = TEAM_ONLY) =>
    handleStateRequest(
      opened(store),
      new Request(url, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(ifMatch === undefined ? {} : { 'If-Match': String(ifMatch) }),
        },
        body: JSON.stringify(data),
      }),
      { mayAutoSeed: EMBEDDED, writeScope },
    );

  it('accepts a change to a page the caller may edit', async () => {
    const { data, revision } = await store.read();
    const a = data.allocations[0]!;
    data.allocations[0] = { ...a, fte: a.fte + 0.25 };
    const res = await scoped(data, revision);
    expect(res.status).toBe(200);
    expect(await store.revision()).toBe(revision + 1);
  });

  it('accepts an unchanged snapshot with a new updatedAt, which is every boot', async () => {
    const { data, revision } = await store.read();
    data.meta = { ...data.meta, updatedAt: new Date().toISOString() };
    expect((await scoped(data, revision)).status).toBe(200);
  });

  it('refuses a change to a page the caller may only view, names it, and writes nothing', async () => {
    const { data, revision } = await store.read();
    data.projects[0] = { ...data.projects[0]!, descoped: !data.projects[0]!.descoped };
    const res = await scoped(data, revision);
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string; scope: boolean };
    expect(body.scope).toBe(true);
    expect(body.error).toContain('Quotations');
    expect(await store.revision()).toBe(revision);
  });

  it('diffs a full Financials editor who lacks Delivery Monitor edit, and refuses a plan-link change', async () => {
    const FINANCIALS: PageGrants = {
      ...NO_GRANTS,
      team: 'edit',
      estimates: 'edit',
      contracting: 'edit',
      financials_settings: 'edit',
      delivery_monitor: 'view',
    };
    const { data, revision } = await store.read();
    data.planLinks = [...data.planLinks, { projectId: data.projects[0]!.id, planId: 'plan-x' }];
    const res = await scoped(data, revision, FINANCIALS);
    expect(res.status).toBe(403);
    expect(await store.revision()).toBe(revision);

    // The same person's own pages still save.
    const fresh = await store.read();
    const a = fresh.data.allocations[0]!;
    fresh.data.allocations[0] = { ...a, fte: a.fte + 0.25 };
    expect((await scoped(fresh.data, fresh.revision, FINANCIALS)).status).toBe(200);
  });

  it('measures an unconditional write against the store, and still refuses', async () => {
    const { data, revision } = await store.read();
    data.rateConfig = { ...data.rateConfig, baselineRate: data.rateConfig.baselineRate + 1 };
    const res = await scoped(data);
    expect(res.status).toBe(403);
    expect(await store.revision()).toBe(revision);
  });

  it('answers a behind client with the usual 409, not a refusal measured against the wrong base', async () => {
    const { data, revision } = await store.read();
    await put(data, revision); // someone else commits first
    const res = await scoped(data, revision);
    expect(res.status).toBe(409);
  });

  it('skips the measurement for edit on every page that owns something', async () => {
    const { data, revision } = await store.read();
    data.rateConfig = { ...data.rateConfig, baselineRate: data.rateConfig.baselineRate + 1 };
    const res = await scoped(data, revision, { ...ALL_EDIT, roadmap: 'none' });
    expect(res.status).toBe(200);
  });

  // AN If-Match AHEAD OF THE STORE. The basis the change is measured against is
  // the one read here; a basis the store has not reached yet was never measured,
  // so it is answered like a behind one -- 409, adopt, retry -- and never written.
  it('refuses an If-Match AHEAD of the store with a 409, and never writes', async () => {
    const { data, revision } = await store.read();
    const writes: unknown[] = [];
    const recording: StateStoreSurface = {
      has: () => store.has(),
      read: () => store.read(),
      revision: () => store.revision(),
      write: (d, e) => {
        writes.push(e);
        return store.write(d, e);
      },
    };
    data.rateConfig = { ...data.rateConfig, baselineRate: data.rateConfig.baselineRate + 1 };
    const res = await handleStateRequest(
      opened(recording),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': String(revision + 1) },
        body: JSON.stringify(data),
      }),
      { mayAutoSeed: EMBEDDED, writeScope: TEAM_ONLY },
    );
    expect(res.status).toBe(409);
    const body = (await res.json()) as { revision: number; expected: number };
    expect(body).toMatchObject({ revision, expected: revision + 1 });
    expect(writes).toEqual([]);
    expect(await store.revision()).toBe(revision);
  });

  it('refuses an ahead If-Match even when a concurrent save makes it current before the write', async () => {
    // THE RACE, MADE DETERMINISTIC. This store's read() returns the snapshot at
    // R and then lets someone else's in-scope save commit R+1 before the handler
    // reaches write(). An out-of-scope change sent with If-Match R+1 would then
    // pass the store's own revision check -- the scope diff, measured against R,
    // would never have run on it.
    const before = await store.read();
    const racing: StateStoreSurface = {
      has: () => store.has(),
      read: async () => {
        const snap = await store.read();
        await store.write(snap.data, snap.revision);
        return snap;
      },
      revision: () => store.revision(),
      write: (d, e) => store.write(d, e),
    };
    const hostile = structuredClone(before.data);
    hostile.rateConfig = {
      ...hostile.rateConfig,
      baselineRate: hostile.rateConfig.baselineRate + 100,
    };
    const res = await handleStateRequest(
      opened(racing),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': String(before.revision + 1) },
        body: JSON.stringify(hostile),
      }),
      { mayAutoSeed: EMBEDDED, writeScope: TEAM_ONLY },
    );
    expect(res.status).toBe(409);
    expect((await store.read()).data.rateConfig).toEqual(before.data.rateConfig);
  });
});

describe('PUT /api/state with an oversized body', () => {
  it('answers 413 for a chunked body past the cap, and writes nothing', async () => {
    const revision = await store.revision();
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        // Up to 40 MB of spaces, past the 25 MB cap, with no Content-Length.
        if (sent >= 40) controller.close();
        else {
          sent += 1;
          controller.enqueue(chunk);
        }
      },
    });
    const res = await handleStateRequest(
      opened(store),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: stream,
        duplex: 'half',
      } as RequestInit),
      { mayAutoSeed: EMBEDDED, writeScope: ALL_EDIT },
    );
    expect(res.status).toBe(413);
    expect(sent, 'the reader stops soon after the cap').toBeLessThan(40);
    expect(await store.revision()).toBe(revision);
  });

  it('answers 413 for a declared length past the cap, before reading it', async () => {
    const res = await handleStateRequest(
      opened(store),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Content-Length': String(26 * 1024 * 1024) },
        body: '{}',
      }),
      { mayAutoSeed: EMBEDDED, writeScope: ALL_EDIT },
    );
    expect(res.status).toBe(413);
  });
});

describe('PUT /api/state that would empty the dataset', () => {
  /** Every collection a snapshot write stores, emptied; the scalars kept. */
  const emptied = (from: AppState): AppState => ({
    ...from,
    skillProfiles: [],
    resources: [],
    allocations: [],
    resourceQuarters: [],
    projects: [],
    estimateRows: [],
    estimates: [],
    sows: [],
    businessDayOverrides: [],
    projectNames: [],
    planLinks: [],
  });

  it('refuses to replace a present dataset with an empty one, and writes nothing', async () => {
    const before = await store.read();
    const res = await put(emptied(before.data), before.revision);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe(EMPTY_WRITE_REFUSED);
    expect(await store.revision()).toBe(before.revision);
    expect((await store.read()).data.projects).toHaveLength(before.data.projects.length);
  });

  it('refuses it for an editor of every page too', async () => {
    const before = await store.read();
    const res = await handleStateRequest(
      opened(store),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(emptied(before.data)),
      }),
      { mayAutoSeed: EMBEDDED, writeScope: ALL_EDIT },
    );
    expect(res.status).toBe(400);
    expect(await store.revision()).toBe(before.revision);
  });

  it('still lets an empty snapshot CREATE a store that has none', async () => {
    const writes: unknown[] = [];
    const absent: StateStoreSurface = {
      has: () => Promise.resolve(false),
      read: () => Promise.reject(new Error('read() must not be reached')),
      revision: () => Promise.resolve(0),
      write: (d) => {
        writes.push(d);
        return Promise.resolve(1);
      },
    };
    const res = await handleStateRequest(
      opened(absent),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(emptied(seedState())),
      }),
      { mayAutoSeed: EMBEDDED },
    );
    expect(res.status).toBe(200);
    expect(writes).toHaveLength(1);
  });

  it('still accepts a write that removes some rows but not all', async () => {
    const { data, revision } = await store.read();
    data.allocations = data.allocations.slice(1);
    expect((await put(data, revision)).status).toBe(200);
  });
});

describe('the audit line a successful write leaves', () => {
  let info: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    info = vi.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => {
    info.mockRestore();
  });

  const writeAs = (data: AppState, ifMatch: number, actor?: string) =>
    handleStateRequest(
      opened(store),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': String(ifMatch) },
        body: JSON.stringify(data),
      }),
      { mayAutoSeed: EMBEDDED, actor },
    );

  /** The entries logged, parsed from the one structured line format. */
  const entries = () =>
    info.mock.calls
      .map((args: unknown[]) => String(args[0]))
      .filter((line: string) => line.startsWith('[state] write '))
      .map((line: string) => JSON.parse(line.slice('[state] write '.length)) as AuditEntry);
  type AuditEntry = {
    event: string;
    revision: number;
    basis: number;
    sub: string | null;
    units: string[];
    exact: boolean;
  };

  it('names the revision, the actor and what changed, in one line', async () => {
    const { data, revision } = await store.read();
    data.rateConfig = { ...data.rateConfig, baselineRate: data.rateConfig.baselineRate + 1 };
    const res = await writeAs(data, revision, 'test|actor-1');
    expect(res.status).toBe(200);
    expect(entries()).toEqual([
      {
        event: 'state-write',
        revision: revision + 1,
        basis: revision,
        sub: 'test|actor-1',
        units: ['the rate card'],
        exact: true,
      },
    ]);
  });

  it('logs nothing for a write that was refused', async () => {
    const { data, revision } = await store.read();
    await put(data, revision);
    info.mockClear();
    expect((await writeAs(data, revision, 'test|actor-1')).status).toBe(409);
    expect(entries()).toEqual([]);
  });

  it('says null for the actor when an embedded caller names none', async () => {
    const { data, revision } = await store.read();
    await writeAs(data, revision);
    expect(entries()[0]?.sub).toBeNull();
  });

  /** The durable rows (migration 0021), oldest first. */
  const rows = () =>
    store.db.query<{
      revision: number;
      basis: number | null;
      actor_sub: string | null;
      units: unknown;
      exact: boolean;
    }>('SELECT revision, basis, actor_sub, units, exact FROM state_write_log ORDER BY id');

  it('keeps the same facts in a state_write_log row, written with the write', async () => {
    const before = (await rows()).length;
    const { data, revision } = await store.read();
    data.rateConfig = { ...data.rateConfig, baselineRate: data.rateConfig.baselineRate + 1 };
    expect((await writeAs(data, revision, 'test|actor-1')).status).toBe(200);
    const all = await rows();
    expect(all).toHaveLength(before + 1);
    expect(all.at(-1)).toEqual({
      revision: revision + 1,
      basis: revision,
      actor_sub: 'test|actor-1',
      units: ['the rate card'],
      exact: true,
    });
  });

  it('leaves no row for a refused write', async () => {
    const { data, revision } = await store.read();
    await put(data, revision);
    const before = (await rows()).length;
    expect((await writeAs(data, revision, 'test|actor-1')).status).toBe(409);
    expect(await rows()).toHaveLength(before);
  });

  it('holds category labels only, never a submitted value', async () => {
    const { data, revision } = await store.read();
    const marker = 424242.4242;
    data.rateConfig = { ...data.rateConfig, baselineRate: marker };
    await writeAs(data, revision, 'test|actor-1');
    const text = JSON.stringify(await rows());
    expect(text).not.toContain(String(marker));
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
      opened(contended),
      new Request(url, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(ifMatch === undefined ? {} : { 'If-Match': String(ifMatch) }),
        },
        body: JSON.stringify(data),
      }),
      { mayAutoSeed: EMBEDDED },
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
      opened(stale),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify((await store.read()).data),
      }),
      { mayAutoSeed: EMBEDDED },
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
      opened(storeThatRefuses),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': '1' },
        body: JSON.stringify(seedState()),
      }),
      { mayAutoSeed: EMBEDDED },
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
      opened(storeThatIsContended),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': '2' },
        body: JSON.stringify(seedState()),
      }),
      { mayAutoSeed: EMBEDDED },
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

describe('a store that cannot be OPENED', () => {
  // THE FAILURE THE CONTRACT MISSED ENTIRELY, and the most likely one of the lot.
  // app/api/state/route.ts read `handleStateRequest(await stateStore(), request)`,
  // which put the open outside this handler's only catch: an unreachable host, a
  // bad connection option, a contended MIGRATION_LOCK and the empty-database
  // refusal all propagated to Next, which rethrows and renders its own opaque
  // 500. No log line of ours, no `Retry-After`, no remedy, and no way to tell the
  // seed refusal apart from a dead endpoint. `handleStateRequest` takes the
  // provider now, so the open is one of the things the catch covers -- and these
  // are the tests that hold that.

  const failsToOpen = (e: unknown) => () => Promise.reject(e);

  const attempt = (e: unknown) =>
    handleStateRequest(
      failsToOpen(e),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': '1' },
        body: JSON.stringify(seedState()),
      }),
      { mayAutoSeed: EMBEDDED },
    );

  it('answers 500 with a reference, and REPEATS NOTHING the driver said', async () => {
    // The assertion Phase 2 deferred, whose deferral did not survive review: the
    // boot page redacts this exact text on this exact deployment with this exact
    // absence of auth in front of it, and a fetch response is one devtools pane
    // away from the same screenshot.
    const driver = new Error('getaddrinfo ENOTFOUND ep-cool-name-123.eu-central-1.aws.neon.tech');
    const res = await attempt(driver);

    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; reference: string };
    expect(body.error).toBe(INTERNAL_ERROR);
    // Present and quotable. The trade only works if the page's half of it exists.
    expect(body.reference).toMatch(/^[0-9A-Z]+$/);

    // Against the whole serialised body, not just `error`: a leak through a
    // second field would be the same leak.
    const sent = JSON.stringify(body);
    expect(sent).not.toContain(driver.message);
    expect(sent).not.toContain('neon.tech');
    expect(sent).not.toContain('ENOTFOUND');
  });

  it('answers 503 and the remedy when the database is configured and empty', async () => {
    // NOT the 500, because this one is anticipated and has an answer. And not
    // the contended-lock 503 either: no `Retry-After`, because retrying does not
    // help -- a human has to load the data.
    const res = await attempt(new EmptyStoreError());

    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBeNull();
    const body = (await res.json()) as { error: string; reference: string };
    expect(body.error).toBe(EMPTY_STORE_REMEDY);
    expect(body.error).toContain('Neon point-in-time restore');
    expect(body.reference).toMatch(/^[0-9A-Z]+$/);
  });

  it('answers 503 with Retry-After when a MIGRATION lock never cleared', async () => {
    // The retryable open failure, and the one three comments promised before
    // this branch existed -- app/api/state/route.ts's included. `openDb` takes
    // MIGRATION_LOCK, so two concurrent cold starts against an unmigrated
    // database put one of them here; come back in RETRY_AFTER_SECONDS and the
    // winner has committed. Without this branch it got the reference-only 500,
    // which is the one answer that is both true and useless.
    //
    // The message is safe to send for the same reason EMPTY_STORE_REMEDY is: it
    // interpolates a wait in milliseconds and a numeric lock key, and the
    // driver's real error stays on `e.cause`.
    const contendedOpen = new LockUnavailableError(
      STARTUP_LOCK_TIMEOUT_MS,
      MIGRATION_LOCK,
      new Error('55P03'),
    );
    const res = await attempt(contendedOpen);

    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe(String(RETRY_AFTER_SECONDS));
    const body = (await res.json()) as {
      error: string;
      retryAfterSeconds: number;
      reference: string;
    };
    expect(body.error).toBe(contendedOpen.message);
    expect(body.retryAfterSeconds).toBe(RETRY_AFTER_SECONDS);
    expect(body.reference).toMatch(/^[0-9A-Z]+$/);
    // The driver's own error is the operator's, not the client's.
    expect(JSON.stringify(body)).not.toContain('55P03');

    // AND THE OPERATOR'S HALF, which the line above only asserts the absence
    // of. Until this assertion the log VOLUME of this branch was pinned
    // nowhere, and the plausible next edit is the one that breaks it: the
    // empty-store refusal below is deliberately logged as one quiet line, and
    // "both are anticipated 503s, so hoist the quiet line above both branches"
    // reads as a tidy-up. It is not. `EmptyStoreError` is constructed with no
    // arguments; a `LockUnavailableError` carries the driver's real error on
    // `cause`, and once the BODY has withheld the SQLSTATE that object is the
    // only place a contended cold start leaves it. Suppressing it would delete
    // the sole diagnostic for the failure this branch exists to answer -- with
    // every other assertion in this file still green.
    expect(logged).toHaveBeenCalledOnce();
    expect(String(logged.mock.calls[0]?.[0])).toContain('failed');
    expect(logged.mock.calls[0]?.[1]).toBe(contendedOpen);
    expect((logged.mock.calls[0]?.[1] as Error).cause).toBe(contendedOpen.cause);
  });

  it('still answers 503 for a refusal raised through a DUPLICATED module', async () => {
    // Same construction as the 409 and the contended-lock tests above, and the
    // same reason: db/store.ts is compiled twice, so there are two
    // EmptyStoreError classes and `instanceof` matches only one of them. A
    // regression here would answer the reference-only 500 instead -- the
    // deployment that has loaded no data would say "quote this number" rather
    // than "restore the database", which is the one boot failure where the
    // reader and the fixer are the same person.
    class ForeignEmptyStoreError extends Error {
      constructor() {
        super(EMPTY_STORE_REMEDY);
        this.name = 'EmptyStoreError';
      }
    }
    const res = await attempt(new ForeignEmptyStoreError());

    expect(res.status).toBe(503);
    expect(res.status).not.toBe(500);
    expect(((await res.json()) as { error: string }).error).toBe(EMPTY_STORE_REMEDY);
  });
});

describe('a WRITE that fails for a reason the client did not cause', () => {
  // THE LEAK THE 500 FIX DID NOT CLOSE, found by review and reproduced before it
  // was fixed. The 400 at the bottom of the PUT catch was the CATCH-ALL, not the
  // constraint branch its comment described, so a Neon compute suspending
  // mid-transaction or a pooler dropping the connection was answered
  // `400 {"error":"Connection terminated unexpectedly (ep-....aws.neon.tech)"}`
  // -- the endpoint hostname, in an HTTP body, on the same unauthenticated
  // preview URL the 500 beside it redacts for. `store.revision()` on the next
  // line is a fresh query and succeeds after the driver reconnects, so nothing
  // pushed it onto the redacted path.
  //
  // Wrong status as well as wrong body: 400 tells the client its snapshot
  // violates the schema, about data that is fine, which is verbatim the argument
  // db/locks.ts already makes for why 55P03 needed its own translation.
  //
  // `isClientDataError` in db/api.ts is the fix, and these are the two halves of
  // it: an infrastructure SQLSTATE is redacted, and a constraint SQLSTATE still
  // says which constraint.
  const failingWrite = (e: unknown): StateStoreSurface => ({
    has: () => Promise.resolve(true),
    read: () => Promise.resolve({ data: seedState(), revision: 2 }),
    revision: () => Promise.resolve(2),
    write: () => Promise.reject(e),
  });

  const putThrough = (store: StateStoreSurface) =>
    handleStateRequest(
      opened(store),
      new Request(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(seedState()),
      }),
      { mayAutoSeed: EMBEDDED },
    );

  it('redacts an infrastructure SQLSTATE instead of calling it a bad snapshot', async () => {
    // 57P01, `admin_shutdown`: what Neon raises when it suspends a compute under
    // an open transaction. A real Postgres error object, `code` and all -- which
    // is what makes it a fair test of a check that keys on `code`.
    const suspended = Object.assign(
      new Error('terminating connection due to administrator command'),
      { code: '57P01' },
    );
    const res = await putThrough(failingWrite(suspended));

    expect(res.status).toBe(500);
    expect(res.status).not.toBe(400);
    const body = (await res.json()) as { error: string; reference: string };
    expect(body.error).toBe(INTERNAL_ERROR);
    expect(body.reference).toMatch(/^[0-9A-Z]+$/);
    expect(JSON.stringify(body)).not.toContain(suspended.message);
  });

  it('redacts a driver error that carries no SQLSTATE at all', async () => {
    // FAILS CLOSED, which is the whole reason there is no message fallback. The
    // exact shape the review reproduced: a bare Error naming the endpoint.
    const dropped = new Error(
      'Connection terminated unexpectedly (ep-cool-name-123.eu-central-1.aws.neon.tech)',
    );
    const res = await putThrough(failingWrite(dropped));

    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe(INTERNAL_ERROR);
    expect(JSON.stringify(body)).not.toContain('neon.tech');
    expect(JSON.stringify(body)).not.toContain('Connection terminated');
  });

  it('still answers 400 and names the constraint for bad data the client sent', async () => {
    // THE COUNTER-TEST, and without it the fix above could be "redact
    // everything", which would take the one useful 400 in the contract with it.
    // 23514 is what a negative FTE actually raises -- measured on PGlite, and
    // asserted end to end by "rejects a snapshot that violates the schema" above.
    const violated = Object.assign(
      new Error('new row for relation "estimate" violates check constraint "estimate_fte_check"'),
      { code: '23514' },
    );
    const res = await putThrough(failingWrite(violated));

    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(violated.message);
    expect(res.headers.get('x-state-revision')).toBe('2');
  });
});

describe('a store that fails MID-REQUEST', () => {
  // The other half of the redaction, and the case that makes it non-theoretical:
  // a Neon socket dropped between the open and the read. The store opened fine,
  // so the provider resolves; `has()` is where it dies. Same catch, same
  // redaction -- and the 400 and 409 paths beside it still say everything,
  // because those describe the client's own payload back to it.
  const droppedMidRead: StateStoreSurface = {
    has: () =>
      Promise.reject(
        new Error('Connection terminated unexpectedly (ep-cool-name-123.aws.neon.tech)'),
      ),
    read: () => Promise.resolve({ data: seedState(), revision: 2 }),
    revision: () => Promise.resolve(2),
    write: () => Promise.resolve(3),
  };

  it('answers 500 with a reference and no driver text', async () => {
    const res = await handleStateRequest(() => Promise.resolve(droppedMidRead), new Request(url), {
      mayAutoSeed: EMBEDDED,
    });

    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; reference: string };
    expect(body.error).toBe(INTERNAL_ERROR);
    expect(body.reference).toMatch(/^[0-9A-Z]+$/);
    expect(JSON.stringify(body)).not.toContain('neon.tech');
    expect(JSON.stringify(body)).not.toContain('Connection terminated');
  });
});

describe('an empty CONFIGURED store answers the same however warm the process is', () => {
  // THE INHERITED INCONSISTENCY THIS PHASE CLOSES. `StateStore.open` refuses an
  // empty configured database, so a COLD invocation propagated EmptyStoreError
  // out of the open and got 503 + the remedy (the describe above pins that). A
  // WARM process, whose database was emptied after it opened, answered GET 204:
  // the store was there and `has()` was false, and nothing between the store and
  // the wire asked the seed policy again.
  //
  // One database state, two answers, chosen by how old the serverless instance
  // was. Benign for THIS app's browser client -- `adoptServerState` returns early
  // on anything that is not `data` -- and a hazard the moment a non-browser
  // consumer reads 204 as "seed me", which for an internet-facing endpoint is
  // one integration away.
  //
  // The store here is emptied rather than unopenable, which is the whole point:
  // a test that made `open()` throw would exercise the branch that already
  // worked. `mayAutoSeed: false` is the configured policy, injected, so this runs
  // wherever `npm test` does.
  const emptied: StateStoreSurface = {
    has: () => Promise.resolve(false),
    revision: () => Promise.resolve(0),
    read: () => Promise.reject(new Error('the refusal must land before read()')),
    write: () => Promise.reject(new Error('the refusal must land before write()')),
  };

  const CONFIGURED = false;

  const ask = (method: string) =>
    handleStateRequest(
      opened(emptied),
      new Request(url, {
        method,
        ...(method === 'PUT'
          ? {
              headers: { 'Content-Type': 'application/json', 'If-Match': '0' },
              body: JSON.stringify(seedState()),
            }
          : {}),
      }),
      { mayAutoSeed: CONFIGURED },
    );

  for (const method of ['GET', 'HEAD', 'PUT']) {
    it(`answers ${method} with 503 and the remedy, never 204`, async () => {
      const res = await ask(method);

      expect(res.status).toBe(503);
      // 204 is the specific wrong answer for GET and HEAD, and 200 for PUT --
      // spelled out because those are what the code did before, and a status
      // assertion alone would not say which regression it is guarding.
      expect(res.status).not.toBe(204);
      expect(res.status).not.toBe(200);
      // No `Retry-After`: waiting does not load data, and a header promising
      // otherwise would be a lie. Same reasoning as the cold-open 503 above.
      expect(res.headers.get('retry-after')).toBeNull();
    });
  }

  it('says how the data arrives, and nothing about the database', async () => {
    const res = await ask('GET');
    const body = (await res.json()) as { error: string; reference: string };

    expect(body.error).toBe(EMPTY_STORE_REMEDY);
    expect(body.error).toContain('Neon point-in-time restore');
    expect(body.reference).toMatch(/^[0-9A-Z]+$/);
  });

  it('logs ONE line per refusal, with no stack, on every method a tab uses', async () => {
    // THE COST THAT SCALES WITH THE WRONG THING. The refusal is re-checked per
    // request -- that is what closes the warm/cold split this describe is about
    // -- so the fix for the inconsistency also made the log run per request. An
    // `EmptyStoreError` is constructed with no arguments and raised from one line
    // in `refuseEmptyStore`, so its stack points at code the reader already has
    // open; printing it for every GET, HEAD and PUT buries the failures that
    // genuinely need one. A polled deployment is the case, and it is the case
    // most likely to be pointed at an empty database.
    for (const method of ['GET', 'HEAD', 'PUT']) {
      logged.mockClear();

      await ask(method);

      expect(logged).toHaveBeenCalledOnce();
      const [line, ...rest] = logged.mock.calls[0] ?? [];
      // The assertion that fails on the old code: the error object was passed as
      // a second argument, and that is what printed the stack.
      expect(rest).toEqual([]);
      expect(String(line)).toContain(method);
      expect(String(line)).toContain('Neon point-in-time restore');
      expect(String(line)).not.toContain('EmptyStoreError');
    }
  });

  it('keeps the stack for a failure nobody anticipated', async () => {
    // THE BOUNDARY of the line above. A store that cannot be opened is the case
    // a stack exists for: nobody has read its message, and the stack is the only
    // thing that says where it came from. "Log less" must not spread from the
    // refusal to it -- so this fails if the suppression is ever made
    // unconditional, which is the plausible next edit.
    const unopenable = () => Promise.reject(new Error('getaddrinfo ENOTFOUND ep-x.neon.tech'));

    await handleStateRequest(unopenable, new Request(url), { mayAutoSeed: CONFIGURED });

    expect(logged).toHaveBeenCalledOnce();
    expect(String(logged.mock.calls[0]?.[0])).toContain('failed');
    expect(logged.mock.calls[0]?.[1]).toBeInstanceOf(Error);
  });

  it('never reaches read() or write(), so the refusal is before the query', async () => {
    // Both stubs reject with a distinguishable message, so a refusal that came
    // from the wrong place would surface as the redacted 500 rather than as this
    // 503 -- which is what makes "before" a property this test can see.
    for (const method of ['GET', 'PUT']) {
      const res = await ask(method);
      expect(JSON.stringify(await res.json())).not.toContain('must land before');
    }
  });

  it('still answers normally when the SAME configured store holds data', async () => {
    // The counter-test, and the reason the check is `!present && !mayAutoSeed`
    // rather than "a configured store is refused". Every production deployment is
    // a configured store WITH data in it -- that is the entire point of Phase 4 --
    // so a check that refused all of them would ship a deployment that never
    // answers.
    const populated: StateStoreSurface = {
      has: () => Promise.resolve(true),
      revision: () => Promise.resolve(7),
      read: () => Promise.resolve({ data: seedState(), revision: 7 }),
      write: () => Promise.resolve(8),
    };

    const res = await handleStateRequest(opened(populated), new Request(url), {
      mayAutoSeed: CONFIGURED,
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('x-state-revision')).toBe('7');
  });

  it('lets an EMBEDDED store answer 204, which is what the client seeds from', async () => {
    // The other counter-test: an in-memory PGlite database with no db/seed.sql is
    // SUPPOSED to let the browser write the first snapshot. That is README's boot
    // table, third row, and collapsing it into the refusal would break `npm run
    // dev` on a fresh machine.
    const res = await handleStateRequest(opened(emptied), new Request(url), {
      mayAutoSeed: EMBEDDED,
    });

    expect(res.status).toBe(204);
    expect(res.headers.get('x-state-revision')).toBe('0');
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
