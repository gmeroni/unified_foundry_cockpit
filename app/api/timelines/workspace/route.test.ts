// The workspace route's WIRING: the module gate and the shared directory every
// board uses -- people as names only (no address, no sub), areas, budget groups,
// settings and the `wrev` the poll starts from.
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced,
// which leaves the real `timelinesGate`, `moduleLevelOf` and handler in the
// path. The database behind it is a real PGlite one; names are invented.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillPageGrants } from '../../../../db/pageAccess.ts';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../server/auth/auth0.ts';
import type { AppUser } from '../../../../db/roles.ts';
import { openMemoryDb, type PgDatabase } from '../../../../db/pg.ts';

import { applyWorkspaceOps } from '../../../../db/timelinesOps.ts';
import type { TlWorkspaceOp } from '../../../../src/domain/timelines.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
  adminStore: async () => (await store()).db,
}));

const { GET } = await import('./route.ts');

const NOW = '2026-12-18T10:00:00.000Z';
const ACTOR = 'auth0|reader';
let opSeq = 0;
const nextOpId = () => `op-route-${String(++opSeq).padStart(6, '0')}`;

async function applyWs(ops: TlWorkspaceOp[]): Promise<void> {
  const out = await applyWorkspaceOps(db, {
    batch: { opId: nextOpId(), baseRev: 0, ops },
    actor: ACTOR,
    isAdmin: true,
    now: NOW,
  });
  if (out.status !== 'ok' || out.result.rejected.length > 0) {
    throw new Error(`ws ops not applied: ${JSON.stringify(out)}`);
  }
}

const call = () => GET(new NextRequest('https://cockpit.test/api/timelines/workspace'));

async function okCall(): Promise<Response> {
  return call();
}

const ADMIN: AppUser = {
  sub: 'auth0|admin',
  email: 'admin@example.test',
  role: 'admin',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: null,
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  revokedAt: null,
};
const person = (sub: string, role: AppUser['role']): AppUser => ({
  ...ADMIN,
  sub,
  email: `${sub.split('|')[1]}@example.test`,
  role,
});
const READER = person('auth0|reader', 'viewer');
const PENDING_READER = person('auth0|pending-reader', 'pending');
const VIEWER_NONE = person('auth0|viewer-none', 'viewer');
const PENDING_NONE = person('auth0|pending-none', 'pending');

let db: PgDatabase;
beforeAll(async () => {
  db = await openMemoryDb();
  for (const [u, grant] of [
    [READER, true],
    [PENDING_READER, true],
    [VIEWER_NONE, false],
    [PENDING_NONE, false],
  ] as const) {
    await db.query(
      'INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)',
      [u.sub, u.email, u.role, '2026-01-01T00:00:00.000Z'],
    );
    if (grant) {
      await db.query(
        `INSERT INTO user_module_permission (sub, module, level, updated_at, updated_by)
         VALUES ($1, 'timelines', 'read', $2, NULL)`,
        [u.sub, '2026-01-01T00:00:00.000Z'],
      );
      // The old Timelines row, mirrored into page grants the way migration 0012 does.
      await backfillPageGrants(db);
    }
  }
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.script(`
    DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_board;
    DELETE FROM tl_person; DELETE FROM tl_area; DELETE FROM tl_budget_group;
    UPDATE tl_workspace SET rev = 0, timezone = 'Europe/Rome', ado_base_url = NULL, ado_iteration_pattern = NULL;
  `);
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
});

describe('the module gate refuses before anything is read', () => {
  const REFUSED: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['a wrong-method sign-in', { status: 'wrong-method' }, 403],
    ['a revoked user', { status: 'revoked', user: READER }, 403],
    ['an unreachable store', { status: 'unavailable' }, 503],
  ];
  for (const [who, decision, status] of REFUSED) {
    it(`refuses ${who} with ${status}, store untouched`, async () => {
      access.mockResolvedValue(decision);
      const res = await call();
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      if (status === 503) expect(res.headers.get('Retry-After')).not.toBeNull();
      expect(store).not.toHaveBeenCalled();
    });
  }

  for (const [who, user] of [
    ['a pending user without a grant', PENDING_NONE],
    ['a viewer without a grant', VIEWER_NONE],
  ] as const) {
    it(`refuses ${who} with 403`, async () => {
      access.mockResolvedValue({ status: 'signed-in', user });
      const res = await call();
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    });
  }

  it('lets a pending user with a read grant in: module access needs no cockpit role', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: PENDING_READER });
    const res = await okCall();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('GET workspace', () => {
  beforeEach(() => {
    access.mockResolvedValue({ status: 'signed-in', user: READER });
  });

  it('is the empty directory with its settings and wrev 0 on a fresh workspace', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual([
      'areas',
      'budgetGroups',
      'people',
      'settings',
      'wrev',
    ]);
    expect(body).toMatchObject({ people: [], areas: [], budgetGroups: [], wrev: 0 });
    expect(body.settings).toMatchObject({ timezone: 'Europe/Rome' });
  });

  it('lists people by name with their area, and no address or account id', async () => {
    await applyWs([
      { kind: 'area.create', area: { id: 'area-0001', name: 'Quay', position: 1 } },
      { kind: 'person.create', person: { id: 'person-bb', name: 'Person B' } },
      { kind: 'person.create', person: { id: 'person-aa', name: 'Person A', areaId: 'area-0001' } },
    ]);
    const body = await (await call()).json();
    expect(body.people.map((p: { name: string }) => p.name)).toEqual(['Person A', 'Person B']);
    expect(body.people[0]).toMatchObject({ id: 'person-aa', areaId: 'area-0001' });
    expect(body.areas).toEqual([expect.objectContaining({ id: 'area-0001', name: 'Quay' })]);
    for (const p of body.people) {
      expect(p).not.toHaveProperty('email');
      expect(p).not.toHaveProperty('sub');
    }
    expect(JSON.stringify(body)).not.toContain('@');
  });

  it('carries the wrev the poll starts from', async () => {
    const before = (await (await call()).json()).wrev;
    await applyWs([{ kind: 'person.create', person: { id: 'person-aa', name: 'Person A' } }]);
    expect((await (await call()).json()).wrev).toBe(before + 1);
  });

  it('answers an admin without a stored grant', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: ADMIN });
    expect((await call()).status).toBe(200);
  });
});
