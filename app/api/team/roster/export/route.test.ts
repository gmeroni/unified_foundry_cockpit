// The roster export route's WIRING (RQ-0012): who may download, who gets the
// Email column filled, the 400s, and what the file never carries.
// db/teamRoster.test.ts pins the reads and server/team/rosterCsv.test.ts the
// format; this pins the gate.
//
// Same seam as app/api/timelines/people/emails/route.test.ts:
// server/auth/guard.ts is replaced, leaving the real page check and handler in
// the path, against a real PGlite store holding the committed seed and real
// grant rows. Every statement the route runs is recorded, so "never reads
// rate_config" and "no address query without the grant" are checked, not
// assumed.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Access } from '../../../../../server/auth/access.ts';
import type { AppUser } from '../../../../../db/roles.ts';
import { ensureAppUser } from '../../../../../db/roles.ts';
import { setPageLevel } from '../../../../../db/pageAccess.ts';
import { openMemoryDb, type PgDatabase } from '../../../../../db/pg.ts';
import { writeSnapshot } from '../../../../../db/snapshot.ts';
import { seedState } from '../../../../../src/state/seed';

const access = vi.fn<() => Promise<Access>>();
let db: PgDatabase;
const statements: string[] = [];

vi.mock('../../../../../server/auth/guard.ts', () => ({
  apiAccess: () => access(),
  openStore: () =>
    Promise.resolve({
      db: {
        query: (sql: string, params?: unknown[]) => {
          statements.push(sql);
          return db.query(sql, params);
        },
      },
    }),
}));

const { GET } = await import('./route.ts');

const NOW = '2026-12-22T10:00:00.000Z';
const SEED = seedState();
const QUARTER = SEED.resourceQuarters[0].quarterKey;
const BOM = '\uFEFF';

const BASE: AppUser = {
  sub: 'auth0|nobody',
  email: 'nobody@example.test',
  role: 'viewer',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: null,
  lastSeenAt: '2026-01-01T00:00:00.000Z',
  revokedAt: null,
};
const NO_TEAM: AppUser = { ...BASE, sub: 'auth0|quotations-only' };
const TEAM_VIEW: AppUser = { ...BASE, sub: 'auth0|team-view' };
const TEAM_AND_SETTINGS: AppUser = { ...BASE, sub: 'auth0|team-settings' };
const SETTINGS_ONLY: AppUser = { ...BASE, sub: 'auth0|settings-only' };
const ADMIN: AppUser = { ...BASE, sub: 'auth0|admin', role: 'admin' };

const signedIn = (user: AppUser): Access => ({ status: 'signed-in', user });

const ENDPOINT = 'https://cockpit.test/api/team/roster/export';
const get = (quarter: string | null = QUARTER) =>
  GET(
    new NextRequest(
      quarter === null ? ENDPOINT : `${ENDPOINT}?quarter=${encodeURIComponent(quarter)}`,
    ),
  );

/** The seed's first person on the quarter, matched to a planning person with an address. */
const MATCHED = SEED.resources.find((r) =>
  SEED.resourceQuarters.some((m) => m.resourceId === r.id && m.quarterKey === QUARTER),
)!;
const MATCHED_EMAIL = 'matched@example.test';

beforeAll(async () => {
  db = await openMemoryDb();
  await db.transact((tx) => writeSnapshot(tx, SEED, 1, { monitor: 'replace' }));
  for (const u of [NO_TEAM, TEAM_VIEW, TEAM_AND_SETTINGS, SETTINGS_ONLY]) {
    await ensureAppUser(db, u.sub, null);
  }
  await setPageLevel(db, NO_TEAM.sub, 'estimates', 'edit', 'test');
  await setPageLevel(db, TEAM_VIEW.sub, 'team', 'view', 'test');
  await setPageLevel(db, TEAM_AND_SETTINGS.sub, 'team', 'view', 'test');
  await setPageLevel(db, TEAM_AND_SETTINGS.sub, 'planning_settings', 'edit', 'test');
  await setPageLevel(db, SETTINGS_ONLY.sub, 'planning_settings', 'edit', 'test');
  await db.query(
    `INSERT INTO tl_person (id, name, full_name, created_at, updated_at) VALUES ('p-1', 'Matched', $1, $2, $2)`,
    [MATCHED.name, NOW],
  );
  await db.query(
    `INSERT INTO tl_person_email (person_id, email, updated_at) VALUES ('p-1', $1, $2)`,
    [MATCHED_EMAIL, NOW],
  );
});

afterAll(async () => {
  await db.close();
});

beforeEach(() => {
  access.mockReset();
  statements.length = 0;
});

describe('who may download', () => {
  const REFUSED: Array<[string, Access, number]> = [
    ['no session', { status: 'anonymous' }, 401],
    ['a revoked user', { status: 'revoked', user: TEAM_VIEW }, 403],
    ['a user without Team View', signedIn(NO_TEAM), 403],
    ['Planning settings Edit without Team View', signedIn(SETTINGS_ONLY), 403],
  ];
  for (const [who, decision, status] of REFUSED) {
    it(`refuses ${who} with ${status} and no file`, async () => {
      access.mockResolvedValue(decision);
      const res = await get();
      expect(res.status).toBe(status);
      expect(res.headers.get('Content-Disposition')).toBeNull();
      expect(res.headers.get('Content-Type')).toBe('application/json');
      expect(statements.some((s) => /resource|tl_person/.test(s))).toBe(false);
    });
  }
});

describe('the file', () => {
  it('gives Team View the roster with a blank Email column, and says so', async () => {
    access.mockResolvedValue(signedIn(TEAM_VIEW));
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Roster-Emails')).toBe('omitted');
    const body = await res.text();
    const lines = body.replace(BOM, '').split('\r\n');
    expect(lines[0]).toBe('Name;Email;Role');
    expect(body).not.toContain('@');
    expect(lines).toContain(
      `${MATCHED.name};;${SEED.skillProfiles.find((s) => s.id === MATCHED.skillProfileId)!.name}`,
    );
    // Not a single statement touched an address.
    expect(statements.some((s) => /tl_person/.test(s))).toBe(false);
  });

  for (const [who, user] of [
    ['Team View plus Planning settings Edit', TEAM_AND_SETTINGS],
    ['an admin', ADMIN],
  ] as const) {
    it(`fills the Email column for ${who}`, async () => {
      access.mockResolvedValue(signedIn(user));
      const res = await get();
      expect(res.status).toBe(200);
      expect(res.headers.get('X-Roster-Emails')).toBeNull();
      const body = await res.text();
      expect(body).toContain(`${MATCHED.name};${MATCHED_EMAIL};`);
      // Only the matched person has an address.
      expect(body.split('@').length - 1).toBe(1);
    });
  }

  it('is a CSV attachment named for the quarter and the day, never cached', async () => {
    access.mockResolvedValue(signedIn(TEAM_VIEW));
    const res = await get();
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Content-Disposition')).toMatch(
      new RegExp(
        `^attachment; filename="team-roster-${QUARTER.replace('.', '\\.')}-\\d{4}-\\d{2}-\\d{2}\\.csv"$`,
      ),
    );
  });

  it('has one row per person on the quarter, and nothing from the rate card', async () => {
    access.mockResolvedValue(signedIn(ADMIN));
    const body = await (await get()).text();
    const onQuarter = SEED.resourceQuarters.filter((m) => m.quarterKey === QUARTER).length;
    expect(body.replace(BOM, '').split('\r\n').filter(Boolean)).toHaveLength(onQuarter + 1);
    const r = SEED.rateConfig;
    for (const rate of [
      r.baselineRate,
      r.flexSimpleRate,
      r.flexPremiumRate,
      r.newFlexSimpleRate,
      r.newFlexPremiumRate,
    ]) {
      expect(body).not.toContain(String(rate));
    }
    expect(statements.some((s) => /rate_config|allocation/.test(s))).toBe(false);
  });

  it('gives a header-only file for a quarter nobody is on', async () => {
    access.mockResolvedValue(signedIn(TEAM_VIEW));
    const res = await get('Q9.99');
    expect(res.status).toBe(200);
    // Response.text() drops a leading BOM, so read the bytes: EF BB BF, then the header.
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)).toBe(
      `${BOM}Name;Email;Role\r\n`,
    );
  });
});

describe('the quarter parameter', () => {
  for (const [what, quarter] of [
    ['missing', null],
    ['blank', '   '],
    ['overlong', 'Q'.repeat(17)],
  ] as const) {
    it(`answers 400 when it is ${what}`, async () => {
      access.mockResolvedValue(signedIn(TEAM_VIEW));
      const res = await get(quarter);
      expect(res.status).toBe(400);
      expect(res.headers.get('Content-Disposition')).toBeNull();
    });
  }
});
