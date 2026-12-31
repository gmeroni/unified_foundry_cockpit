// The mapping layer is the whole risk of moving off the JSON file: if
// AppState -> rows -> AppState is not exact, every number downstream moves.
// These tests pin exactness, then the constraints that make bad data unstorable.
//
// ONE DATABASE FOR THE WHOLE FILE. `writeSnapshot` clears every table before it
// inserts, so a replace is already a reset and each test starts from a known
// store. That matters here for a boring reason: booting PGlite is about a second
// and this file used to open twenty of them.

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import {
  assembleSnapshot,
  CLEAR_ORDER,
  hasSnapshot,
  MONITOR_TABLES,
  readRevision,
  writeSnapshot,
} from './snapshot.ts';
import { seedState } from '../src/state/seed';
import type { AppState } from '../src/domain/types';

let db: PgDatabase;

beforeAll(async () => {
  db = await openMemoryDb();
});

afterAll(async () => {
  await db.close();
});

const store = (data: AppState, revision = 1): Promise<number> =>
  db.transact((tx) => writeSnapshot(tx, data, revision));

/** A full copy: the Monitor's settings too (`gen:seed`). */
const storeFull = (data: AppState, revision = 1): Promise<number> =>
  db.transact((tx) => writeSnapshot(tx, data, revision, { monitor: 'replace' }));

async function roundTripFull(data: AppState, revision = 1): Promise<AppState> {
  await storeFull(data, revision);
  return (await assembleSnapshot(db)).data;
}

async function roundTrip(data: AppState, revision = 1): Promise<AppState> {
  await store(data, revision);
  return (await assembleSnapshot(db)).data;
}

/** Every numeric leaf, in a stable traversal order. */
function numbers(value: unknown, out: number[] = []): number[] {
  if (typeof value === 'number') out.push(value);
  else if (Array.isArray(value)) for (const v of value) numbers(v, out);
  else if (value && typeof value === 'object')
    for (const key of Object.keys(value).sort())
      numbers((value as Record<string, unknown>)[key], out);
  return out;
}

describe('snapshot round-trip', () => {
  it('reproduces the seed snapshot exactly', async () => {
    const seed = seedState();
    expect(await roundTrip(seed)).toEqual(seed);
  });

  it('preserves every float bit-for-bit', async () => {
    const seed = seedState();
    const after = numbers(await roundTrip(seed));
    const before = numbers(seed);
    expect(after).toHaveLength(before.length);
    // Object.is, not ===: a rounding difference of one ulp would pass toEqual on
    // some values but is exactly the kind of drift that moves a rendered euro.
    expect(before.every((n, i) => Object.is(n, after[i]))).toBe(true);
  });

  it('preserves the doubles a 4-byte float would destroy', async () => {
    // The one-line trap in the Postgres port: `real` is 4 bytes and would round
    // every one of these. Values chosen so that a single-precision column fails
    // the assertion rather than merely looking odd -- 0.1 + 0.2 comes back as
    // 0.10000000149011612-flavoured noise, and the denormal comes back as 0.
    const seed = seedState();
    seed.rateConfig.baselineRate = 0.1 + 0.2;
    seed.rateConfig.flexSimpleRate = 1 / 3;
    seed.estimates[0]!.fte = 5e-324;
    seed.estimates[1]!.fte = 1.7976931348623157e308;
    seed.projects[0]!.clientEstimate = 123456.78901234567;
    seed.estimateRows[0]!.rateOverride = 0.1;

    const after = await roundTrip(seed);
    expect(Object.is(after.rateConfig.baselineRate, 0.30000000000000004)).toBe(true);
    expect(Object.is(after.rateConfig.flexSimpleRate, 1 / 3)).toBe(true);
    expect(Object.is(after.estimates[0]!.fte, 5e-324)).toBe(true);
    expect(Object.is(after.estimates[1]!.fte, 1.7976931348623157e308)).toBe(true);
    expect(Object.is(after.projects[0]!.clientEstimate, 123456.78901234567)).toBe(true);
    expect(Object.is(after.estimateRows[0]!.rateOverride, 0.1)).toBe(true);
  });

  it('preserves ARRAY ORDER, not just membership', async () => {
    // Float addition is not associative, so a re-ordered estimates array can
    // change a total's last bits. `seq` exists to prevent that.
    const seed = seedState();
    const after = await roundTrip(seed);
    expect(after.estimates.map((e) => `${e.rowId}|${e.monthKey}`)).toEqual(
      seed.estimates.map((e) => `${e.rowId}|${e.monthKey}`),
    );
    expect(after.projects.map((p) => p.id)).toEqual(seed.projects.map((p) => p.id));
    expect(after.estimateRows.map((r) => r.id)).toEqual(seed.estimateRows.map((r) => r.id));
    expect(after.allocations.map((a) => `${a.resourceId}|${a.weekKey}`)).toEqual(
      seed.allocations.map((a) => `${a.resourceId}|${a.weekKey}`),
    );
  });

  it('preserves resourceQuarters ARRAY ORDER, not just membership', async () => {
    // One person, three quarters, chosen so lexical order on EITHER column
    // disagrees with insertion order: quarterKey descends then jumps back
    // ('Q1.27' sorts before 'Q3.26' and 'Q4.26' sorts after both), and
    // resourceId is constant so it cannot be the tiebreak. A naive `ORDER BY`
    // on either column would silently reshuffle this; `seq` is what stops it.
    const seed = seedState();
    seed.resourceQuarters = [
      { resourceId: 'res-01', quarterKey: 'Q4.26' },
      { resourceId: 'res-01', quarterKey: 'Q1.27' },
      { resourceId: 'res-01', quarterKey: 'Q3.26' },
    ];
    const after = await roundTrip(seed);
    expect(after.resourceQuarters).toEqual(seed.resourceQuarters);
  });

  it('clears a stale resourceQuarters row on a whole-snapshot rewrite (CLEAR_ORDER)', async () => {
    // Nothing in this repo asserts CLEAR_ORDER's contents against the table
    // catalogue, so leaving a table out of it is SILENT: the DELETE for that
    // table never runs, the old row survives the next INSERT, and a person
    // removed from a quarter is back in it after the next reload. Proved
    // behaviourally through writeSnapshot rather than by importing the
    // (unexported) constant.
    const withMembership = seedState();
    withMembership.resourceQuarters = [{ resourceId: 'res-01', quarterKey: 'Q3.26' }];
    const before = await roundTrip(withMembership);
    expect(before.resourceQuarters).toEqual([{ resourceId: 'res-01', quarterKey: 'Q3.26' }]);

    const withoutMembership = seedState();
    withoutMembership.resourceQuarters = [];
    const after = await roundTrip(withoutMembership);
    expect(after.resourceQuarters).toEqual([]);
  });

  it('cascades a resource delete onto its resourceQuarters rows', async () => {
    // resource_quarter.resource_id -> resource(id) ON DELETE CASCADE. This
    // reaches the database directly (writeSnapshot never deletes a single
    // resource) to prove the FK does what db/schema.sql claims.
    await store(seedState());
    await db.query('DELETE FROM resource WHERE id = $1', ['res-01']);
    const after = await assembleSnapshot(db);
    expect(after.data.resourceQuarters.some((m) => m.resourceId === 'res-01')).toBe(false);
    expect(after.data.resourceQuarters).toHaveLength(11);
  });

  it('preserves woByQuarter key order', async () => {
    // Not alphabetical in the live data, and the order survives a JSON
    // round-trip, so it has to survive this one too.
    const seed = seedState();
    const code = seed.sows[0]!.code;
    seed.projects[0]!.woByQuarter = { 'Q4.26': code, 'Q3.26': code, 'Q2.26': code };
    const after = await roundTrip(seed);
    expect(Object.keys(after.projects[0]!.woByQuarter)).toEqual(['Q4.26', 'Q3.26', 'Q2.26']);
  });

  it('carries the edge-case fields the seed never exercises', async () => {
    const seed = seedState();
    const project = seed.projects[0]!;
    project.descoped = true;
    project.creditWo = seed.sows[0]!.code;
    project.clientEstimate = 123456.78;
    project.fundingSplit = { secondarySource: 'D&A', secondaryPct: 33.5 };
    project.archived = true;
    project.manualRank = 4;
    seed.estimateRows[0]!.rateOverride = 1234.5;
    seed.sows[0]!.overrideValue = 250000;

    const after = await roundTrip(seed);
    expect(after.projects[0]).toEqual(project);
    expect(after.estimateRows[0]!.rateOverride).toBe(1234.5);
    expect(after.sows[0]!.overrideValue).toBe(250000);
  });

  it('keeps `label` and `overrideValue` absent when they are absent', async () => {
    // Both are optional on Sow, and the live store has WOs carrying neither.
    // Absent and null read identically to every consumer (`?? null`), but
    // reproducing absence keeps an exported JSON diff clean.
    const seed = seedState();
    seed.sows = seed.sows.map((s) => ({ code: s.code, order: s.order }));
    const [sow] = (await roundTrip(seed)).sows;
    expect('label' in sow!).toBe(false);
    expect('overrideValue' in sow!).toBe(false);
    expect('owner' in sow!).toBe(false);
    expect('startDate' in sow!).toBe(false);
    expect('endDate' in sow!).toBe(false);
  });

  it('round-trips a WO owner and term as the same text, and a null one as absent', async () => {
    // The dates must come back as 'YYYY-MM-DD' STRINGS: both drivers would hand
    // a `date` back as a Date by default, at a midnight that depends on the
    // driver and the time zone (db/pg.ts, `keepDateText`). First and last days
    // of the year are the ones a one-day shift would visibly move.
    const seed = seedState();
    seed.sows[0] = {
      code: seed.sows[0]!.code,
      order: seed.sows[0]!.order,
      owner: 'Ava Lindqvist',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    };
    seed.sows[1] = {
      code: seed.sows[1]!.code,
      order: seed.sows[1]!.order,
      owner: null,
      startDate: null,
      endDate: '2027-01-01',
    };
    const after = await roundTrip(seed);
    expect(after.sows[0]).toEqual(seed.sows[0]);
    // null is written as NULL and read back absent -- the same value.
    expect(after.sows[1]).toEqual({
      code: seed.sows[1]!.code,
      order: seed.sows[1]!.order,
      endDate: '2027-01-01',
    });
  });

  it('survives text a bound parameter has to escape', async () => {
    // Rows go in as `unnest` of one array per column, so every string is a
    // member of a Postgres array literal. Braces, commas, quotes and backslashes
    // all mean something in that literal; the driver escapes them, and this is
    // the test that says so rather than assuming it.
    const seed = seedState();
    seed.projects[0]!.description = `{"a,b"} \\ 'quoted' "double" NULL — €ü`;
    seed.projects[1]!.name = 'NULL';
    const after = await roundTrip(seed);
    expect(after.projects[0]!.description).toBe(seed.projects[0]!.description);
    expect(after.projects[1]!.name).toBe('NULL');
  });

  it('reports an empty store rather than inventing a snapshot', async () => {
    const empty = await openMemoryDb();
    expect(await hasSnapshot(empty)).toBe(false);
    expect(await readRevision(empty)).toBe(0);
    await expect(assembleSnapshot(empty)).rejects.toThrow(/no snapshot/);
    await empty.close();
  });

  it('stores the revision it was handed', async () => {
    await store(seedState(), 42);
    expect((await assembleSnapshot(db)).revision).toBe(42);
  });
});

describe('the schema rejects what the validator used to let through', () => {
  const attempt = (mutate: (data: AppState) => void): (() => Promise<number>) => {
    const data = seedState();
    mutate(data);
    return () => store(data);
  };

  it('refuses a non-numeric FTE', async () => {
    // `{"rowId": ..., "fte": "abc"}` used to pass validation and reach
    // computeCost, producing NaN through every total.
    await expect(
      attempt((d) => (d.estimates[0]!.fte = 'abc' as unknown as number))(),
    ).rejects.toThrow();
  });

  it('refuses a negative FTE', async () => {
    await expect(attempt((d) => (d.estimates[0]!.fte = -1))()).rejects.toThrow();
  });

  it('refuses NaN and Infinity, which `>= 0` lets through', async () => {
    // Postgres orders float8 as -Infinity < ... < Infinity < NaN, so BOTH
    // satisfy `fte >= 0` and the lower bound alone is not a guard. A single NaN
    // cell reaches computeCost and NaNs every euro in every view. The `_finite`
    // constraints (migration 0002) are what stop it; JSON cannot carry a NaN
    // literal, so the value that gets here is the string.
    const nan = 'NaN' as unknown as number;
    const infinity = 'Infinity' as unknown as number;
    await expect(attempt((d) => (d.estimates[0]!.fte = nan))()).rejects.toThrow();
    await expect(attempt((d) => (d.estimates[0]!.fte = infinity))()).rejects.toThrow();
    await expect(attempt((d) => (d.allocations[0]!.fte = nan))()).rejects.toThrow();
    await expect(attempt((d) => (d.rateConfig.baselineRate = nan))()).rejects.toThrow();
    await expect(attempt((d) => (d.sows[0]!.overrideValue = nan))()).rejects.toThrow();
    await expect(attempt((d) => (d.projects[0]!.clientEstimate = infinity))()).rejects.toThrow();
    await expect(attempt((d) => (d.estimateRows[0]!.rateOverride = nan))()).rejects.toThrow();
  });

  it('still stores the finite values either side of that boundary', async () => {
    // The guard has to reject NaN without narrowing the domain: 0 and the
    // largest representable double are both legitimate.
    const seed = seedState();
    seed.estimates[0]!.fte = 0;
    seed.estimates[1]!.fte = 1.7976931348623157e308;
    seed.sows[0]!.overrideValue = undefined;
    const after = await roundTrip(seed);
    expect(after.estimates[0]!.fte).toBe(0);
    expect(after.estimates[1]!.fte).toBe(1.7976931348623157e308);
  });

  it('refuses an estimate pointing at no row', async () => {
    await expect(attempt((d) => (d.estimates[0]!.rowId = 'does-not-exist'))()).rejects.toThrow();
  });

  it('refuses a row pointing at no project', async () => {
    await expect(
      attempt((d) => (d.estimateRows[0]!.projectId = 'does-not-exist'))(),
    ).rejects.toThrow();
  });

  it('refuses a resourceQuarter pointing at no resource', async () => {
    // resource_quarter.resource_id NOT NULL REFERENCES resource(id). The
    // failure this stops from reaching the API as a 400 that loses the user's
    // edit: see db/migrations/0003_resource_quarter.sql's header.
    await expect(
      attempt((d) => (d.resourceQuarters[0]!.resourceId = 'does-not-exist'))(),
    ).rejects.toThrow();
  });

  it('refuses an unknown funding source', async () => {
    await expect(
      attempt((d) => (d.projects[0]!.fundingSource = 'Slush Fund' as never))(),
    ).rejects.toThrow();
  });

  it('refuses a split whose secondary source repeats the primary', async () => {
    await expect(
      attempt((d) => {
        d.projects[0]!.fundingSplit = {
          secondarySource: d.projects[0]!.fundingSource,
          secondaryPct: 50,
        };
      })(),
    ).rejects.toThrow();
  });

  it('refuses a split percentage outside 0..100', async () => {
    await expect(
      attempt(
        (d) => (d.projects[0]!.fundingSplit = { secondarySource: 'D&A', secondaryPct: 140 }),
      )(),
    ).rejects.toThrow();
  });

  it('refuses a duplicate estimate cell', async () => {
    await expect(attempt((d) => d.estimates.push({ ...d.estimates[0]! }))()).rejects.toThrow();
  });

  it('refuses a credit against a WO that does not exist', async () => {
    await expect(attempt((d) => (d.projects[0]!.creditWo = 'WO99'))()).rejects.toThrow();
  });

  it('leaves the stored snapshot untouched when a write fails', async () => {
    const good = seedState();
    await store(good, 1);

    const bad = seedState();
    bad.estimates[0]!.fte = -5;
    await expect(store(bad, 2)).rejects.toThrow();

    const { data, revision } = await assembleSnapshot(db);
    expect(revision).toBe(1);
    expect(data).toEqual(good);
  });
});

// ---------------------------------------------------------------------------
// WHICH TABLES A WRITE CLEARS -- the list nothing used to check.
//
// `CLEAR_ORDER` was private, unasserted, and load-bearing in two directions at
// once. A snapshot table MISSING from it survives a write, so a deleted project
// comes back. A non-snapshot table PRESENT in it is emptied on every save, and
// this app autosaves -- which for the role table added in migration 0003 means
// every user's permission, every few seconds.
//
// So the list is compared against the catalogue, with the exclusions NAMED. A
// new table then fails this test until somebody says which of the two it is,
// which is the decision that was previously made by not thinking about it.
// ---------------------------------------------------------------------------
describe('CLEAR_ORDER', () => {
  /**
   * Tables a whole-snapshot write must NOT touch, each with the reason.
   *
   * Written out rather than derived, because "which tables are reference data"
   * is exactly the judgement this test exists to force somebody to make.
   */
  const NOT_IN_THE_SNAPSHOT: Readonly<Record<string, string>> = {
    funding_source: 'the enum scripts/gen-types.mjs generates from; owned by migration 0001',
    schema_migrations: 'the migration runner owns it; clearing it would re-run every migration',
    app_user: 'the Auth0 sub -> role map; owned by migration 0003, and autosave would empty it',
    source_import:
      'imported plan and DevOps files; migration 0008. Append-only, and Import or a stale tab must not erase them',
    user_module_permission:
      'per-module grants beside app_user.role; migration 0010, and autosave would erase every grant',
    user_page_access:
      'per-page view/edit grants; migration 0012, and autosave would erase every grant',
    tl_workspace:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_area:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_person:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_person_email:
      'work emails, migration 0013: written one person at a time by /api/timelines/people/emails',
    tl_budget_group:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_board:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_row:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_dependency:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_baseline:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_baseline_row:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_board_quotation:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_change:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_op:
      'Timelines module, migration 0011: written row by row under a board lock, never by writeSnapshot',
    tl_board_version:
      'Timelines time machine, migration 0015: written under a board lock by the op applier, never by writeSnapshot',
    tl_presence:
      'board presence, migration 0018: one row per open tab, upserted by the change feed, never by writeSnapshot',
    scenario:
      'what-if scenarios, migration 0022: one row per scenario, written by /api/scenarios, never by writeSnapshot',
    // A3: read INTO the snapshot, but written by Delivery Monitor's ops, so a
    // Financials tab holding an old copy cannot put back a rule the Monitor removed.
    devops_tag_rule:
      'Delivery Monitor settings (A3): written one op at a time by POST /api/monitor, and by a full copy',
    burn_archive:
      'Delivery Monitor settings (A3): written one op at a time by POST /api/monitor, and by a full copy',
    delivery_config:
      'Delivery Monitor settings (A3): a singleton row; written by POST /api/monitor and by a full copy',
  };

  it('lists every Monitor table here, and CLEAR_ORDER clears none of them', () => {
    for (const table of MONITOR_TABLES) {
      expect(table in NOT_IN_THE_SNAPSHOT, table).toBe(true);
      expect(CLEAR_ORDER).not.toContain(table);
    }
  });

  it('clears every table that IS part of the snapshot', async () => {
    const rows = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    );
    const expected = rows
      .map((r) => r.table_name)
      .filter((name) => !(name in NOT_IN_THE_SNAPSHOT))
      .sort();

    expect([...CLEAR_ORDER].sort()).toEqual(expected);
  });

  it('does NOT clear app_user, or every autosave deletes every permission', async () => {
    // Stated as its own case, and not left to the set comparison above, because
    // it is the one whose failure is catastrophic and silent. A reviewer
    // skimming this file should see the sentence.
    expect(CLEAR_ORDER).not.toContain('app_user');
  });

  it('does NOT clear any Timelines table or module grant', () => {
    // Timelines is edited row by row by several people at once; a whole-snapshot
    // write that cleared it would erase everybody else's plan on every autosave.
    for (const table of CLEAR_ORDER) {
      expect(table.startsWith('tl_')).toBe(false);
    }
    expect(CLEAR_ORDER).not.toContain('user_module_permission');
  });

  it('survives a real write with a role in the table', async () => {
    // The end-to-end version of the assertion above: the set comparison could
    // pass while `writeSnapshot` cleared the table some other way (a TRUNCATE
    // CASCADE from a table that references it, say). This writes a role, writes
    // a snapshot, and reads the role back.
    await db.query(
      `INSERT INTO app_user (sub, email, role, created_at, updated_at, updated_by)
            VALUES ('auth0|survives', NULL, 'admin', 'now', 'now', NULL)
       ON CONFLICT (sub) DO NOTHING`,
    );
    await store(seedState(), (await assembleSnapshot(db)).revision + 1);

    const after = await db.query<{ role: string }>(
      `SELECT role FROM app_user WHERE sub = 'auth0|survives'`,
    );
    expect(after).toEqual([{ role: 'admin' }]);
    await db.query(`DELETE FROM app_user WHERE sub = 'auth0|survives'`);
  });

  it('lists each exclusion with a reason, so the list cannot grow by accident', () => {
    for (const [table, reason] of Object.entries(NOT_IN_THE_SNAPSHOT)) {
      expect(reason.length, table).toBeGreaterThan(20);
    }
  });
});

// ---------------------------------------------------------------------------
// THE PROJECT-NAME LIST (schema v14) -- a collection with no `ord`, so its
// array order IS its order, and a whole-snapshot write must reproduce it and
// must not leave a removed name behind.
// ---------------------------------------------------------------------------
describe('projectNames', () => {
  it('round-trips the list in array order, not alphabetically', async () => {
    const names = [
      { id: 'pn-z', name: 'Zephyr Upload' },
      { id: 'pn-a', name: 'Atlas Consolidation' },
      { id: 'pn-m', name: 'Mid Tranche' },
    ];
    const after = await roundTrip({ ...seedState(), projectNames: names });
    expect(after.projectNames).toEqual(names);
  });

  it('clears a removed name on the next whole-snapshot write (CLEAR_ORDER)', async () => {
    const seed = seedState();
    await store(seed);
    const fewer = { ...seed, projectNames: seed.projectNames.slice(1) };
    expect((await roundTrip(fewer, 2)).projectNames).toEqual(fewer.projectNames);
  });

  it('refuses a list holding one name twice ignoring case -- the lower(name) index', async () => {
    const bad = {
      ...seedState(),
      projectNames: [
        { id: 'a', name: 'Upload Hub' },
        { id: 'b', name: 'UPLOAD HUB' },
      ],
    };
    await expect(store(bad)).rejects.toThrow(/project_name_name_lower_key/);
  });
});

// ---------------------------------------------------------------------------
// THE PLAN LINKS (schema v15) -- snapshot content, so the write reproduces the
// array and drops a removed link; and a link goes with its project.
// ---------------------------------------------------------------------------
describe('tagRules', () => {
  const rules = [
    { tag: 'PMO/SM', projectName: null },
    { tag: 'Alpha', projectName: 'Lumen' },
  ];

  // Each test here writes Monitor rows, which a plain save leaves behind; put the
  // seed's back so the rest of the file starts where it expects.
  afterEach(async () => {
    await storeFull(seedState());
  });

  it('round-trips the rules in array order, null included, through a full copy', async () => {
    const seed = seedState();
    expect((await roundTripFull({ ...seed, tagRules: rules })).tagRules).toEqual(rules);
  });

  it('clears a removed rule on the next full copy', async () => {
    const seed = seedState();
    await storeFull({ ...seed, tagRules: rules });
    expect((await roundTripFull({ ...seed, tagRules: rules.slice(1) }, 2)).tagRules).toEqual(
      rules.slice(1),
    );
  });

  it('is left alone by a plain save, whatever the saved copy says (A3)', async () => {
    const seed = seedState();
    await storeFull({ ...seed, tagRules: rules });
    expect((await roundTrip({ ...seed, tagRules: [] }, 2)).tagRules).toEqual(rules);
  });

  it('refuses the same tag twice -- the primary key', async () => {
    await expect(storeFull({ ...seedState(), tagRules: [rules[0]!, rules[0]!] })).rejects.toThrow(
      /devops_tag_rule_pkey/,
    );
  });
});

describe('planLinks', () => {
  const links = (projects: { id: string }[]) => [
    { projectId: projects[1]!.id, planId: 'plan-z' },
    { projectId: projects[0]!.id, planId: 'plan-a' },
    { projectId: projects[0]!.id, planId: 'plan-z' },
  ];

  it('round-trips the links in array order, not sorted', async () => {
    const seed = seedState();
    const planLinks = links(seed.projects);
    expect((await roundTrip({ ...seed, planLinks })).planLinks).toEqual(planLinks);
  });

  it('clears a removed link on the next whole-snapshot write (CLEAR_ORDER)', async () => {
    const seed = seedState();
    const planLinks = links(seed.projects);
    await store({ ...seed, planLinks });
    expect((await roundTrip({ ...seed, planLinks: planLinks.slice(1) }, 2)).planLinks).toEqual(
      planLinks.slice(1),
    );
  });

  it('refuses a link to a project that is not there -- the foreign key', async () => {
    await expect(
      store({ ...seedState(), planLinks: [{ projectId: 'ghost', planId: 'p' }] }),
    ).rejects.toThrow(/foreign key/i);
  });

  it('refuses the same pair twice -- the primary key', async () => {
    const seed = seedState();
    const l = { projectId: seed.projects[0]!.id, planId: 'p' };
    await expect(store({ ...seed, planLinks: [l, l] })).rejects.toThrow(/plan_link_pkey/);
  });

  it('leaves source_import alone: a whole-snapshot write does not erase an import', async () => {
    await db.query(
      `INSERT INTO source_import (id, kind, imported_at, imported_by, source_label, payload_hash, payload)
       VALUES ('keep', 'plan', '2026-12-17T10:00:00.000Z', NULL, 'f.html', 'h-keep', '{}'::jsonb)`,
    );
    await store(seedState());
    expect(await db.query('SELECT id FROM source_import')).toEqual([{ id: 'keep' }]);
    await db.query("DELETE FROM source_import WHERE id = 'keep'");
  });
});

describe('deliveryConfig and burnArchive (schema v16)', () => {
  const archive = [{ projectName: 'Lumen' }, { projectName: 'Alpha' }];

  afterEach(async () => {
    await storeFull(seedState());
  });

  it('round-trips the factor through a full copy', async () => {
    const seed = seedState();
    const after = await roundTripFull({ ...seed, deliveryConfig: { mdPerSp: 0.8 } });
    expect(after.deliveryConfig).toEqual({ mdPerSp: 0.8 });
  });

  it('round-trips the archive in array order and clears a removed entry on a full copy', async () => {
    const seed = seedState();
    expect((await roundTripFull({ ...seed, burnArchive: archive })).burnArchive).toEqual(archive);
    expect(
      (await roundTripFull({ ...seed, burnArchive: archive.slice(1) }, 2)).burnArchive,
    ).toEqual(archive.slice(1));
  });

  it('keeps both on a plain save, whatever the saved copy says (A3)', async () => {
    const seed = seedState();
    await storeFull({ ...seed, deliveryConfig: { mdPerSp: 0.8 }, burnArchive: archive });
    const after = await roundTrip({ ...seed, deliveryConfig: { mdPerSp: 1 }, burnArchive: [] }, 2);
    expect(after.deliveryConfig).toEqual({ mdPerSp: 0.8 });
    expect(after.burnArchive).toEqual(archive);
  });

  it('still has a factor after a plain save into an empty table', async () => {
    await db.query('DELETE FROM delivery_config');
    expect((await roundTrip(seedState(), 2)).deliveryConfig).toEqual({ mdPerSp: 1 });
  });

  it('refuses the same name twice -- the primary key', async () => {
    await expect(
      storeFull({ ...seedState(), burnArchive: [archive[0]!, archive[0]!] }),
    ).rejects.toThrow(/burn_archive_pkey/);
  });

  it('refuses a factor of 0 -- the CHECK', async () => {
    await expect(storeFull({ ...seedState(), deliveryConfig: { mdPerSp: 0 } })).rejects.toThrow(
      /delivery_config/,
    );
  });
});
