// The emails route's WIRING: who may read or write an address, the parser and
// the status codes. db/personEmail.test.ts pins the store; this pins the gate.
//
// Same seam as app/api/monitor/route.test.ts: server/auth/guard.ts is replaced,
// leaving the real page check and handlers in the path, against a real PGlite
// store with real grant rows. Planning settings edit may read and write; a
// Project Planning EDITOR without settings may do neither -- a board editor is
// still a viewer of the workspace feed, and that is the line this route draws.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../../server/auth/access.ts';
import type { AppUser } from '../../../../../db/roles.ts';
import { ensureAppUser } from '../../../../../db/roles.ts';
import { setPageLevel } from '../../../../../db/pageAccess.ts';
import { openMemoryDb, type PgDatabase } from '../../../../../db/pg.ts';
import { readPersonEmails } from '../../../../../db/personEmail.ts';

const access = vi.fn<() => Promise<Access>>();
let db: PgDatabase;

vi.mock('../../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () => Promise.resolve({ db }),
  adminStore: () => Promise.resolve(db),
}));

const { GET, PUT } = await import('./route.ts');

const NOW = '2026-12-21T10:00:00.000Z';
const A = 'person-aaaa';

const SETTINGS: AppUser = {
  sub: 'auth0|settings',
  email: 'settings@example.test',
  role: 'viewer',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: null,
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  revokedAt: null,
};
const BOARD_EDITOR: AppUser = { ...SETTINGS, sub: 'auth0|board-editor' };
const ADMIN: AppUser = { ...SETTINGS, sub: 'auth0|admin', role: 'admin' };

const signedIn = (user: AppUser): Access => ({ status: 'signed-in', user });

const ENDPOINT = 'https://cockpit.test/api/timelines/people/emails';
const get = () => GET(new NextRequest(ENDPOINT));
const put = (body: unknown) =>
  PUT(
    new NextRequest(ENDPOINT, {
      method: 'PUT',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

beforeAll(async () => {
  db = await openMemoryDb();
  for (const user of [SETTINGS, BOARD_EDITOR]) await ensureAppUser(db, user.sub, null);
  await setPageLevel(db, SETTINGS.sub, 'planning_settings', 'edit', 'test');
  await setPageLevel(db, BOARD_EDITOR.sub, 'project_planning', 'edit', 'test');
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  access.mockReset();
  await db.script('DELETE FROM tl_person_email; DELETE FROM tl_person;');
  await db.query(
    `INSERT INTO tl_person (id, name, created_at, updated_at) VALUES ($1, 'Person A', $2, $2)`,
    [A, NOW],
  );
});

describe('who may read and write', () => {
  const REFUSED: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['a revoked user', { status: 'revoked', user: SETTINGS }, 403],
    ['an unreachable store', { status: 'unavailable' }, 503],
    ['a Project Planning editor without Planning settings', signedIn(BOARD_EDITOR), 403],
  ];
  for (const [who, decision, status] of REFUSED) {
    it(`GET and PUT refuse ${who} with ${status}, writing nothing`, async () => {
      access.mockResolvedValue(decision);
      const read = await get();
      expect(read.status).toBe(status);
      expect(read.headers.get('Cache-Control')).toBe('no-store');
      expect((await put({ personId: A, email: 'a@example.test' })).status).toBe(status);
      expect(await readPersonEmails(db)).toEqual({});
    });
  }

  it('lets a Planning settings editor read and write', async () => {
    access.mockResolvedValue(signedIn(SETTINGS));
    const res = await put({ personId: A, email: ' A@Example.Test ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ personId: A, email: 'a@example.test' });
    const read = await get();
    expect(read.status).toBe(200);
    expect(read.headers.get('Cache-Control')).toBe('no-store');
    expect(await read.json()).toEqual({ emails: { [A]: 'a@example.test' } });
    const [row] = await db.query<{ updated_by: string }>(
      'SELECT updated_by FROM tl_person_email WHERE person_id = $1',
      [A],
    );
    expect(row.updated_by).toBe(SETTINGS.sub);
  });

  it('lets an admin in without a stored grant', async () => {
    access.mockResolvedValue(signedIn(ADMIN));
    expect((await get()).status).toBe(200);
  });
});

describe('PUT', () => {
  beforeEach(() => {
    access.mockResolvedValue(signedIn(SETTINGS));
  });

  it('clears with null and with a blank string', async () => {
    await put({ personId: A, email: 'a@example.test' });
    expect((await put({ personId: A, email: '' })).status).toBe(200);
    expect(await readPersonEmails(db)).toEqual({});
    await put({ personId: A, email: 'a@example.test' });
    expect(await (await put({ personId: A, email: null })).json()).toEqual({
      personId: A,
      email: null,
    });
    expect(await readPersonEmails(db)).toEqual({});
  });

  it('refuses something that is not one address, without echoing it', async () => {
    const res = await put({ personId: A, email: 'Person A <secret@example.test>' });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).not.toContain('secret');
    expect(JSON.parse(text).details).toEqual(['email: expected one work email address']);
    expect(await readPersonEmails(db)).toEqual({});
  });

  it('refuses a body that is not JSON', async () => {
    expect((await put('{not json')).status).toBe(400);
  });

  it('is 404 for a person who does not exist', async () => {
    const res = await put({ personId: 'person-gone', email: 'x@example.test' });
    expect(res.status).toBe(404);
    expect(await readPersonEmails(db)).toEqual({});
  });
});
