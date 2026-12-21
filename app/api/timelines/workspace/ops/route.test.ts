// The workspace ops route's WIRING: the module gate before the body, the wire
// parser's 400, and the admin-only rule for settings decided from the session
// rather than the body.
//
// Same seam as app/api/plans/route.test.ts: server/auth/guard.ts is replaced,
// which leaves the real gate, parser and applier in the path, over a real
// PGlite database. Names are invented.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { backfillPageGrants, setPageLevel } from '../../../../../db/pageAccess.ts';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../../server/auth/access.ts';
import { UNAUTHENTICATED_ERROR } from '../../../../../server/auth/auth0.ts';
import type { AppUser } from '../../../../../db/roles.ts';
import { openMemoryDb, type PgDatabase } from '../../../../../db/pg.ts';
import { SAY } from '../../../../../db/timelinesOps.ts';
import { readWorkspace } from '../../../../../db/timelines.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
  adminStore: async () => (await store()).db,
}));

const { POST } = await import('./route.ts');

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
const WRITER = user('auth0|tl-writer', 'editor');
const READER = user('auth0|tl-reader', 'viewer');
const signedIn = (u: AppUser): Access => ({ status: 'signed-in', user: u });

let db: PgDatabase;
let seq = 0;
const opId = () => `op-wsops-${String(++seq).padStart(6, '0')}`;

beforeAll(async () => {
  db = await openMemoryDb();
  for (const u of [ADMIN, WRITER, READER]) {
    await db.query(
      'INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, NULL, $2, $3, $3)',
      [u.sub, u.role, NOW],
    );
  }
  await db.query(
    `INSERT INTO user_module_permission (sub, module, level, updated_at) VALUES
       ($1, 'timelines', 'write', $3), ($2, 'timelines', 'read', $3)`,
    [WRITER.sub, READER.sub, NOW],
  );
  // The old Timelines row, mirrored into page grants the way migration 0012 does.
  await backfillPageGrants(db);
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.script(`
    DELETE FROM tl_change; DELETE FROM tl_op; DELETE FROM tl_person;
    UPDATE tl_workspace SET rev = 0, timezone = 'Europe/Rome';
  `);
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
});

const post = (ops: unknown[], id = opId()) =>
  POST(
    new NextRequest('https://cockpit.test/api/timelines/workspace/ops', {
      method: 'POST',
      body: JSON.stringify({ opId: id, baseRev: 0, ops }),
    }),
  );

const PERSON = { kind: 'person.create', person: { id: 'person-0001', name: 'Person A' } };
const TZ = {
  kind: 'settings.update',
  fields: { timezone: { from: 'Europe/Rome', to: 'Europe/London' } },
};

describe('the module gate', () => {
  const NO_STORE: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['a session of the wrong method', { status: 'wrong-method' }, 403],
    ['a revoked person', { status: 'revoked', user: WRITER }, 403],
    ['an unreachable store', { status: 'unavailable' }, 503],
  ];
  for (const [who, decision, status] of NO_STORE) {
    it(`refuses ${who} with ${status} and never opens the store`, async () => {
      access.mockResolvedValue(decision);
      const res = await post([PERSON]);
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
      expect(store).not.toHaveBeenCalled();
    });
  }

  it('refuses a reader 403 and writes nothing', async () => {
    access.mockResolvedValue(signedIn(READER));
    expect((await post([PERSON])).status).toBe(403);
    expect((await readWorkspace(db)).people).toEqual([]);
  });

  it('refuses Project Planning edit without Planning settings edit, and writes nothing', async () => {
    // Boards and people are separate pages now: editing plans does not
    // include editing the team list every board draws from.
    const PLANNER = user('auth0|tl-planner', 'pending');
    await db.query(
      'INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, NULL, $2, $3, $3)',
      [PLANNER.sub, PLANNER.role, NOW],
    );
    await setPageLevel(db, PLANNER.sub, 'project_planning', 'edit', 'test');
    access.mockResolvedValue(signedIn(PLANNER));
    expect((await post([PERSON])).status).toBe(403);
    expect((await readWorkspace(db)).people).toEqual([]);
    await setPageLevel(db, PLANNER.sub, 'planning_settings', 'edit', 'test');
    expect((await post([PERSON])).status).toBe(200);
    await db.query('DELETE FROM app_user WHERE sub = $1', [PLANNER.sub]);
  });
});

describe('as a writer', () => {
  beforeEach(() => access.mockResolvedValue(signedIn(WRITER)));

  it('adds a person and bumps the workspace rev', async () => {
    const res = await post([PERSON]);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ rev: 1, applied: [0], rejected: [] });
    const ws = await readWorkspace(db);
    expect(ws.people.map((p) => p.name)).toEqual(['Person A']);
    expect(ws.wrev).toBe(1);
  });

  it('refuses settings to a non-admin with a sentence, and applies them for an admin', async () => {
    const refused = await (await post([TZ])).json();
    expect(refused.rejected).toEqual([{ opIndex: 0, reason: SAY.settingsAdminOnly }]);
    access.mockResolvedValue(signedIn(ADMIN));
    const done = await (await post([TZ])).json();
    expect(done.applied).toEqual([0]);
    expect((await readWorkspace(db)).settings.timezone).toBe('Europe/London');
  });

  it('refuses a malformed batch 400', async () => {
    const res = await post([
      { kind: 'settings.update', fields: { timezone: { from: 'x', to: 'Mars/Olympus' } } },
    ]);
    expect(res.status).toBe(400);
    expect((await res.json()).details).toEqual(
      expect.arrayContaining([expect.stringContaining('ops[0].fields.timezone')]),
    );
  });
});
