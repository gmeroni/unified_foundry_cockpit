// /api/timelines/quotations: the refusal matrix (plan D12) and the happy path.
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced, so
// the real `moduleLevelOf`, `requireModuleAndCockpit` and handler stay in the
// path. The database is a real PGlite one; the module grants are real rows.
// Timelines write AND cockpit viewer are both required.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillPageGrants } from '../../../../db/pageAccess.ts';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../server/auth/access.ts';
import type { AppUser } from '../../../../db/roles.ts';
import { setModuleLevel, type ModuleLevel } from '../../../../db/modules.ts';
import { openMemoryDb, type PgDatabase } from '../../../../db/pg.ts';
import { writeSnapshot } from '../../../../db/snapshot.ts';
import { seedState } from '../../../../src/state/seed.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
}));

const { GET } = await import('./route.ts');

const user = (sub: string, role: AppUser['role']): AppUser => ({
  sub,
  email: `${sub.split('|')[1]}@example.test`,
  role,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: null,
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  revokedAt: null,
});
const PENDING = user('auth0|pending', 'pending');
const VIEWER = user('auth0|viewer', 'viewer');
const ADMIN = user('auth0|admin', 'admin');

const req = (q = '') =>
  new NextRequest(`https://cockpit.test/api/timelines/quotations${q}`, { method: 'GET' });

let db: PgDatabase;
const grant = async (u: AppUser, level: ModuleLevel) => {
  await setModuleLevel(db, u.sub, 'timelines', level, 'test');
  // Mirrored into page grants the way migration 0012 does.
  await backfillPageGrants(db);
};

beforeAll(async () => {
  db = await openMemoryDb();
  await db.transact((tx) => writeSnapshot(tx, seedState(), 1));
  for (const u of [PENDING, VIEWER, ADMIN]) {
    await db.query(
      `INSERT INTO app_user (sub, email, role, created_at, updated_at, last_seen_at)
       VALUES ($1, $2, $3, $4, $4, $4)`,
      [u.sub, u.email, u.role, u.createdAt],
    );
  }
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.query('DELETE FROM user_module_permission');
  await db.query('DELETE FROM user_page_access');
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
});

describe('GET /api/timelines/quotations: who may', () => {
  it('refuses no session (401) and an unreachable store (503)', async () => {
    access.mockResolvedValue({ status: 'anonymous' });
    expect((await GET(req())).status).toBe(401);
    access.mockResolvedValue({ status: 'unavailable' });
    expect((await GET(req())).status).toBe(503);
  });

  it('refuses a Timelines-only person (pending + write) with 403', async () => {
    await grant(PENDING, 'write');
    access.mockResolvedValue({ status: 'signed-in', user: PENDING });
    const res = await GET(req());
    expect(res.status).toBe(403);
    expect(JSON.stringify(await res.json())).not.toMatch(/Atlas|Beacon/);
  });

  it('refuses a viewer with no Timelines grant, and one with a stored none', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
    expect((await GET(req())).status).toBe(403);
    await grant(VIEWER, 'none');
    expect((await GET(req())).status).toBe(403);
  });

  it('refuses a viewer with only read on Timelines (picking is a write act)', async () => {
    await grant(VIEWER, 'read');
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
    expect((await GET(req())).status).toBe(403);
  });

  it('answers a viewer with write, no-store, and honours ?q=', async () => {
    await grant(VIEWER, 'write');
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
    const all = await GET(req());
    expect(all.status).toBe(200);
    expect(all.headers.get('Cache-Control')).toBe('no-store');
    const list = (await all.json()) as { id: string; name: string }[];
    expect(list.length).toBeGreaterThan(1);

    const some = await GET(req('?q=atlas'));
    expect(((await some.json()) as { id: string }[]).map((x) => x.id)).toEqual(['prj-01']);
  });

  it('answers an admin without any stored grant', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    expect((await GET(req())).status).toBe(200);
  });

  it('is a redacted 500 with a reference when the database fails', async () => {
    await grant(VIEWER, 'write');
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.mockResolvedValueOnce({ db }); // the grant read
    store.mockRejectedValueOnce(new Error('connection string postgres://secret'));
    const res = await GET(req());
    spy.mockRestore();
    expect(res.status).toBe(500);
    const body = await res.text();
    expect(body).toContain('reference');
    expect(body).not.toContain('secret');
  });
});
