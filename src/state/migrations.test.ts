import { describe, expect, it } from 'vitest';
import { APP_NAME } from '../domain/period';
import { migrate } from './migrations';
import { seedState } from './seed';

/** A plain-object clone of a valid seed (as if freshly JSON-parsed). */
const rawSeed = (): Record<string, unknown> =>
  JSON.parse(JSON.stringify(seedState())) as Record<string, unknown>;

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

  it('rejects a future schemaVersion (10)', () => {
    const raw = rawSeed();
    raw.schemaVersion = 10;

    const result = migrate(raw);

    expect(result.ok).toBe(false);
    expect(result.data).toBeUndefined();
    expect(result.errors && result.errors.length).toBeGreaterThan(0);
  });

  it('migrates a v8 object (no newFlex rates) to v9, backfilling 395 / 840', () => {
    const raw = rawSeed();
    raw.schemaVersion = 8;
    const rate = raw.rateConfig as Record<string, unknown>;
    delete rate.newFlexSimpleRate;
    delete rate.newFlexPremiumRate;

    const result = migrate(raw);

    expect(result.ok).toBe(true);
    expect(result.data!.schemaVersion).toBe(9);
    expect(result.data!.rateConfig.newFlexSimpleRate).toBe(395);
    expect(result.data!.rateConfig.newFlexPremiumRate).toBe(840);
    // Legacy flex rates are left untouched.
    expect(result.data!.rateConfig.flexSimpleRate).toBe(520);
    expect(result.data!.rateConfig.flexPremiumRate).toBe(1120);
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
        legacy.sowCode = 'WO06';
      } else if (i === 1) {
        legacy.priced = true;
        legacy.status = 'Removed'; // => 'Descoped'
        legacy.sowCode = 'WO06';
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
    expect(result.data!.schemaVersion).toBe(9);
    expect(result.data!.estimateMonths).toEqual(result.data!.period.months);

    const projects = result.data!.projects;
    // 'Priced' + sowCode => contracted for every quarter of the horizon (Q3-only => Q3.26).
    expect(projects[0].descoped).toBe(false);
    expect(projects[0].woByQuarter).toEqual({ 'Q3.26': 'WO06' });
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
    expect(result.data!.schemaVersion).toBe(9);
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
    expect(result.data!.schemaVersion).toBe(9);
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
    expect(result.data!.schemaVersion).toBe(9);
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
    expect(result.data!.schemaVersion).toBe(9);
    expect(result.data!.projects.every((p) => p.description === '')).toBe(true);
  });

  it('rejects a missing schemaVersion', () => {
    const raw = rawSeed();
    delete raw.schemaVersion;

    const result = migrate(raw);

    expect(result.ok).toBe(false);
  });
});
