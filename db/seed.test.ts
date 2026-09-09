// db/seed.sql is the seed dataset; src/state/seed.generated.json is a rendering
// of it for the browser. This is the test that stops them becoming two datasets
// again -- which is exactly how the repo ended up with the wrong one committed.

import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openMemoryDb, SEED_FILE, type PgDatabase } from './pg.ts';
import { assembleSnapshot } from './snapshot.ts';
import { seedState } from '../src/state/seed';
import { validateAppState } from '../src/state/validation';
import type { AppState } from '../src/domain/types';

let db: PgDatabase;
let fromSql: AppState;

beforeAll(async () => {
  // Loading the seed IS the third test: every foreign key and CHECK in the
  // schema runs against it as it is inserted, and Postgres enforces them
  // unconditionally -- there is no PRAGMA to forget to switch on any more.
  db = await openMemoryDb();
  await db.script(readFileSync(SEED_FILE, 'utf8'));
  fromSql = (await assembleSnapshot(db)).data;
});

afterAll(async () => {
  await db.close();
});

describe('db/seed.sql', () => {
  it('is what seedState() returns -- run `npm run gen:seed` if this fails', () => {
    expect(seedState()).toEqual(fromSql);
  });

  it('passes the app own validation rules', () => {
    const { ok, errors } = validateAppState(fromSql);
    expect(errors).toEqual([]);
    expect(ok).toBe(true);
  });

  it('loads into a database with foreign keys enforced', () => {
    // Nothing to assert beyond "beforeAll did not throw": if any constraint had
    // rejected a seed row, the whole file would have failed to load.
    expect(fromSql.projects.length).toBeGreaterThan(0);
  });
});
