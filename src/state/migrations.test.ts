import { describe, expect, it } from 'vitest';
import { APP_NAME } from '@/domain/period';
import type { AppState } from '@/domain/types';
import { CURRENT_SCHEMA_VERSION, migrate } from './migrations';
import { seedState } from './seed';

/** A plain-object clone of a valid seed (as if freshly JSON-parsed). */
const rawSeed = (): Record<string, unknown> =>
  JSON.parse(JSON.stringify(seedState())) as Record<string, unknown>;

/**
 * A genuine CURRENT-version payload: the seed run through `migrate` once, then
 * JSON round-tripped so it is indistinguishable from a v9 file on disk.
 * (`seedState()` itself still declares schemaVersion 4.)
 */
const rawCurrent = (): Record<string, unknown> => {
  const result = migrate(rawSeed());
  if (!result.ok || !result.data) throw new Error(`seed did not migrate: ${result.errors?.join()}`);
  return JSON.parse(JSON.stringify(result.data)) as Record<string, unknown>;
};

describe('migrate', () => {
  it('backfills meta when it is absent', () => {
    const raw = rawSeed();
    delete raw.meta;

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.meta.appName).toBe(APP_NAME);
    expect(typeof result.data!.meta.createdAt).toBe('string');
    expect(typeof result.data!.meta.updatedAt).toBe('string');
  });

  // Derived from CURRENT_SCHEMA_VERSION rather than written as a literal: the
  // literal had to be edited by hand on every bump, and an un-edited one turns
  // this test into an assertion that the CURRENT version is rejected.
  it('rejects a future schemaVersion (CURRENT + 1)', () => {
    const raw = rawSeed();
    raw.schemaVersion = CURRENT_SCHEMA_VERSION + 1;

    const result = migrate(raw);

    expect(result.ok).toBe(false);
    expect(result.data).toBeUndefined();
    expect(result.errors && result.errors.length).toBeGreaterThan(0);
  });

  it('migrates a v8 object (no newFlex rates) to v9 by reading the card, not a literal', () => {
    const raw = rawSeed();
    raw.schemaVersion = 8;
    const rate = raw.rateConfig as Record<string, unknown>;
    // Values that are on NO card anywhere — not the seed's, not the live one's,
    // not the literals this step used to write. So the assertions below can only
    // pass by the migration having actually read this snapshot's own pair.
    rate.flexSimpleRate = 777;
    rate.flexPremiumRate = 999;
    delete rate.newFlexSimpleRate;
    delete rate.newFlexPremiumRate;

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    // The IDENTITY, which is the whole point: v8 had one flex pair and every
    // flex cell billed it, so carrying it forward prices the migrated snapshot
    // exactly as v8 priced it. The backfill used to write a fixed pair here, and
    // any post-cutoff project in the snapshot silently repriced on import.
    expect(result.data!.rateConfig.newFlexSimpleRate).toBe(777);
    expect(result.data!.rateConfig.newFlexPremiumRate).toBe(999);
    // Legacy flex rates are left untouched — asserted against what went IN
    // rather than against a literal. It used to read `.toBe(520)` / `.toBe(1120)`,
    // which passed for the wrong reason: those were the seed's values, so the
    // test could not tell "the migration left them alone" from "the migration
    // set them to the numbers the seed happens to use". Scrubbing the seed's
    // rate card on 2026-09-11 is what exposed it.
    expect(result.data!.rateConfig.flexSimpleRate).toBe(rate.flexSimpleRate);
    expect(result.data!.rateConfig.flexPremiumRate).toBe(rate.flexPremiumRate);
  });

  it('leaves an existing newFlex pair alone rather than overwriting it from the legacy one', () => {
    const raw = rawSeed();
    raw.schemaVersion = 8;
    const rate = raw.rateConfig as Record<string, unknown>;
    rate.flexSimpleRate = 777;
    rate.newFlexSimpleRate = 111; // already split — the migration has no business here

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.rateConfig.newFlexSimpleRate).toBe(111);
  });

  it('refuses a v8 card with no flex pair to read, instead of inventing one', () => {
    const raw = rawSeed();
    raw.schemaVersion = 8;
    const rate = raw.rateConfig as Record<string, unknown>;
    delete rate.flexSimpleRate;
    delete rate.newFlexSimpleRate;

    const result = migrate(raw);

    // Both fields are named, and that is the honest report: a card with no flex
    // pair has nothing to read forward. The literal backfill made this snapshot
    // import CLEAN, on a number its owner never set.
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('rateConfig.flexSimpleRate must be a finite number');
    expect(result.errors).toContain('rateConfig.newFlexSimpleRate must be a finite number');
  });

  it('migrates a v9 object (no resourceQuarters) to v10, backfilling from the cells', () => {
    const raw = rawSeed();
    raw.schemaVersion = 9;
    delete raw.resourceQuarters;
    raw.period = { label: 'Q3.26', months: ['2026-07', '2026-08', '2026-09'] };
    raw.resources = [
      // Deliberately NOT in id order: the emitted array must follow `resources`,
      // because that order is the `seq` the database stores for it.
      { id: 'r-2', name: 'second', area: 'Delivery', skillProfileId: 'sk-01', order: 0 },
      { id: 'r-1', name: 'spans-three', area: 'Platform', skillProfileId: 'sk-01', order: 1 },
      { id: 'r-0', name: 'no-cells', area: 'Platform', skillProfileId: 'sk-01', order: 2 },
    ];
    raw.allocations = [
      // Q4 first, then Q3, then Q1 of the NEXT year — so a lexical sort of the
      // quarter keys would put 'Q1.27' first and prove itself wrong.
      { resourceId: 'r-1', weekKey: '2026-11-W2', fte: 1 },
      { resourceId: 'r-1', weekKey: '2026-07-W1', fte: 0.5 },
      { resourceId: 'r-1', weekKey: '2027-02-W4', fte: 0.5 },
      { resourceId: 'r-2', weekKey: '2026-09-W3', fte: 1 },
    ];

    const result = migrate(raw);

    expect(result.ok, result.errors?.join()).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.data!.resourceQuarters).toEqual([
      { resourceId: 'r-2', quarterKey: 'Q3.26' },
      { resourceId: 'r-1', quarterKey: 'Q3.26' },
      { resourceId: 'r-1', quarterKey: 'Q4.26' },
      { resourceId: 'r-1', quarterKey: 'Q1.27' },
      // No cells at all, so `period.label` — the clause that keeps a resource
      // visible before the migration visible after it.
      { resourceId: 'r-0', quarterKey: 'Q3.26' },
    ]);
  });

  it('leaves an existing resourceQuarters alone, and drops unparseable week keys', () => {
    const raw = rawSeed();
    raw.schemaVersion = 9;
    raw.resourceQuarters = [{ resourceId: 'res-01', quarterKey: 'Q4.99' }];
    expect(migrate(raw).data!.resourceQuarters).toEqual([
      { resourceId: 'res-01', quarterKey: 'Q4.99' },
    ]);

    const junk = rawSeed();
    junk.schemaVersion = 9;
    delete junk.resourceQuarters;
    junk.period = { label: 'Q3.26', months: ['2026-07', '2026-08', '2026-09'] };
    junk.resources = [
      { id: 'r-1', name: 'x', area: 'Delivery', skillProfileId: 'sk-01', order: 0 },
    ];
    junk.allocations = [
      { resourceId: 'r-1', weekKey: 'not-a-week', fte: 1 },
      { resourceId: 'r-1', weekKey: '', fte: 1 },
    ];
    // Every cell is unparseable, so the resource reads as having none and falls
    // back to period.label rather than producing a `QNaN.__` membership.
    expect(migrate(junk).data!.resourceQuarters).toEqual([
      { resourceId: 'r-1', quarterKey: 'Q3.26' },
    ]);
  });

  it('migrates a v1 object (priced/status/sowCode + no estimateMonths) to current schema', () => {
    const raw = rawSeed();
    raw.schemaVersion = 1;
    // v1 predates estimateMonths — it must be backfilled from period.months.
    delete raw.estimateMonths;
    // Rewrite projects into the legacy v1 shape (priced boolean + status enum + sowCode).
    raw.projects = (raw.projects as Array<Record<string, unknown>>).map((p, i) => {
      const legacy: Record<string, unknown> = { ...p };
      // Strip every post-v1 project field.
      delete legacy.pricing;
      delete legacy.clientEstimate;
      delete legacy.woByQuarter;
      delete legacy.descoped;
      delete legacy.estimateMonths; // v5 field
      delete legacy.fundingSplit; // v5 field
      if (i === 0) {
        legacy.priced = true;
        legacy.status = 'In Progress'; // => 'Priced'
        legacy.sowCode = 'SOW-B2';
      } else if (i === 1) {
        legacy.priced = true;
        legacy.status = 'Removed'; // => 'Descoped'
        legacy.sowCode = 'SOW-B2';
      } else {
        legacy.priced = false;
        legacy.status = 'Planned'; // => 'New'
        legacy.sowCode = null;
      }
      return legacy;
    });
    // v1 estimate rows predate rateOverride — strip it so the backfill is exercised.
    raw.estimateRows = (raw.estimateRows as Array<Record<string, unknown>>).map((r) => {
      const legacy = { ...r };
      delete legacy.rateOverride;
      return legacy;
    });

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.data!.estimateMonths).toEqual(result.data!.period.months);

    const projects = result.data!.projects;
    // 'Priced' + sowCode => contracted for every quarter of the horizon (Q3-only => Q3.26).
    expect(projects[0].descoped).toBe(false);
    expect(projects[0].woByQuarter).toEqual({ 'Q3.26': 'SOW-B2' });
    // 'Removed'/'Descoped' => descoped, never contracted.
    expect(projects[1].descoped).toBe(true);
    expect(projects[1].woByQuarter).toEqual({});
    // 'New' => pipeline (no WO), not descoped.
    expect(projects[2].descoped).toBe(false);
    expect(projects[2].woByQuarter).toEqual({});

    for (const p of projects) {
      expect(p.clientEstimate).toBeNull();
      expect('priced' in p).toBe(false);
      expect('status' in p).toBe(false);
      expect('pricing' in p).toBe(false);
      expect('sowCode' in p).toBe(false);
    }
    // Every estimate row got rateOverride backfilled to null.
    expect(result.data!.estimateRows.every((r) => r.rateOverride === null)).toBe(true);
    // v5 backfill: per-project horizon = the (Q3) global horizon, split = null.
    for (const p of projects) {
      expect(p.estimateMonths).toEqual(result.data!.period.months);
      expect(p.fundingSplit).toBeNull();
    }
  });

  it('migrates a v4 object (no per-project estimateMonths/fundingSplit) to v5', () => {
    const raw = rawSeed();
    raw.schemaVersion = 4;
    raw.projects = (raw.projects as Array<Record<string, unknown>>).map((p) => {
      const legacy = { ...p };
      delete legacy.estimateMonths;
      delete legacy.fundingSplit;
      return legacy;
    });

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    for (const p of result.data!.projects) {
      // Backfilled from the global horizon at migration time.
      expect(p.estimateMonths).toEqual(result.data!.estimateMonths);
      expect(p.fundingSplit).toBeNull();
    }
  });

  it('migrates a v5 object (no per-project createdAt) to v6, backfilling by order', () => {
    const raw = rawSeed();
    raw.schemaVersion = 5;
    raw.projects = (raw.projects as Array<Record<string, unknown>>).map((p) => {
      const legacy = { ...p };
      delete legacy.createdAt;
      return legacy;
    });

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const projects = result.data!.projects;
    expect(projects.every((p) => typeof p.createdAt === 'string')).toBe(true);
    // Higher order => later createdAt, so newest-first ordering is preserved.
    const byOrder = [...projects].sort((a, b) => a.order - b.order);
    for (let i = 1; i < byOrder.length; i++) {
      expect(Date.parse(byOrder[i].createdAt)).toBeGreaterThanOrEqual(
        Date.parse(byOrder[i - 1].createdAt),
      );
    }
  });

  it('migrates a v6 object (no creditWo) to v7, backfilling creditWo=null', () => {
    const raw = rawSeed();
    raw.schemaVersion = 6;
    raw.projects = (raw.projects as Array<Record<string, unknown>>).map((p) => {
      const legacy = { ...p };
      delete legacy.creditWo;
      return legacy;
    });

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.data!.projects.every((p) => p.creditWo === null)).toBe(true);
  });

  it('migrates a v7 object (no description) to v8, backfilling description=""', () => {
    const raw = rawSeed();
    raw.schemaVersion = 7;
    raw.projects = (raw.projects as Array<Record<string, unknown>>).map((p) => {
      const legacy = { ...p };
      delete legacy.description;
      return legacy;
    });

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.data!.projects.every((p) => p.description === '')).toBe(true);
  });

  it('migrates a v10 object (no archived) to v11, backfilling archived=false', () => {
    // false and not true: every project in a pre-v11 snapshot was in the plan,
    // and this is the only backfill that leaves the figures the file already
    // showed untouched. It must also agree with
    // db/migrations/0004_project_archived.sql's `DEFAULT false`, which is the
    // backfill on the path the browser never runs.
    const raw = rawSeed();
    raw.schemaVersion = 10;
    raw.projects = (raw.projects as Array<Record<string, unknown>>).map((p) => {
      const legacy = { ...p };
      delete legacy.archived;
      return legacy;
    });

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.data!.projects.every((p) => p.archived === false)).toBe(true);
  });

  it('migrates a v11 object (no manualRank) to v12, backfilling null', () => {
    // null and not 0..n-1: "never placed by hand" is the truth about every
    // project in a pre-v12 file, and a numbered backfill would make the page
    // open on Manual sorted by an accident of array order.
    // db/migrations/0005_project_manual_rank.sql leaves the same NULL.
    const raw = rawSeed();
    raw.schemaVersion = 11;
    raw.projects = (raw.projects as Array<Record<string, unknown>>).map((p) => {
      const legacy = { ...p };
      delete legacy.manualRank;
      return legacy;
    });

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.data!.projects.every((p) => p.manualRank === null)).toBe(true);
  });

  it('migrates a v12 object (no WO owner or term) to v13, leaving them absent', () => {
    // Absent, not null: "not stated" is the truth about every WO in a pre-v13
    // file, it reads as OPEN, and it is the shape the store itself exports.
    // db/migrations/0006_sow_owner_term.sql leaves the same NULL.
    const raw = rawSeed();
    raw.schemaVersion = 12;
    raw.sows = (raw.sows as Array<Record<string, unknown>>).map((w) => {
      const legacy = { ...w };
      delete legacy.owner;
      delete legacy.startDate;
      delete legacy.endDate;
      return legacy;
    });

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    for (const w of result.data!.sows) {
      expect(w.owner ?? null).toBeNull();
      expect(w.startDate ?? null).toBeNull();
      expect(w.endDate ?? null).toBeNull();
    }
  });

  it('refuses an imported file whose WO term runs backwards', () => {
    const raw = rawSeed();
    Object.assign((raw.sows as Array<Record<string, unknown>>)[0], {
      startDate: '2026-06-01',
      endDate: '2026-01-01',
    });
    const result = migrate(raw);
    expect(result.ok).toBe(false);
    expect(result.errors).toContain('sows[0].endDate must not be before startDate');
  });

  it('keeps a rank that is already set', () => {
    const raw = rawSeed();
    (raw.projects as Array<Record<string, unknown>>)[2].manualRank = 0;
    const result = migrate(raw);
    expect(result.ok).toBe(true);
    expect(result.data!.projects[2].manualRank).toBe(0);
  });

  it('leaves an archived project archived when the field is already set', () => {
    // Idempotence with a value, not just with a shape: a v11 file re-imported
    // must not be un-shelved by a step that only checks for absence.
    const raw = rawSeed();
    (raw.projects as Array<Record<string, unknown>>)[0].archived = true;

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.projects[0].archived).toBe(true);
    expect(result.data!.projects.slice(1).every((p) => p.archived === false)).toBe(true);
  });

  it('rejects a missing schemaVersion', () => {
    const raw = rawSeed();
    delete raw.schemaVersion;

    const result = migrate(raw);

    expect(result.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// IDEMPOTENCY AT THE CURRENT VERSION.
//
// `migrate` has NO version gate: the loop over MIGRATIONS runs all 8 steps on
// every payload, whatever its schemaVersion. That only works because each step
// independently no-ops on data that already carries its target fields — and
// nothing asserted it. These tests are the precondition for gating the chain in
// a later slice: gate it, and these must still pass unchanged.
// ---------------------------------------------------------------------------

/** A maximal v9 payload: every optional field POPULATED, not left at its default. */
function maximalCurrent(): Record<string, unknown> {
  const raw = rawCurrent();
  const projects = raw.projects as Array<Record<string, unknown>>;
  // Synthetic values only — no client data.
  projects[0].fundingSplit = { secondarySource: 'D&A', secondaryPct: 35 };
  projects[0].clientEstimate = 250_000;
  projects[0].description = 'a description that must survive the chain';
  projects[1].descoped = true;
  projects[1].clientEstimate = 40_000;
  projects[1].creditWo = 'SOW-B2';
  projects[3].archived = true; // shelved, and it must survive the chain
  projects[2].createdAt = '2026-09-15T08:30:00.000Z'; // post rate-cutoff
  projects[2].woByQuarter = { 'Q3.26': 'SOW-A1', 'Q4.26': 'SOW-B2' };
  projects[2].estimateMonths = ['2026-07', '2026-08', '2026-09', '2026-10'];
  (raw.estimateMonths as string[]).push('2026-10');
  (raw.sows as Array<Record<string, unknown>>)[0].overrideValue = 512_000;
  (raw.sows as Array<Record<string, unknown>>)[0].label = 'Work Order 5';
  (raw.estimateRows as Array<Record<string, unknown>>)[0].rateOverride = 950;
  return raw;
}

describe('migrate — idempotency on a CURRENT-version (v9) payload', () => {
  it('a v9 payload round-trips deep-equal, meta included', () => {
    const before = rawCurrent();
    const snapshot = structuredClone(before);

    const result = migrate(before);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.data).toEqual(snapshot);
    // `migrate` does not stamp meta at all when meta is already present — the
    // store owns updatedAt. Pinned explicitly because it is easy to "helpfully"
    // add a timestamp during a refactor and silently dirty every import.
    expect(result.data!.meta).toEqual(snapshot.meta as AppState['meta']);
  });

  it('never mutates the input object', () => {
    const before = rawCurrent();
    const snapshot = structuredClone(before);

    migrate(before);

    expect(before).toEqual(snapshot);
  });

  it('a MAXIMAL v9 payload round-trips deep-equal (no step clobbers a set value)', () => {
    // The seed leaves every optional field at its default, so the seed alone
    // cannot prove the steps are non-destructive. This payload populates
    // fundingSplit, clientEstimate, creditWo, descoped, a multi-quarter
    // woByQuarter, a widened per-project horizon, a post-cutoff createdAt, a WO
    // override + label, and a row rateOverride.
    const before = maximalCurrent();
    const snapshot = structuredClone(before);

    const result = migrate(before);

    expect(result.ok).toBe(true);
    expect(result.data).toEqual(snapshot);
  });

  it('migrating twice equals migrating once (true idempotence)', () => {
    const once = migrate(maximalCurrent());
    expect(once.ok).toBe(true);
    const twice = migrate(JSON.parse(JSON.stringify(once.data)) as Record<string, unknown>);
    expect(twice.ok).toBe(true);
    expect(twice.data).toEqual(once.data);
  });

  it('a stray LEGACY field on a v9 payload is never acted on', () => {
    // The hazard the version gate removes: if v1->v2 re-derived `pricing` and
    // v3->v4 then re-derived `descoped`/`woByQuarter` from it, a v9 file
    // carrying junk would be silently rewritten. Since slice 3 no step runs at
    // all for a v9 payload, so the current fields simply stand.
    //
    // The legacy keys now pass THROUGH rather than being deleted — the ungated
    // chain used to strip them as a side effect. They are inert: nothing reads
    // them, and the SQLite store has no column for them, so they are dropped on
    // the next save.
    const before = rawCurrent();
    const expected = structuredClone(before);
    const projects = before.projects as Array<Record<string, unknown>>;
    projects[0].pricing = 'Descoped'; // would mean descoped: true, pre-v4
    projects[0].status = 'Removed';
    projects[0].priced = true;
    projects[1].sowCode = 'WOZZ'; // would mean "contract every quarter to WOZZ"

    const result = migrate(before);
    const expectedProjects = expected.projects as Array<Record<string, unknown>>;

    expect(result.ok).toBe(true);
    expect(result.data!.projects[0].descoped).toBe(false); // NOT flipped by 'Descoped'
    expect(result.data!.projects[1].woByQuarter).toEqual(expectedProjects[1].woByQuarter);
    // Every field the app actually reads is byte-for-byte what went in.
    const legacyKeys = new Set(['pricing', 'status', 'priced', 'sowCode']);
    expect(
      result.data!.projects.map((p) =>
        Object.fromEntries(Object.entries(p).filter(([key]) => !legacyKeys.has(key))),
      ),
    ).toEqual(expectedProjects);
  });

  it('runs NO step when the payload is already current', () => {
    // The gate itself. Before it, all eight steps ran on every payload and a v9
    // file survived only because each step happened to be defensive.
    const before = rawCurrent();
    const result = migrate(structuredClone(before));
    expect(result.ok).toBe(true);
    expect(result.data).toEqual(before);
  });

  it('every intermediate version also lands on the same v9 payload', () => {
    // A v9 payload relabelled as v1..v9 must migrate to the identical result:
    // the steps are driven by field presence, never by the declared version.
    const base = rawCurrent();
    const expected = migrate(structuredClone(base)).data;
    for (let version = 1; version <= CURRENT_SCHEMA_VERSION; version++) {
      const raw = structuredClone(base);
      raw.schemaVersion = version;
      const result = migrate(raw);
      expect(result.ok, `v${version} failed: ${result.errors?.join()}`).toBe(true);
      expect(result.data, `v${version} diverged`).toEqual(expected);
    }
  });
});

describe('migrate — Work Order terms exported as UTC-midnight timestamps (2026-11-25)', () => {
  // A tab that loaded the store while the server read dates as Date objects
  // exports them as timestamps; its file holds edits nobody could save.
  const withTerm = (startDate: unknown, endDate: unknown) => {
    const raw = rawCurrent();
    const sows = raw.sows as Array<Record<string, unknown>>;
    sows[0] = { ...sows[0], startDate, endDate };
    return raw;
  };

  it('repairs exactly the UTC-midnight form to its calendar date', () => {
    const result = migrate(withTerm('2026-01-05T00:00:00.000Z', '2026-03-31T00:00:00.000Z'));
    expect(result.ok, result.errors?.join()).toBe(true);
    expect(result.data!.sows[0]).toMatchObject({ startDate: '2026-01-05', endDate: '2026-03-31' });
  });

  it('leaves a plain calendar date as it is', () => {
    const result = migrate(withTerm('2026-01-05', '2026-03-31'));
    expect(result.data!.sows[0]).toMatchObject({ startDate: '2026-01-05', endDate: '2026-03-31' });
  });

  it('refuses every other timestamp rather than guess the day', () => {
    for (const ambiguous of [
      '2026-01-04T23:00:00.000Z', // a server in CET: which day was meant?
      '2026-01-05T00:00:00+01:00',
      '2026-01-05T00:00:00Z',
      '2026-01-05T12:00:00.000Z',
      'yesterday',
    ]) {
      const result = migrate(withTerm(ambiguous, null));
      expect(result.ok, ambiguous).toBe(false);
      expect(result.errors?.join(), ambiguous).toMatch(/sows\[0\]\.startDate/);
    }
  });
});

describe('v13 -> v14: the project-name list', () => {
  it('supplies an EMPTY list, backfilling nothing from the project names', () => {
    const raw = rawSeed();
    raw.schemaVersion = 13;
    delete raw.projectNames;

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.data!.projectNames).toEqual([]);
  });

  it('keeps a list a mislabelled file already carries, and judges it', () => {
    const raw = rawSeed();
    raw.schemaVersion = 13;
    raw.projectNames = [{ id: 'a', name: 'Upload Hub' }];
    expect(migrate(raw).data!.projectNames).toEqual([{ id: 'a', name: 'Upload Hub' }]);

    raw.projectNames = [
      { id: 'a', name: 'Upload Hub' },
      { id: 'b', name: 'upload hub' },
    ];
    expect(migrate(raw).ok).toBe(false);
  });
});

describe('v14 -> v15: the plan links', () => {
  it('supplies an EMPTY list', () => {
    const raw = rawSeed();
    raw.schemaVersion = 14;
    delete raw.planLinks;
    const result = migrate(raw);
    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(result.data!.planLinks).toEqual([]);
  });

  it('keeps links a mislabelled file already carries, and judges them', () => {
    const raw = rawSeed();
    raw.schemaVersion = 14;
    const id = (raw.projects as Array<{ id: string }>)[0]!.id;
    raw.planLinks = [{ projectId: id, planId: 'p1' }];
    expect(migrate(raw).data!.planLinks).toEqual([{ projectId: id, planId: 'p1' }]);
    raw.planLinks = [{ projectId: 'ghost', planId: 'p1' }];
    expect(migrate(raw).ok).toBe(false);
  });
});

describe('v14 -> v15: the tag rules', () => {
  it('supplies an EMPTY list, next to planLinks', () => {
    const raw = rawSeed();
    raw.schemaVersion = 14;
    delete raw.planLinks;
    delete raw.tagRules;
    const result = migrate(raw);
    expect(result.ok).toBe(true);
    expect(result.data!.tagRules).toEqual([]);
    expect(result.data!.planLinks).toEqual([]);
  });

  it('keeps rules a mislabelled file already carries, and judges them', () => {
    const raw = rawSeed();
    raw.schemaVersion = 14;
    raw.tagRules = [{ tag: 'PMO/SM', projectName: null }];
    expect(migrate(raw).data!.tagRules).toEqual([{ tag: 'PMO/SM', projectName: null }]);
    raw.tagRules = [{ tag: ' x', projectName: null }];
    expect(migrate(raw).ok).toBe(false);
  });
});

describe('v15 -> v16: the delivery settings', () => {
  it('supplies factor 1 and an EMPTY archive', () => {
    const raw = rawSeed();
    raw.schemaVersion = 15;
    delete raw.deliveryConfig;
    delete raw.burnArchive;
    const result = migrate(raw);
    expect(result.ok).toBe(true);
    expect(result.data!.deliveryConfig).toEqual({ mdPerSp: 1 });
    expect(result.data!.burnArchive).toEqual([]);
  });

  it('keeps values a mislabelled file already carries, and judges them', () => {
    const raw = rawSeed();
    raw.schemaVersion = 15;
    raw.deliveryConfig = { mdPerSp: 0.5 };
    raw.burnArchive = [{ projectName: 'Lumen' }];
    const kept = migrate(raw).data!;
    expect(kept.deliveryConfig).toEqual({ mdPerSp: 0.5 });
    expect(kept.burnArchive).toEqual([{ projectName: 'Lumen' }]);
    raw.deliveryConfig = { mdPerSp: 0 };
    expect(migrate(raw).ok).toBe(false);
  });
});
