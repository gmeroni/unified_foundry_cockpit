// The /api/state wire contract, exercised over a real HTTP server.
//
// The body shape is unchanged from the JSON-file era, so these also guard
// against breaking the client without touching it: a bare AppState in, a bare
// AppState out, with the revision in headers.

import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStateMiddleware } from './api.ts';
import { StateStore } from './store.ts';
import { seedState } from '../src/state/seed';
import type { AppState } from '../src/domain/types';

let server: Server;
let store: StateStore;
let base: string;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'ufrm-api-'));
  store = new StateStore({ dbFile: path.join(dir, 'cockpit.db'), log: () => {} });
  const middleware = createStateMiddleware(store);
  server = createServer((req, res) =>
    middleware(req, res, () => {
      res.statusCode = 404;
      res.end();
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const get = () => fetch(`${base}/api/state`);
const put = (data: AppState, ifMatch?: number) =>
  fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(ifMatch === undefined ? {} : { 'If-Match': String(ifMatch) }),
    },
    body: JSON.stringify(data),
  });

describe('GET /api/state', () => {
  it('returns the snapshot and its revision', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(Number(res.headers.get('x-state-revision'))).toBe(store.revision());
    const data = (await res.json()) as AppState;
    expect(data.projects).toHaveLength(seedState().projects.length);
  });

  it('answers HEAD with the revision and no body', async () => {
    const res = await fetch(`${base}/api/state`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(Number(res.headers.get('x-state-revision'))).toBe(store.revision());
    expect(await res.text()).toBe('');
  });

  it('is not cached', async () => {
    expect((await get()).headers.get('cache-control')).toBe('no-store');
  });
});

describe('PUT /api/state', () => {
  it('accepts a write and returns the new revision', async () => {
    const { data, revision } = store.read();
    data.projects[0]!.name = 'Renamed by PUT';
    const res = await put(data, revision);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; revision: number };
    expect(body).toEqual({ ok: true, revision: revision + 1 });
    expect(store.read().data.projects[0]!.name).toBe('Renamed by PUT');
  });

  it('answers 409 when the client is behind, and reports where the store is', async () => {
    const stale = store.read();
    await put(stale.data, stale.revision); // someone else commits first

    const res = await put(stale.data, stale.revision);
    expect(res.status).toBe(409);
    const body = (await res.json()) as { revision: number; expected: number };
    expect(body.expected).toBe(stale.revision);
    expect(body.revision).toBe(store.revision());
    expect(Number(res.headers.get('x-state-revision'))).toBe(store.revision());
  });

  it('writes unconditionally when If-Match is absent', async () => {
    const res = await put(store.read().data);
    expect(res.status).toBe(200);
  });

  it('rejects invalid JSON without touching the store', async () => {
    const before = store.revision();
    const res = await fetch(`${base}/api/state`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: '{ not json',
    });
    expect(res.status).toBe(400);
    expect(store.revision()).toBe(before);
  });

  it('rejects a snapshot that violates the schema, and rolls back', async () => {
    const before = store.read();
    const bad = store.read().data;
    bad.estimates[0]!.fte = -1;

    const res = await put(bad, before.revision);
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: string }).toHaveProperty('error');
    expect(store.read().revision).toBe(before.revision);
    expect(store.read().data).toEqual(before.data);
  });

  it('survives a body split across chunk boundaries mid-character', async () => {
    // The old file API decoded each chunk separately, so any multi-byte
    // character straddling a boundary became two U+FFFD. The live store is
    // 62 KB and holds non-ASCII, well past the single-chunk regime.
    const data = store.read().data;
    data.projects[0]!.description = `Réunion — ${'ü'.repeat(40000)} €`;
    const res = await put(data);
    expect(res.status).toBe(200);
    expect(store.read().data.projects[0]!.description).toBe(data.projects[0]!.description);
  });
});

describe('routing', () => {
  it('passes other paths through to the next handler', async () => {
    expect((await fetch(`${base}/anything-else`)).status).toBe(404);
  });

  it('rejects methods it does not implement', async () => {
    const res = await fetch(`${base}/api/state`, { method: 'DELETE' });
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toContain('PUT');
  });
});
