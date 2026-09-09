// The mapping layer is the whole risk of moving off the JSON file: if
// AppState -> rows -> AppState is not exact, every number downstream moves.
// These tests pin exactness, then the constraints that make bad data unstorable.

import { describe, expect, it } from 'vitest';
import { openMemoryDb, transact } from './sqlite.ts';
import { assembleSnapshot, hasSnapshot, readRevision, writeSnapshot } from './snapshot.ts';
import { seedState } from '../src/state/seed';
import type { AppState } from '../src/domain/types';

function roundTrip(data: AppState, revision = 1): AppState {
  const db = openMemoryDb();
  try {
    transact(db, () => writeSnapshot(db, data, revision));
    return assembleSnapshot(db).data;
  } finally {
    db.close();
  }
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
  it('reproduces the seed snapshot exactly', () => {
    const seed = seedState();
    expect(roundTrip(seed)).toEqual(seed);
  });

  it('preserves every float bit-for-bit', () => {
    const seed = seedState();
    const after = numbers(roundTrip(seed));
    const before = numbers(seed);
    expect(after).toHaveLength(before.length);
    // Object.is, not ===: a rounding difference of one ulp would pass toEqual on
    // some values but is exactly the kind of drift that moves a rendered euro.
    expect(before.every((n, i) => Object.is(n, after[i]))).toBe(true);
  });

  it('preserves ARRAY ORDER, not just membership', () => {
    // Float addition is not associative, so a re-ordered estimates array can
    // change a total's last bits. `seq` exists to prevent that.
    const seed = seedState();
    const after = roundTrip(seed);
    expect(after.estimates.map((e) => `${e.rowId}|${e.monthKey}`)).toEqual(
      seed.estimates.map((e) => `${e.rowId}|${e.monthKey}`),
    );
    expect(after.projects.map((p) => p.id)).toEqual(seed.projects.map((p) => p.id));
    expect(after.estimateRows.map((r) => r.id)).toEqual(seed.estimateRows.map((r) => r.id));
    expect(after.allocations.map((a) => `${a.resourceId}|${a.weekKey}`)).toEqual(
      seed.allocations.map((a) => `${a.resourceId}|${a.weekKey}`),
    );
  });

  it('preserves woByQuarter key order', () => {
    // Not alphabetical in the live data, and the order survives a JSON
    // round-trip, so it has to survive this one too.
    const seed = seedState();
    const code = seed.sows[0]!.code;
    seed.projects[0]!.woByQuarter = { 'Q4.26': code, 'Q3.26': code, 'Q2.26': code };
    const after = roundTrip(seed);
    expect(Object.keys(after.projects[0]!.woByQuarter)).toEqual(['Q4.26', 'Q3.26', 'Q2.26']);
  });

  it('carries the edge-case fields the seed never exercises', () => {
    const seed = seedState();
    const project = seed.projects[0]!;
    project.descoped = true;
    project.creditWo = seed.sows[0]!.code;
    project.clientEstimate = 123456.78;
    project.fundingSplit = { secondarySource: 'D&A', secondaryPct: 33.5 };
    seed.estimateRows[0]!.rateOverride = 1234.5;
    seed.sows[0]!.overrideValue = 250000;

    const after = roundTrip(seed);
    expect(after.projects[0]).toEqual(project);
    expect(after.estimateRows[0]!.rateOverride).toBe(1234.5);
    expect(after.sows[0]!.overrideValue).toBe(250000);
  });

  it('keeps `label` and `overrideValue` absent when they are absent', () => {
    // Both are optional on Sow, and the live store has WOs carrying neither.
    // Absent and null read identically to every consumer (`?? null`), but
    // reproducing absence keeps an exported JSON diff clean.
    const seed = seedState();
    seed.sows = seed.sows.map((s) => ({ code: s.code, order: s.order }));
    const [sow] = roundTrip(seed).sows;
    expect('label' in sow!).toBe(false);
    expect('overrideValue' in sow!).toBe(false);
  });

  it('reports an empty store rather than inventing a snapshot', () => {
    const db = openMemoryDb();
    expect(hasSnapshot(db)).toBe(false);
    expect(readRevision(db)).toBe(0);
    expect(() => assembleSnapshot(db)).toThrow(/no snapshot/);
    db.close();
  });

  it('stores the revision it was handed', () => {
    const db = openMemoryDb();
    transact(db, () => writeSnapshot(db, seedState(), 42));
    expect(assembleSnapshot(db).revision).toBe(42);
    db.close();
  });
});

describe('the schema rejects what the validator used to let through', () => {
  const attempt = (mutate: (data: AppState) => void): (() => void) => {
    const data = seedState();
    mutate(data);
    return () => {
      const db = openMemoryDb();
      try {
        transact(db, () => writeSnapshot(db, data, 1));
      } finally {
        db.close();
      }
    };
  };

  it('refuses a non-numeric FTE', () => {
    // `{"rowId": ..., "fte": "abc"}` used to pass validation and reach
    // computeCost, producing NaN through every total.
    expect(attempt((d) => (d.estimates[0]!.fte = 'abc' as unknown as number))).toThrow();
  });

  it('refuses a negative FTE', () => {
    expect(attempt((d) => (d.estimates[0]!.fte = -1))).toThrow();
  });

  it('refuses an estimate pointing at no row', () => {
    expect(attempt((d) => (d.estimates[0]!.rowId = 'does-not-exist'))).toThrow();
  });

  it('refuses a row pointing at no project', () => {
    expect(attempt((d) => (d.estimateRows[0]!.projectId = 'does-not-exist'))).toThrow();
  });

  it('refuses an unknown funding source', () => {
    expect(attempt((d) => (d.projects[0]!.fundingSource = 'Slush Fund' as never))).toThrow();
  });

  it('refuses a split whose secondary source repeats the primary', () => {
    expect(
      attempt((d) => {
        d.projects[0]!.fundingSplit = {
          secondarySource: d.projects[0]!.fundingSource,
          secondaryPct: 50,
        };
      }),
    ).toThrow();
  });

  it('refuses a split percentage outside 0..100', () => {
    expect(
      attempt((d) => (d.projects[0]!.fundingSplit = { secondarySource: 'D&A', secondaryPct: 140 })),
    ).toThrow();
  });

  it('refuses a duplicate estimate cell', () => {
    expect(attempt((d) => d.estimates.push({ ...d.estimates[0]! }))).toThrow();
  });

  it('refuses a credit against a WO that does not exist', () => {
    expect(attempt((d) => (d.projects[0]!.creditWo = 'WO99'))).toThrow();
  });

  it('leaves the stored snapshot untouched when a write fails', () => {
    const db = openMemoryDb();
    const good = seedState();
    transact(db, () => writeSnapshot(db, good, 1));

    const bad = seedState();
    bad.estimates[0]!.fte = -5;
    expect(() => transact(db, () => writeSnapshot(db, bad, 2))).toThrow();

    const { data, revision } = assembleSnapshot(db);
    expect(revision).toBe(1);
    expect(data).toEqual(good);
    db.close();
  });
});
