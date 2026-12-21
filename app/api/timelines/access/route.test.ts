// The access route: what the client is told it may do, for each kind of person
// the permissions matrix names (plan section 6.5), and the refusal for anyone
// without Timelines.
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced,
// leaving the real module gate in the path over a real PGlite database.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillPageGrants } from '../../../../db/pageAccess.ts';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../server/auth/auth0.ts';
import type { AppUser } from '../../../../db/roles.ts';
import { openMemoryDb, type PgDatabase } from '../../../../db/pg.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
  adminStore: async () => (await store()).db,
}));

const { GET } = await import('./route.ts');

const NOW = '2026-12-18T10:00:00.000Z';
const user = (sub: string, role: AppUser['role']): AppUser => ({
  sub,
  email: null,
  role,
  createdAt: NOW,
  updatedAt: NOW,
  updatedBy: null,
  lastSeenAt: NOW,
  revokedAt: null,
});
const ADMIN = user('auth0|tl-admin', 'admin');
const VIEWER_WRITE = user('auth0|tl-viewer-write', 'viewer');
const PENDING_READ = user('auth0|tl-pending-read', 'pending');
const EDITOR_NONE = user('auth0|tl-editor-none', 'editor');
const signedIn = (u: AppUser): Access => ({ status: 'signed-in', user: u });

let db: PgDatabase;
beforeAll(async () => {
  db = await openMemoryDb();
  for (const u of [ADMIN, VIEWER_WRITE, PENDING_READ, EDITOR_NONE]) {
    await db.query(
      'INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, NULL, $2, $3, $3)',
      [u.sub, u.role, NOW],
    );
  }
  await db.query(
    `INSERT INTO user_module_permission (sub, module, level, updated_at) VALUES
       ($1, 'timelines', 'write', $3), ($2, 'timelines', 'read', $3), ($4, 'timelines', 'none', $3)`,
    [VIEWER_WRITE.sub, PENDING_READ.sub, NOW, EDITOR_NONE.sub],
  );
  // The old Timelines row, mirrored into page grants the way migration 0012 does.
  await backfillPageGrants(db);
});
afterAll(async () => {
  await db.close();
});
beforeEach(() => {
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
});

const get = () => GET(new NextRequest('https://cockpit.test/api/timelines/access'));

describe('GET /api/timelines/access', () => {
  const MATRIX: Array<[string, AppUser, object]> = [
    [
      'an admin',
      ADMIN,
      { level: 'write', cockpit: true, admin: true, settings: true, sub: ADMIN.sub },
    ],
    [
      'a cockpit viewer with write',
      VIEWER_WRITE,
      { level: 'write', cockpit: true, admin: false, settings: true, sub: VIEWER_WRITE.sub },
    ],
    [
      'a pending person with read',
      PENDING_READ,
      { level: 'read', cockpit: false, admin: false, settings: false, sub: PENDING_READ.sub },
    ],
  ];
  for (const [who, u, expected] of MATRIX) {
    it(`tells ${who} what they may do`, async () => {
      access.mockResolvedValue(signedIn(u));
      const res = await get();
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual(expected);
    });
  }

  it('refuses a cockpit editor whose grant is none with 403', async () => {
    access.mockResolvedValue(signedIn(EDITOR_NONE));
    const res = await get();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
  });

  const NO_STORE: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['a session of the wrong method', { status: 'wrong-method' }, 403],
    ['a revoked person', { status: 'revoked', user: VIEWER_WRITE }, 403],
    ['an unreachable store', { status: 'unavailable' }, 503],
  ];
  for (const [who, decision, status] of NO_STORE) {
    it(`refuses ${who} with ${status} and never opens the store`, async () => {
      access.mockResolvedValue(decision);
      expect((await get()).status).toBe(status);
      expect(store).not.toHaveBeenCalled();
    });
  }

  it('answers 503 when the grant cannot be read, never a 500', async () => {
    access.mockResolvedValue(signedIn(VIEWER_WRITE));
    store.mockRejectedValue(new Error('connection refused to SECRET-HOST'));
    const res = await get();
    expect(res.status).toBe(503);
    expect(res.headers.get('Retry-After')).toBe('2');
    expect(await res.text()).not.toContain('SECRET-HOST');
  });
});
