// The plans route's WIRING: the guard, the body cap and the status codes -- the
// part db/sources.test.ts cannot see. The database behind it is a real PGlite
// one (db/pg.ts openMemoryDb), so "duplicate" is the UNIQUE index's answer and
// not a mock's.
//
// Same seam as app/api/admin/users/route.test.ts: server/auth/guard.ts is
// replaced, which leaves the real page check and the real handlers in the
// path. What is faked is the cookie and the connection pool. The page grants
// are real rows: Delivery Monitor view for the viewer, edit for the editor.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Access } from '../../../server/auth/access.ts';
import type { AppUser } from '../../../db/roles.ts';
import { openMemoryDb, type PgDatabase } from '../../../db/pg.ts';
import { ensureAppUser } from '../../../db/roles.ts';
import { setPageLevel } from '../../../db/pageAccess.ts';

const access = vi.fn<() => Promise<Access>>();
const store = vi.fn();

vi.mock('../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => store(),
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

const CAP = 2 * 1024 * 1024;

const plan = (id = 'p1') => ({
  kind: 'plan',
  sourceLabel: 'plans.html',
  payload: {
    kind: 'plan',
    savedAt: null,
    rev: 3,
    projects: [
      {
        id,
        name: 'Harbour Intake',
        lead: 'AB',
        closed: false,
        tasks: [
          {
            id: 't1',
            level: 1,
            name: 'Build',
            owner: 'AB',
            start: '2026-07-01',
            end: '2026-09-30',
            status: 'in-progress',
            pct: 40,
            leaf: true,
            deps: [],
          },
        ],
      },
    ],
  },
});

const req = (method: string, body?: BodyInit, headers: Record<string, string> = {}) =>
  new NextRequest('https://cockpit.test/api/plans', {
    method,
    ...(body === undefined ? {} : { body }),
    headers,
  });

let db: PgDatabase;
beforeAll(async () => {
  db = await openMemoryDb();
  await ensureAppUser(db, EDITOR.sub, null);
  await ensureAppUser(db, VIEWER.sub, null);
  await setPageLevel(db, EDITOR.sub, 'delivery_monitor', 'edit', 'test');
  await setPageLevel(db, VIEWER.sub, 'delivery_monitor', 'view', 'test');
  // Edit everywhere else is not Delivery Monitor.
  for (const page of ['team', 'estimates', 'project_planning'] as const) {
    await setPageLevel(db, VIEWER.sub, page, 'edit', 'test');
  }
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.query('DELETE FROM source_import');
  access.mockReset();
  store.mockReset();
  store.mockResolvedValue({ db });
});

describe('the Delivery Monitor grant is required before anything is read', () => {
  const REFUSED: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['an unreachable store', { status: 'unavailable' }, 503],
  ];
  for (const [who, decision, status] of REFUSED) {
    it(`GET and POST refuse ${who} with ${status}, opening no store`, async () => {
      access.mockResolvedValue(decision);
      expect((await GET(req('GET'))).status).toBe(status);
      expect((await POST(req('POST', JSON.stringify(plan())))).status).toBe(status);
      expect(store).not.toHaveBeenCalled();
    });
  }

  it('refuses a signed-in account with no Delivery Monitor grant, whatever its role', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: { ...EDITOR, sub: 'auth0|nobody' } });
    expect((await GET(req('GET'))).status).toBe(403);
    expect((await POST(req('POST', JSON.stringify(plan())))).status).toBe(403);
  });

  it('a Monitor viewer may GET and gets 403 on POST, with nothing written', async () => {
    access.mockResolvedValue({ status: 'signed-in', user: VIEWER });
    const ok = await GET(req('GET'));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      plan: null,
      devops: null,
      history: { plan: [], devops: [] },
    });

    const refused = await POST(req('POST', JSON.stringify(plan())));
    expect(refused.status).toBe(403);
    expect(await db.query('SELECT 1 FROM source_import')).toHaveLength(0);
  });
});

describe('POST as an editor', () => {
  beforeEach(() => access.mockResolvedValue({ status: 'signed-in', user: EDITOR }));

  it('answers 201 with the import, records the uploader, and GET then serves it', async () => {
    const res = await POST(req('POST', JSON.stringify(plan())));
    expect(res.status).toBe(201);
    const { import: created } = await res.json();
    expect(created).toMatchObject({
      kind: 'plan',
      sourceLabel: 'plans.html',
      importedBy: 'auth0|editor',
    });

    const got = await (await GET(req('GET'))).json();
    expect(got.plan.id).toBe(created.id);
    expect(got.history.plan).toHaveLength(1);
  });

  it('answers the same payload a second time 200 { duplicate: true }, and stores one row', async () => {
    await POST(req('POST', JSON.stringify(plan())));
    const again = await POST(
      req('POST', JSON.stringify({ ...plan(), sourceLabel: 'renamed.html' })),
    );
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ duplicate: true });
    expect(await db.query('SELECT id FROM source_import')).toHaveLength(1);
  });

  it('answers a different payload 201 again', async () => {
    await POST(req('POST', JSON.stringify(plan('p1'))));
    expect((await POST(req('POST', JSON.stringify(plan('p2'))))).status).toBe(201);
  });

  it('refuses a bad shape 400 with paths and never the value', async () => {
    const bad = plan();
    (bad.payload.projects[0]!.tasks[0] as { pct: unknown }).pct = 'SECRET-VALUE';
    const res = await POST(req('POST', JSON.stringify(bad)));
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).toContain('payload.projects[0].tasks[0].pct');
    expect(text).not.toContain('SECRET-VALUE');
  });

  it('refuses a body that is not JSON 400, without quoting it', async () => {
    const res = await POST(req('POST', '{"kind": SECRET-FRAGMENT'));
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('SECRET-FRAGMENT');
  });

  it('refuses a kind that disagrees with its payload', async () => {
    expect((await POST(req('POST', JSON.stringify({ ...plan(), kind: 'devops' })))).status).toBe(
      400,
    );
  });

  it('refuses an oversize body 413 by its ACTUAL length when Content-Length is absent', async () => {
    const big = JSON.stringify({ ...plan(), sourceLabel: 'x'.repeat(CAP + 10) });
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(big));
        controller.close();
      },
    });
    const res = await POST(
      new NextRequest('https://cockpit.test/api/plans', {
        method: 'POST',
        body: stream,
        // @ts-expect-error -- Node's fetch requires `duplex` for a stream body.
        duplex: 'half',
      }),
    );
    expect(res.status).toBe(413);
  });

  it('refuses an oversize body 413 when Content-Length says so, before reading it', async () => {
    const res = await POST(req('POST', '{}', { 'content-length': String(CAP + 1) }));
    expect(res.status).toBe(413);
  });
});
