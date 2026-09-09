// db/seed.sql is the seed dataset; src/state/seed.generated.json is a rendering
// of it for the browser. This is the test that stops them becoming two datasets
// again -- which is exactly how the repo ended up with the wrong one committed.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { openMemoryDb, SEED_FILE } from './sqlite.ts';
import { assembleSnapshot } from './snapshot.ts';
import { seedState } from '../src/state/seed';
import { validateAppState } from '../src/state/validation';
import type { AppState } from '../src/domain/types';

function snapshotFromSeedSql(): AppState {
  const db = openMemoryDb();
  try {
    db.exec(readFileSync(SEED_FILE, 'utf8'));
    return assembleSnapshot(db).data;
  } finally {
    db.close();
  }
}

describe('db/seed.sql', () => {
  it('is what seedState() returns -- run `npm run gen:seed` if this fails', () => {
    expect(seedState()).toEqual(snapshotFromSeedSql());
  });

  it('passes the app own validation rules', () => {
    const { ok, errors } = validateAppState(snapshotFromSeedSql());
    expect(errors).toEqual([]);
    expect(ok).toBe(true);
  });

  it('loads into a database with foreign keys enforced', () => {
    // Nothing to assert beyond "it did not throw": every FK and CHECK in the
    // schema ran against the seed as it was inserted.
    expect(() => snapshotFromSeedSql()).not.toThrow();
  });
});
