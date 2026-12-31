// The page-grant decisions: who holds what, and what each surface answers.
//
// THE PROPERTIES, in the order they would hurt:
//   1. A STRANGER OPENS NO STORE. Anonymous, wrong-method, revoked and
//      unavailable requests are decided without reading a grant.
//   2. THE ROLE NO LONGER MEANS ANYTHING BUT ADMIN. A `viewer` with no rows holds
//      nothing; a `pending` account with rows uses them; an admin holds edit
//      everywhere whatever the table says.
//   3. NOTHING OPENABLE IS "WAITING FOR ACCESS", something openable is a refusal
//      in place -- including the Planning settings `view` that opens nothing.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from '../../db/pg.ts';
import { ALL_EDIT, NO_GRANTS, setPageLevel, type PageGrants } from '../../db/pageAccess.ts';
import { ensureAppUser, type AppUser } from '../../db/roles.ts';
import type { Access } from './access.ts';
import { NO_ACCESS_PATH, UNAUTHENTICATED_ERROR } from './auth0.ts';
import {
  adminAccessOutcome,
  grantsOf,
  isAdmin,
  mayOpen,
  pageAccessOutcome,
  readsSnapshot,
  refusal,
  requirePage,
} from './page-access.ts';

const user = (sub: string, role: AppUser['role']): AppUser => ({
  sub,
  email: null,
  role,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
  updatedBy: null,
  lastSeenAt: null,
  revokedAt: null,
  emailVerified: false,
});
const signedIn = (u: AppUser): Access => ({ status: 'signed-in', user: u });
const grants = (levels: Partial<PageGrants>): PageGrants => ({ ...NO_GRANTS, ...levels });

let db: PgDatabase;
let opened = 0;
const store = () => {
  opened += 1;
  return Promise.resolve({ db });
};

beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  opened = 0;
  await db.query('DELETE FROM app_user');
});

describe('grantsOf', () => {
  const STRANGERS: Array<[string, Access]> = [
    ['anonymous', { status: 'anonymous' }],
    ['wrong method', { status: 'wrong-method' }],
    ['revoked', { status: 'revoked', user: user('auth0|r', 'admin') }],
    ['unavailable', { status: 'unavailable' }],
  ];
  for (const [who, access] of STRANGERS) {
    it(`gives ${who} nothing without opening the store`, async () => {
      expect(await grantsOf(access, store)).toEqual(NO_GRANTS);
      expect(opened).toBe(0);
    });
  }

  it('gives an admin edit everywhere without reading the table', async () => {
    expect(await grantsOf(signedIn(user('auth0|a', 'admin')), store)).toEqual(ALL_EDIT);
    expect(opened).toBe(0);
  });

  it('reads the rows for everyone else, whatever the role says', async () => {
    await ensureAppUser(db, 'auth0|v', null);
    await ensureAppUser(db, 'auth0|p', null);
    await setPageLevel(db, 'auth0|p', 'roadmap', 'view', 'test');
    // An old `viewer` value with no rows holds nothing.
    expect(await grantsOf(signedIn(user('auth0|v', 'viewer')), store)).toEqual(NO_GRANTS);
    // A `pending` account with a row uses it.
    expect(await grantsOf(signedIn(user('auth0|p', 'pending')), store)).toEqual(
      grants({ roadmap: 'view' }),
    );
  });
});

describe('pageAccessOutcome', () => {
  const editor = signedIn(user('auth0|e', 'pending'));

  it('sends the strangers where ./access.ts sends them', () => {
    expect(pageAccessOutcome({ status: 'anonymous' }, NO_GRANTS, 'team', 'view').kind).toBe(
      'redirect',
    );
    expect(pageAccessOutcome({ status: 'unavailable' }, NO_GRANTS, 'team', 'view')).toEqual({
      kind: 'unavailable',
    });
    expect(
      pageAccessOutcome(
        { status: 'revoked', user: user('auth0|x', 'admin') },
        ALL_EDIT,
        'team',
        'view',
      ),
    ).toEqual({ kind: 'redirect', to: NO_ACCESS_PATH });
  });

  it('allows the grant, and edit implies view', () => {
    expect(pageAccessOutcome(editor, grants({ team: 'view' }), 'team', 'view').kind).toBe('allow');
    expect(pageAccessOutcome(editor, grants({ team: 'edit' }), 'team', 'view').kind).toBe('allow');
  });

  it('refuses in place a person who can open something else', () => {
    expect(pageAccessOutcome(editor, grants({ team: 'view' }), 'team', 'edit')).toEqual({
      kind: 'forbidden',
    });
    expect(pageAccessOutcome(editor, grants({ roadmap: 'view' }), 'team', 'view')).toEqual({
      kind: 'forbidden',
    });
  });

  it('sends a person who can open nothing to /no-access, even with a Planning settings view', () => {
    expect(pageAccessOutcome(editor, NO_GRANTS, 'team', 'view')).toEqual({
      kind: 'redirect',
      to: NO_ACCESS_PATH,
    });
    // View on Planning settings opens nothing: the page has no read-only view.
    expect(
      pageAccessOutcome(editor, grants({ planning_settings: 'view' }), 'team', 'view'),
    ).toEqual({ kind: 'redirect', to: NO_ACCESS_PATH });
  });
});

describe('adminAccessOutcome', () => {
  it('allows an admin, and only on the role, whatever the grants say', () => {
    const admin = signedIn(user('auth0|a', 'admin'));
    expect(adminAccessOutcome(admin, ALL_EDIT).kind).toBe('allow');
    // Edit on every page is not admin: the panel needs the role.
    const granted = signedIn(user('auth0|g', 'pending'));
    expect(adminAccessOutcome(granted, ALL_EDIT)).toEqual({ kind: 'forbidden' });
  });

  it('refuses in place a person with a page, even though their role still reads pending', () => {
    // THE BUG THIS EXISTS FOR: `pageOutcome(access, 'admin')` sends a `pending`
    // role to /no-access, and every person granted pages one by one is `pending`.
    const p = signedIn(user('auth0|p', 'pending'));
    expect(adminAccessOutcome(p, grants({ project_planning: 'view' }))).toEqual({
      kind: 'forbidden',
    });
  });

  it('sends a person who can open nothing to /no-access, and strangers where ./access.ts does', () => {
    expect(adminAccessOutcome(signedIn(user('auth0|n', 'viewer')), NO_GRANTS)).toEqual({
      kind: 'redirect',
      to: NO_ACCESS_PATH,
    });
    expect(adminAccessOutcome({ status: 'anonymous' }, NO_GRANTS).kind).toBe('redirect');
    expect(adminAccessOutcome({ status: 'unavailable' }, NO_GRANTS)).toEqual({
      kind: 'unavailable',
    });
  });
});

describe('the API helpers', () => {
  const someone = signedIn(user('auth0|s', 'viewer'));

  it('lets any Financials view read the snapshot, and nothing else: not Delivery Monitor (A3)', () => {
    expect(readsSnapshot(someone, grants({ contracting: 'view' }))).toBe(true);
    expect(readsSnapshot(someone, grants({ delivery_monitor: 'edit' }))).toBe(false);
    expect(
      readsSnapshot(someone, grants({ project_planning: 'edit', planning_settings: 'edit' })),
    ).toBe(false);
    expect(readsSnapshot({ status: 'anonymous' }, ALL_EDIT)).toBe(false);
  });

  it('refuses with requireAccess s statuses and its one sentence', async () => {
    expect(requirePage(someone, grants({ team: 'edit' }), 'team', 'edit')).toBeNull();
    const refused = requirePage(someone, grants({ team: 'view' }), 'team', 'edit');
    expect(refused?.status).toBe(403);
    expect(await refused?.json()).toEqual({ error: UNAUTHENTICATED_ERROR });
    expect(refusal({ status: 'anonymous' }).status).toBe(401);
    const unavailable = refusal({ status: 'unavailable' });
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get('Retry-After')).toBe('2');
  });

  it('treats a revoked admin as no admin', () => {
    expect(isAdmin(signedIn(user('auth0|a', 'admin')))).toBe(true);
    expect(isAdmin({ status: 'revoked', user: user('auth0|a', 'admin') })).toBe(false);
    expect(
      mayOpen({ status: 'revoked', user: user('auth0|a', 'admin') }, ALL_EDIT, 'team', 'view'),
    ).toBe(false);
  });
});
