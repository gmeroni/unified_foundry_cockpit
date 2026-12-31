// /api/scenarios, end to end below the framework: the handler (server/scenarios.ts)
// over the store functions (db/scenarios.ts) over an in-memory Postgres that
// ran every migration, 0022 included.
//
// The access rule is the part a mistake would leak through, so it is tested
// per route and per level: Quotations View reads, Quotations Edit writes, and
// nothing else (not Team Edit, not Roadmap View) is enough.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_EDIT,
  NO_GRANTS,
  type PageGrants,
  type PageId,
  type PageLevel,
} from '../db/pageAccess.ts';
import { openMemoryDb, type PgDatabase } from '../db/pg.ts';
import { readScenario } from '../db/scenarios.ts';
import { assembleSnapshot, writeSnapshot } from '../db/snapshot.ts';
import { planFingerprint } from '../src/features/scenarios/engine/plan.ts';
import { seedState } from '../src/state/seed';
import type { AppUser } from '../db/roles.ts';
import type { Access } from './auth/access.ts';
import {
  MAX_PLAN_BYTES,
  REV_HEADER,
  handleScenarioRequest,
  type ScenarioContext,
  type ScenarioPath,
} from './scenarios.ts';

let db: PgDatabase;
const T = '2026-12-31T12:00:00.000Z';
const ANN = 'auth0|ann';
const BOB = 'auth0|bob';

beforeAll(async () => {
  db = await openMemoryDb();
  await db.query(
    `INSERT INTO app_user (sub, email, role, created_at, updated_at) VALUES ($1, 'ann.example@example.test', 'editor', $2, $2)`,
    [ANN, T],
  );
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.query('DELETE FROM scenario');
  await db.transact((tx) => writeSnapshot(tx, seedState(), 1, { monitor: 'replace' }));
});
afterEach(() => {
  vi.restoreAllMocks();
});

function user(sub: string): AppUser {
  return {
    sub,
    email: null,
    role: 'editor',
    createdAt: T,
    updatedAt: T,
    updatedBy: null,
    lastSeenAt: null,
    revokedAt: null,
    emailVerified: false,
  };
}

function grants(levels: Partial<Record<PageId, PageLevel>>): PageGrants {
  return { ...NO_GRANTS, ...levels };
}

const signedIn = (sub = ANN): Access => ({ status: 'signed-in', user: user(sub) });

let ids = 0;
function ctx(g: PageGrants, access: Access = signedIn()): ScenarioContext {
  return {
    access,
    grants: g,
    db,
    now: () => T,
    newId: () => `sc-${String(++ids).padStart(4, '0')}`,
  };
}

const EDITOR = grants({ estimates: 'edit' });
const VIEWER = grants({ estimates: 'view' });

function req(
  method: string,
  body?: unknown,
  headers: Record<string, string> = {},
  query = '',
): Request {
  return new Request(`https://cockpit.test/api/scenarios${query}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const COLLECTION: ScenarioPath = { kind: 'collection' };
const item = (id: string): ScenarioPath => ({ kind: 'item', id });
const plan = (id: string): ScenarioPath => ({ kind: 'plan', id });
const applied = (id: string): ScenarioPath => ({ kind: 'applied', id });

async function create(name = 'Two more engineers', c = ctx(EDITOR)) {
  const res = await handleScenarioRequest(
    req('POST', { name, description: 'what if' }),
    COLLECTION,
    c,
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as { scenario: { id: string; rev: number } }).scenario;
}

describe('access', () => {
  const routes: Array<[string, string, () => Promise<ScenarioPath>, unknown?]> = [
    ['GET', 'list', async () => COLLECTION],
    ['POST', 'create', async () => COLLECTION, { name: 'x' }],
    ['GET', 'read', async () => item((await create()).id)],
    ['PATCH', 'rename', async () => item((await create()).id), { name: 'y' }],
    ['PUT', 'save plan', async () => plan((await create()).id), seedState()],
    ['DELETE', 'delete', async () => item((await create()).id)],
    ['POST', 'record apply', async () => applied((await create()).id), { revision: 2 }],
  ];

  for (const [method, what, path, body] of routes) {
    const reading = method === 'GET';
    it(`${what}: ${reading ? 'Quotations View' : 'Quotations Edit'} is required, nothing else is enough`, async () => {
      const p = await path();
      const call = (g: PageGrants, access?: Access) =>
        handleScenarioRequest(req(method, body, { 'If-Match': '1' }), p, ctx(g, access));

      for (const g of [
        NO_GRANTS,
        grants({ team: 'edit', contracting: 'edit', financials_settings: 'edit', roadmap: 'view' }),
        ...(reading ? [] : [VIEWER]),
      ]) {
        expect((await call(g)).status, JSON.stringify(g)).toBe(403);
      }
      expect((await call(ALL_EDIT, { status: 'anonymous' })).status).toBe(401);
      expect((await call(ALL_EDIT, { status: 'revoked', user: user(ANN) })).status).toBe(403);
      expect((await call(reading ? VIEWER : EDITOR)).status).toBeLessThan(300);
    });
  }

  it('a refused write never reads the body', async () => {
    const res = await handleScenarioRequest(req('POST', '{not json'), COLLECTION, ctx(VIEWER));
    expect(res.status).toBe(403);
  });
});

describe('create', () => {
  it('copies the stored live plan as both base and plan, with its fingerprint', async () => {
    const s = await create('  Spaced   name  ');
    const stored = await readScenario(db, s.id);
    const live = (await assembleSnapshot(db)).data;
    expect(stored).toMatchObject({
      name: 'Spaced name',
      description: 'what if',
      rev: 1,
      archived: false,
      createdBy: 'Ann Example',
      createdAt: T,
      baseFingerprint: planFingerprint(live),
      appliedAt: null,
    });
    expect(stored!.base).toEqual(JSON.parse(JSON.stringify(live)));
    expect(stored!.plan).toEqual(stored!.base);
  });

  it('names a creator with no app_user row a former user, never by sub', async () => {
    const s = await create('Bob', ctx(EDITOR, signedIn(BOB)));
    expect((await readScenario(db, s.id))!.createdBy).toBe('Former user');
  });

  it('refuses a bad name or description without echoing it', async () => {
    for (const body of [
      {},
      { name: '' },
      { name: '   ' },
      { name: 'x'.repeat(81) },
      { name: 3 },
      { name: 'ok', description: 'd'.repeat(601) },
    ]) {
      const res = await handleScenarioRequest(req('POST', body), COLLECTION, ctx(EDITOR));
      expect(res.status, JSON.stringify(body).slice(0, 40)).toBe(400);
      expect(await res.text()).not.toContain('xxxxxxxx');
    }
  });

  it('answers 503 when the store holds no snapshot yet', async () => {
    const empty = await openMemoryDb();
    try {
      const res = await handleScenarioRequest(req('POST', { name: 'x' }), COLLECTION, {
        ...ctx(EDITOR),
        db: empty,
      });
      expect(res.status).toBe(503);
    } finally {
      await empty.close();
    }
  });
});

describe('list and read', () => {
  it('lists without the documents, newest edit first, archived only when asked', async () => {
    const a = await create('A');
    const b = await create('B');
    await handleScenarioRequest(
      req('PATCH', { archived: true }, { 'If-Match': '1' }),
      item(a.id),
      ctx(EDITOR),
    );
    const list = async (q = '') =>
      (
        (await (
          await handleScenarioRequest(req('GET', undefined, {}, q), COLLECTION, ctx(VIEWER))
        ).json()) as {
          scenarios: Array<Record<string, unknown>>;
        }
      ).scenarios;
    expect((await list()).map((s) => s.id)).toEqual([b.id]);
    expect((await list('?archived=1')).map((s) => s.id).sort()).toEqual([a.id, b.id].sort());
    expect(Object.keys((await list())[0]!)).not.toContain('plan');
    expect(Object.keys((await list())[0]!)).not.toContain('base');
  });

  it('reads one with both documents and its revision header; 404 for an unknown id', async () => {
    const s = await create();
    const res = await handleScenarioRequest(req('GET'), item(s.id), ctx(VIEWER));
    expect(res.headers.get(REV_HEADER)).toBe('1');
    const body = (await res.json()) as { scenario: { plan: unknown; base: unknown } };
    expect(body.scenario.plan).toBeDefined();
    expect(body.scenario.base).toBeDefined();
    expect((await handleScenarioRequest(req('GET'), item('nope'), ctx(VIEWER))).status).toBe(404);
  });
});

describe('writes are conditional on the revision', () => {
  it('saves a plan at the right revision and bumps it; a stale one is 409 and changes nothing', async () => {
    const s = await create();
    const edited = seedState();
    edited.estimates = edited.estimates.map((e, i) => (i === 0 ? { ...e, fte: 3 } : e));

    const ok = await handleScenarioRequest(
      req('PUT', edited, { 'If-Match': '1' }),
      plan(s.id),
      ctx(EDITOR),
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get(REV_HEADER)).toBe('2');

    const stale = await handleScenarioRequest(
      req('PUT', seedState(), { 'If-Match': '1' }),
      plan(s.id),
      ctx(EDITOR),
    );
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { rev: number }).rev).toBe(2);

    const stored = (await readScenario(db, s.id))!;
    expect((stored.plan as typeof edited).estimates[0]!.fte).toBe(3);
    expect(stored.base).not.toEqual(stored.plan);
  });

  it('requires If-Match on PATCH and PUT', async () => {
    const s = await create();
    expect(
      (await handleScenarioRequest(req('PATCH', { name: 'x' }), item(s.id), ctx(EDITOR))).status,
    ).toBe(428);
    expect(
      (await handleScenarioRequest(req('PUT', seedState()), plan(s.id), ctx(EDITOR))).status,
    ).toBe(428);
  });

  it('refuses a plan that is not a snapshot, and one over the cap', async () => {
    const s = await create();
    const bad = await handleScenarioRequest(
      req('PUT', { projects: 'no' }, { 'If-Match': '1' }),
      plan(s.id),
      ctx(EDITOR),
    );
    expect(bad.status).toBe(400);
    const huge = await handleScenarioRequest(
      req('PUT', 'x'.repeat(MAX_PLAN_BYTES + 1), { 'If-Match': '1' }),
      plan(s.id),
      ctx(EDITOR),
    );
    expect(huge.status).toBe(413);
  });

  it('renames, describes and archives; 404 on an unknown id', async () => {
    const s = await create();
    const res = await handleScenarioRequest(
      req('PATCH', { name: 'Renamed', description: 'new', archived: true }, { 'If-Match': '1' }),
      item(s.id),
      ctx(EDITOR, signedIn(BOB)),
    );
    expect(res.status).toBe(200);
    expect(await readScenario(db, s.id)).toMatchObject({
      name: 'Renamed',
      description: 'new',
      archived: true,
      rev: 2,
      updatedBy: 'Former user',
      createdBy: 'Ann Example',
    });
    expect(
      (
        await handleScenarioRequest(
          req('PATCH', { name: 'x' }, { 'If-Match': '1' }),
          item('nope'),
          ctx(EDITOR),
        )
      ).status,
    ).toBe(404);
  });

  it('deletes', async () => {
    const s = await create();
    expect((await handleScenarioRequest(req('DELETE'), item(s.id), ctx(EDITOR))).status).toBe(204);
    expect(await readScenario(db, s.id)).toBeNull();
    expect((await handleScenarioRequest(req('DELETE'), item(s.id), ctx(EDITOR))).status).toBe(404);
  });
});

describe('recording an apply', () => {
  it('records who and at which live revision, writes one audit line with identifiers only, keeps rev', async () => {
    const s = await create();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const res = await handleScenarioRequest(
      req('POST', { revision: 7 }),
      applied(s.id),
      ctx(EDITOR),
    );
    expect(res.status).toBe(200);
    expect(await readScenario(db, s.id)).toMatchObject({
      appliedAt: T,
      appliedBy: 'Ann Example',
      appliedRevision: 7,
      rev: 1,
    });
    expect(info).toHaveBeenCalledTimes(1);
    const line = String(info.mock.calls[0]![0]);
    expect(line).toContain('"event":"scenario-applied"');
    expect(line).toContain(`"scenario":"${s.id}"`);
    expect(line).not.toMatch(/@|€|example/);
  });

  it('refuses a missing or bad revision, and an unknown scenario', async () => {
    const s = await create();
    for (const body of [{}, { revision: -1 }, { revision: 1.5 }, { revision: '3' }]) {
      expect(
        (await handleScenarioRequest(req('POST', body), applied(s.id), ctx(EDITOR))).status,
      ).toBe(400);
    }
    expect(
      (await handleScenarioRequest(req('POST', { revision: 1 }), applied('nope'), ctx(EDITOR)))
        .status,
    ).toBe(404);
  });
});

describe('the live plan', () => {
  it('is never written by any scenario route', async () => {
    const before = JSON.stringify(await assembleSnapshot(db));
    const s = await create();
    const edited = seedState();
    edited.projects = edited.projects.slice(1);
    await handleScenarioRequest(req('PUT', edited, { 'If-Match': '1' }), plan(s.id), ctx(EDITOR));
    await handleScenarioRequest(
      req('PATCH', { name: 'z' }, { 'If-Match': '2' }),
      item(s.id),
      ctx(EDITOR),
    );
    await handleScenarioRequest(req('POST', { revision: 1 }), applied(s.id), ctx(EDITOR));
    await handleScenarioRequest(req('DELETE'), item(s.id), ctx(EDITOR));
    expect(JSON.stringify(await assembleSnapshot(db))).toBe(before);
  });
});
