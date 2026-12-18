// One rule, written three times, pinned here.
//
// `resource_quarter` was backfilled by db/migrations/0003_resource_quarter.sql for
// every database that already held a snapshot, by `migrateV9toV10` in
// src/state/migrations.ts for an imported JSON export, and derived in
// db/sqliteSource.ts for the pre-Postgres file. The rule all three implement:
//
//   every quarter a resource has at least one allocation in, plus
//   `meta.period_label` for a resource with no allocations at all.
//
// Three implementations of one sentence is three chances to disagree, and the
// disagreement is not loud: a resource who is on the roster after a migration and
// missing after an import renders an empty capacity grid in one quarter, which
// looks like data that was never entered. So this file runs the SQL over a v9
// fixture built BY HAND, asserts the rows, and then runs `migrate()` over the
// same fixture and asserts the two agree as an ordered list. Without that last
// assertion this repo has three copies of two rules.
//
// The third copy -- the derived table in db/sqliteSource.ts -- is pinned against
// the same fixture at the bottom, over a THROWAWAY SQLite file rather than the
// real data/cockpit.db. `npm run check:fidelity` also checks it, cell by cell,
// against the write path, but that command needs a gitignored file and therefore
// runs on one machine and never in CI.
//
// THE FIXTURE IS NOT db/seed.sql. The seed carries `resource_quarter` rows now, so
// it does not load into a pre-0003 schema at all -- and a fixture that big would
// bury the three cases that actually matter: a resource in one quarter, a resource
// spanning three quarters ACROSS A YEAR BOUNDARY, and a resource with no
// allocations at all.

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { applyMigrations, connect, migrationFiles, type PgDatabase } from './pg.ts';
import { openSqliteSource } from './sqliteSource.ts';
import { migrate } from '../src/state/migrations';
import type { ResourceQuarter } from '../src/domain/types';

// ---------------------------------------------------------------------------
// The fixture, once. Both sides of the comparison are built from these.
// ---------------------------------------------------------------------------

const SKILL_PROFILE = { id: 'sp-1', name: 'Data Eng', premiumFlex: false, order: 0 };

/**
 * DELIBERATELY NOT IN ID ORDER. `seq` is the AppState array position, and the
 * emitted `seq` has to follow it rather than the primary key -- so a fixture whose
 * ids and positions agree would pass with the ORDER BY on either column.
 */
const RESOURCES = [
  { id: 'r-2', name: 'Two', area: 'Delivery', skillProfileId: 'sp-1', order: 0 },
  { id: 'r-1', name: 'One', area: 'Delivery', skillProfileId: 'sp-1', order: 1 },
  { id: 'r-0', name: 'Zero', area: 'Platform', skillProfileId: 'sp-1', order: 2 },
];

/**
 * Three cases in four cells:
 *
 *   * `r-1` spans Q3.26, Q4.26 and Q1.27, and its cells are listed OUT of
 *     chronological order -- both copies have to sort by the quarter's first
 *     month, because 'Q1.27' sorts BEFORE 'Q3.26' lexically and a quarter_key
 *     sort would put next year's quarter first;
 *   * `r-2` is in one quarter, and not the earliest one in the fixture;
 *   * `r-0` has no cells at all, so only `meta.period_label` keeps it visible.
 */
const ALLOCATIONS = [
  { resourceId: 'r-1', weekKey: '2026-11-W2', fte: 1 },
  { resourceId: 'r-1', weekKey: '2026-07-W1', fte: 0.5 },
  { resourceId: 'r-1', weekKey: '2027-02-W4', fte: 1 },
  { resourceId: 'r-2', weekKey: '2026-09-W3', fte: 1 },
];

const PERIOD = { label: 'Q3.26', months: ['2026-07', '2026-08', '2026-09'] };

/** In `seq` order 0..4. */
const EXPECTED: ResourceQuarter[] = [
  { resourceId: 'r-2', quarterKey: 'Q3.26' },
  { resourceId: 'r-1', quarterKey: 'Q3.26' },
  { resourceId: 'r-1', quarterKey: 'Q4.26' },
  { resourceId: 'r-1', quarterKey: 'Q1.27' },
  { resourceId: 'r-0', quarterKey: 'Q3.26' },
];

// ---------------------------------------------------------------------------
// Applying migrations one at a time
// ---------------------------------------------------------------------------

/**
 * Run one migration by id, as a script.
 *
 * NOT through `applyMigrations`, which applies the whole directory: the point of
 * this file is to be holding a PRE-0003 database when the fixture goes in, and
 * `schema_migrations` bookkeeping is db/schemaParity.test.ts's subject rather than
 * this one's.
 */
async function applyOne(db: PgDatabase, id: string): Promise<void> {
  const found = migrationFiles().find((m) => m.id === id);
  if (!found) throw new Error(`no migration ${id} -- has it been renamed?`);
  await db.script(readFileSync(found.file, 'utf8'));
}

const MIGRATION_0003 = '0003_resource_quarter';

/** A database on the v9 schema: everything up to but NOT including 0003. */
async function v9Schema(): Promise<PgDatabase> {
  const db = await connect();
  await applyOne(db, '0001_initial_schema');
  await applyOne(db, '0002_reject_nan_and_infinity');
  return db;
}

/** The fixture above, as the rows a v9 store would hold. */
async function insertFixture(db: PgDatabase): Promise<void> {
  await db.query(
    `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
     VALUES (1, 9, 'test', '2026-07-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z', $1, 9)`,
    [PERIOD.label],
  );
  for (const [seq, monthKey] of PERIOD.months.entries()) {
    await db.query('INSERT INTO period_month (seq, month_key) VALUES ($1, $2)', [seq, monthKey]);
  }
  await db.query(
    'INSERT INTO skill_profile (id, seq, name, premium_flex, ord) VALUES ($1, 0, $2, $3, 0)',
    [SKILL_PROFILE.id, SKILL_PROFILE.name, SKILL_PROFILE.premiumFlex],
  );
  for (const [seq, r] of RESOURCES.entries()) {
    await db.query(
      'INSERT INTO resource (id, seq, name, area, skill_profile_id, ord) VALUES ($1, $2, $3, $4, $5, $6)',
      [r.id, seq, r.name, r.area, r.skillProfileId, r.order],
    );
  }
  for (const [seq, a] of ALLOCATIONS.entries()) {
    await db.query(
      'INSERT INTO allocation (resource_id, week_key, fte, seq) VALUES ($1, $2, $3, $4)',
      [a.resourceId, a.weekKey, a.fte, seq],
    );
  }
}

interface MembershipRow {
  resource_id: string;
  quarter_key: string;
  seq: number;
}

/** What the store holds, in the order `assembleSnapshot` reads it. */
const membership = (db: PgDatabase): Promise<MembershipRow[]> =>
  db.query<MembershipRow>('SELECT * FROM resource_quarter ORDER BY seq');

// ---------------------------------------------------------------------------
// The SQL copy
// ---------------------------------------------------------------------------

describe('0003 backfills the roster it added', () => {
  it('gives every resource the quarters its cells are in, and the period label when it has none', async () => {
    const db = await v9Schema();
    try {
      await insertFixture(db);
      await applyOne(db, MIGRATION_0003);

      expect(await membership(db)).toEqual([
        { resource_id: 'r-2', quarter_key: 'Q3.26', seq: 0 },
        { resource_id: 'r-1', quarter_key: 'Q3.26', seq: 1 },
        { resource_id: 'r-1', quarter_key: 'Q4.26', seq: 2 },
        { resource_id: 'r-1', quarter_key: 'Q1.27', seq: 3 },
        { resource_id: 'r-0', quarter_key: 'Q3.26', seq: 4 },
      ]);
    } finally {
      await db.close();
    }
  });

  it('numbers seq 0..n-1 with no gaps, because it is the AppState array index', async () => {
    // `writeSnapshot` re-assigns `seq` from the array position, and
    // `assembleSnapshot` reads ORDER BY seq -- so a gap here is not a cosmetic
    // renumbering on the next write, it shifts every row past it and
    // scripts/live-store.mjs's compareRows reports the whole tail as different.
    const db = await v9Schema();
    try {
      await insertFixture(db);
      await applyOne(db, MIGRATION_0003);

      const rows = await membership(db);
      expect(rows.map((r) => r.seq)).toEqual([...rows.keys()]);
    } finally {
      await db.close();
    }
  });

  it('is a no-op on a fresh database', async () => {
    // The whole chain, in order, against a database with no `resource` rows --
    // which is every new deployment and every test store. Each statement in the
    // backfill selects nothing, and db/seed.sql supplies its own membership rows.
    const db = await connect();
    try {
      expect(await applyMigrations(db)).toContain(MIGRATION_0003);
      expect(await membership(db)).toEqual([]);
    } finally {
      await db.close();
    }
  });
});

// ---------------------------------------------------------------------------
// The SQL copy against the TypeScript copy
// ---------------------------------------------------------------------------

/** The same fixture as a v9 `AppState` -- the shape a pre-0003 JSON export has. */
function v9Payload(): Record<string, unknown> {
  return {
    schemaVersion: 9,
    period: { label: PERIOD.label, months: [...PERIOD.months] },
    estimateMonths: [...PERIOD.months],
    meta: {
      appName: 'test',
      createdAt: '2026-07-01T00:00:00.000Z',
      updatedAt: '2026-07-01T00:00:00.000Z',
    },
    skillProfiles: [SKILL_PROFILE],
    resources: RESOURCES,
    allocations: ALLOCATIONS,
    projects: [],
    estimateRows: [],
    estimates: [],
    sows: [],
    businessDayOverrides: [],
    rateConfig: {
      currency: 'EUR',
      baselineThresholdMD: 420,
      baselineRate: 833,
      flexSimpleRate: 520,
      flexPremiumRate: 1120,
      newFlexSimpleRate: 395,
      newFlexPremiumRate: 840,
    },
  };
}

describe('the SQL backfill and migrateV9toV10 are the same rule', () => {
  it('emits the same membership, in the same order, from the same fixture', async () => {
    const result = migrate(v9Payload());
    expect(result.errors ?? []).toEqual([]);
    expect(result.ok).toBe(true);

    const db = await v9Schema();
    let fromSql: MembershipRow[];
    try {
      await insertFixture(db);
      await applyOne(db, MIGRATION_0003);
      fromSql = await membership(db);
    } finally {
      await db.close();
    }

    // AS AN ORDERED LIST, not as a set. `seq` is the AppState array index and
    // float addition is not associative, so two orders of the same rows are two
    // different snapshots (db/snapshot.ts's header owns that argument).
    const asAppState: ResourceQuarter[] = fromSql.map((r) => ({
      resourceId: r.resource_id,
      quarterKey: r.quarter_key,
    }));
    expect(result.data?.resourceQuarters).toEqual(asAppState);

    // Both against the figure written out by hand, so a shared mistake in the two
    // implementations still fails rather than agreeing with itself.
    expect(asAppState).toEqual(EXPECTED);
  });

  it('does not touch a payload that already carries resourceQuarters', async () => {
    // The import path runs the chain on whatever it is given, and a v9 file that
    // somehow already holds membership rows must not have them re-derived: the
    // rule reads the CELLS, which cannot express "on the roster at 0 FTE". Same
    // property the SQL gets from running exactly once per database.
    const already = [{ resourceId: 'r-0', quarterKey: 'Q4.26' }];
    const result = migrate({ ...v9Payload(), resourceQuarters: already });
    expect(result.ok).toBe(true);
    expect(result.data?.resourceQuarters).toEqual(already);
  });
});

// ---------------------------------------------------------------------------
// The third copy: the derived table over the pre-Postgres file
// ---------------------------------------------------------------------------

describe('db/sqliteSource.ts derives the same rule in SQLite dialect', () => {
  it('emits the same ordered list from the same fixture', async () => {
    // The pre-Postgres file has no `resource_quarter` table, so db/sqliteSource.ts
    // DERIVES it -- which is the copy `npm run push:live` reads when it moves the
    // real dataset, and the one that cannot be checked in CI from data/cockpit.db
    // because that file is gitignored. This builds a throwaway SQLite store with
    // the four tables the derivation reads, in the shape the old file had them,
    // and asserts it emits the same ordered list.
    const file = join(mkdtempSync(join(tmpdir(), 'ufrm-sqlite-')), 'fixture.db');
    const write = new DatabaseSync(file);
    try {
      write.exec(
        `CREATE TABLE meta (id integer PRIMARY KEY, schema_version integer NOT NULL,
           app_name text NOT NULL, created_at text NOT NULL, updated_at text NOT NULL,
           period_label text NOT NULL, revision integer NOT NULL);
         CREATE TABLE period_month (seq integer PRIMARY KEY, month_key text NOT NULL);
         CREATE TABLE resource (id text PRIMARY KEY, seq integer NOT NULL, name text NOT NULL,
           area text NOT NULL, skill_profile_id text NOT NULL, ord integer NOT NULL);
         CREATE TABLE allocation (resource_id text NOT NULL, week_key text NOT NULL,
           fte real NOT NULL, seq integer NOT NULL, PRIMARY KEY (resource_id, week_key))`,
      );
      write
        .prepare(
          `INSERT INTO meta VALUES (1, 9, 'test', '2026-07-01T00:00:00.000Z',
             '2026-07-01T00:00:00.000Z', ?, 9)`,
        )
        .run(PERIOD.label);
      for (const [seq, monthKey] of PERIOD.months.entries()) {
        write.prepare('INSERT INTO period_month VALUES (?, ?)').run(seq, monthKey);
      }
      for (const [seq, r] of RESOURCES.entries()) {
        write
          .prepare('INSERT INTO resource VALUES (?, ?, ?, ?, ?, ?)')
          .run(r.id, seq, r.name, r.area, r.skillProfileId, r.order);
      }
      for (const [seq, a] of ALLOCATIONS.entries()) {
        write
          .prepare('INSERT INTO allocation VALUES (?, ?, ?, ?)')
          .run(a.resourceId, a.weekKey, a.fte, seq);
      }
    } finally {
      write.close();
    }

    const source = openSqliteSource(file);
    try {
      // The statement db/snapshot.ts's READ_STATEMENTS sends, byte for byte.
      const rows = await source.query<MembershipRow>('SELECT * FROM resource_quarter ORDER BY seq');
      expect(rows).toEqual([
        { resource_id: 'r-2', quarter_key: 'Q3.26', seq: 0 },
        { resource_id: 'r-1', quarter_key: 'Q3.26', seq: 1 },
        { resource_id: 'r-1', quarter_key: 'Q4.26', seq: 2 },
        { resource_id: 'r-1', quarter_key: 'Q1.27', seq: 3 },
        { resource_id: 'r-0', quarter_key: 'Q3.26', seq: 4 },
      ]);
      // CATALOGUE ORDER, because scripts/live-store.mjs compares the two stores'
      // rows and the Postgres side has resource_id, quarter_key, seq.
      expect(Object.keys(rows[0] ?? {})).toEqual(['resource_id', 'quarter_key', 'seq']);
      // Presented alongside the file's own tables, alphabetically -- with
      // `project_name` (v14), `plan_link` and `devops_tag_rule` (v15), `burn_archive` and `delivery_config` (v16), which the source presents.
      expect(source.tableNames()).toEqual([
        'allocation',
        'burn_archive',
        'delivery_config',
        'devops_tag_rule',
        'meta',
        'period_month',
        'plan_link',
        'project_name',
        'resource',
        'resource_quarter',
      ]);
      // Anything else naming it is refused rather than answered with the whole
      // set: a filtered read of a table that is not there would come back looking
      // like an answer, and a wrong row count on this path is a wrong push.
      //
      // SYNCHRONOUSLY, not as a rejected promise, and the assertion says so on
      // purpose -- `query` reads the file inside the call and only wraps the
      // result in `Promise.resolve`, exactly as its parameterless guard does. An
      // `await expect(...).rejects` here would throw before `expect` saw it.
      expect(() => source.query('SELECT count(*) FROM resource_quarter')).toThrow(
        /DERIVED here, not stored/,
      );
    } finally {
      source.close();
    }
  });
});
