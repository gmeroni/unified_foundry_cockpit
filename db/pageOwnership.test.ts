// The write-scope diff against the REAL store: what comes back from the
// database must compare equal to what went in.
//
// THE FAILURE THIS GUARDS AGAINST IS A FALSE REFUSAL. db/api.ts compares the
// stored snapshot (rebuilt from rows by assembleSnapshot) with the one a browser
// sends. If a value that round-trips changes shape on the way -- a `null` that
// comes back missing, a float that comes back rounded, a set that comes back in
// another order -- every save from a person with partial edit access would be
// refused for a change they never made.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import { assembleSnapshot, writeSnapshot } from './snapshot.ts';
import { changeUnits } from '../src/state/pageOwnership.ts';
import { seedState } from '../src/state/seed';
import type { AppState } from '../src/domain/types';

let db: PgDatabase;

beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});

async function roundTrip(data: AppState, revision: number): Promise<AppState> {
  await db.transact((tx) => writeSnapshot(tx, data, revision));
  return (await assembleSnapshot(db)).data;
}

describe('changeUnits across a database round trip', () => {
  it('finds no change between the seed and the seed read back', async () => {
    const seed = seedState();
    expect(changeUnits(await roundTrip(seed, 1), seed)).toEqual([]);
  });

  it('finds no change with the optional fields set, cleared, and fractional', async () => {
    const seed = seedState();
    const [first, second, ...rest] = seed.sows;
    const data: AppState = {
      ...seed,
      sows: [
        { ...first!, overrideValue: 123_456.78, owner: 'Someone', startDate: '2026-01-01' },
        { ...second!, overrideValue: null, owner: null, endDate: null },
        ...rest,
      ],
      allocations: seed.allocations.map((a, i) => (i === 0 ? { ...a, fte: 0.1 + 0.2 } : a)),
    };
    expect(changeUnits(await roundTrip(data, 2), data)).toEqual([]);
  });

  it('still sees a real change after a round trip', async () => {
    const seed = seedState();
    const stored = await roundTrip(seed, 3);
    const a = stored.allocations[0]!;
    const next: AppState = {
      ...stored,
      allocations: [{ ...a, fte: a.fte + 1 }, ...stored.allocations.slice(1)],
    };
    expect(changeUnits(stored, next).map((u) => u.pages)).toEqual([['team']]);
  });
});
