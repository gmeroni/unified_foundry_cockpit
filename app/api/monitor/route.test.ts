// The Monitor route's WIRING: the grant on each method, the body cap, the parser
// and the status codes. db/monitor.test.ts pins what the feed holds and how an op
// is stored; this pins who gets to do either.
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced, which
// leaves the real page check and the real handlers in the path, against a real
// PGlite store. The page grants are real rows: Delivery Monitor view for the
// viewer, edit for the editor, and edit on every Financials page for the
// accountant, who may read /api/state but not this.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Access } from '../../../server/auth/access.ts';
import type { AppUser } from '../../../db/roles.ts';
import { openMemoryDb, type PgDatabase } from '../../../db/pg.ts';
import { ensureAppUser } from '../../../db/roles.ts';
import { setPageLevel } from '../../../db/pageAccess.ts';
import { writeSnapshot } from '../../../db/snapshot.ts';
import { seedState } from '../../../src/state/seed';

const access = vi.fn<() => Promise<Access>>();
let db: PgDatabase;

vi.mock('../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => Promise.resolve({ db }),
  adminStore: () => Promise.resolve(db),
}));

const { GET, POST } = await import('./route.ts');

const EDITOR: AppUser = {
  sub: 'auth0|editor',
  email: 'editor@example.test',
  role: 'editor',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: null,
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  revokedAt: null,
};
const VIEWER: AppUser = { ...EDITOR, sub: 'auth0|viewer', role: 'viewer' };
const ACCOUNTANT: AppUser = { ...EDITOR, sub: 'auth0|accountant' };

const signedIn = (user: AppUser): Access => ({ status: 'signed-in', user });

const req = (method: string, body?: BodyInit, headers: Record<string, string> = {}) =>
  new NextRequest('https://cockpit.test/api/monitor', {
    method,
    ...(body === undefined ? {} : { body }),
    headers,
  });

const post = (body: unknown) => POST(req('POST', JSON.stringify(body)));

beforeAll(async () => {
  db = await openMemoryDb();
  for (const user of [EDITOR, VIEWER, ACCOUNTANT]) await ensureAppUser(db, user.sub, null);
  await setPageLevel(db, EDITOR.sub, 'delivery_monitor', 'edit', 'test');
  await setPageLevel(db, VIEWER.sub, 'delivery_monitor', 'view', 'test');
  for (const page of ['team', 'estimates', 'contracting', 'financials_settings'] as const) {
    await setPageLevel(db, ACCOUNTANT.sub, page, 'edit', 'test');
  }
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  access.mockReset();
  await db.transact((tx) => writeSnapshot(tx, seedState(), 1, { monitor: 'replace' }));
});

describe('who may read and write', () => {
  const REFUSED: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['an unreachable store', { status: 'unavailable' }, 503],
  ];
  for (const [who, decision, status] of REFUSED) {
    it(`GET and POST refuse ${who} with ${status}`, async () => {
      access.mockResolvedValue(decision);
      expect((await GET(req('GET'))).status).toBe(status);
      expect((await post({ op: 'config.set', mdPerSp: 2 })).status).toBe(status);
    });
  }

  it('refuses edit on every Financials page: the Monitor grant is its own', async () => {
    access.mockResolvedValue(signedIn(ACCOUNTANT));
    expect((await GET(req('GET'))).status).toBe(403);
    expect((await post({ op: 'config.set', mdPerSp: 2 })).status).toBe(403);
  });

  it('a Monitor viewer may GET and gets 403 on POST, with nothing written', async () => {
    access.mockResolvedValue(signedIn(VIEWER));
    const ok = await GET(req('GET'));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    const feed = await ok.json();
    expect(feed.deliveryConfig).toEqual({ mdPerSp: 1 });
    expect(feed.projects.length).toBeGreaterThan(0);

    expect((await post({ op: 'config.set', mdPerSp: 2 })).status).toBe(403);
    const rows = await db.query<{ md_per_sp: number | string }>(
      'SELECT md_per_sp FROM delivery_config',
    );
    expect(Number(rows[0]?.md_per_sp)).toBe(1);
  });
});

describe('POST as a Monitor editor', () => {
  beforeEach(() => access.mockResolvedValue(signedIn(EDITOR)));

  it('applies one op and answers the feed as stored', async () => {
    const res = await post({ op: 'tagRule.set', tag: 'PMO/SM', projectName: null });
    expect(res.status).toBe(200);
    expect((await res.json()).tagRules).toEqual([{ tag: 'PMO/SM', projectName: null }]);
    const again = await (await GET(req('GET'))).json();
    expect(again.tagRules).toEqual([{ tag: 'PMO/SM', projectName: null }]);
  });

  it('refuses a malformed op 400, naming the shapes and echoing nothing', async () => {
    const res = await post({ op: 'config.set', mdPerSp: 0, secret: 'SECRET-VALUE' });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain('config.set');
    expect(text).not.toContain('SECRET-VALUE');
  });

  it('refuses a body that is not JSON 400, without quoting it', async () => {
    const res = await POST(req('POST', '{"op": SECRET-FRAGMENT'));
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('SECRET-FRAGMENT');
  });

  it('refuses an oversize body 413, by its header and by its length', async () => {
    const big = JSON.stringify({ op: 'tagRule.remove', tag: 'x'.repeat(20_000) });
    expect((await POST(req('POST', big, { 'content-length': String(big.length) }))).status).toBe(
      413,
    );
    expect((await POST(req('POST', big))).status).toBe(413);
  });

  it('answers 503 and writes nothing on a store with no snapshot', async () => {
    const live = db;
    db = await openMemoryDb();
    try {
      for (const user of [EDITOR]) await ensureAppUser(db, user.sub, null);
      await setPageLevel(db, EDITOR.sub, 'delivery_monitor', 'edit', 'test');
      const res = await post({ op: 'archive.add', projectName: 'Lumen' });
      expect(res.status).toBe(503);
      expect(res.headers.get('Retry-After')).toBe('2');
      expect(await db.query('SELECT 1 FROM burn_archive')).toHaveLength(0);
      expect((await GET(req('GET'))).status).toBe(503);
    } finally {
      await db.close();
      db = live;
    }
  });
});
