// The one hole in the fidelity check, held open no wider than it has to be.
//
// `readLayout` in scripts/live-store.mjs reads the table list out of the
// Postgres catalogue rather than a constant, and its own comment says why: "so a
// schema change cannot leave the check silently narrower than the schema".
// `NOT_COMPARED` is the exception to that, and an exception with no test is a
// list that grows every time somebody wants a failure to stop happening.
//
// WHAT WENT WRONG ONCE, and what these cases are here to stop happening twice:
// Phase 6's migration 0003 added `app_user` to Postgres. `readAllRows` then
// issued `SELECT * FROM app_user` against the SQLite source, which has never had
// that table, and `npm run push:live` -- the one command that moves the real
// client dataset -- died at the READ with `no such table: app_user`. The fix was
// to name it here. The NEXT such table will fail exactly as loudly, which is
// fine; what must not happen is a table the push actually WRITES being named
// here to quiet it, because that failure is silent and the symptom is a copy
// nobody checked.
//
// Runs in CI, unlike either script it guards: the target's catalogue is all this
// needs, and that comes from the migrations. Neither `data/cockpit.db` nor a
// Neon account is involved.

import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { applyMigrations, connect } from '../db/pg.ts';
import { CLEAR_ORDER } from '../db/snapshot.ts';
import { describeNotCompared, NOT_COMPARED, readLayout } from './live-store.mjs';

describe('NOT_COMPARED', () => {
  let db;
  let catalogue;

  beforeAll(async () => {
    db = await connect();
    await applyMigrations(db);
    const rows = await db.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        ORDER BY table_name`,
    );
    catalogue = rows.map((r) => r.table_name);
  });

  afterAll(async () => {
    await db.close();
  });

  it('is the ONLY thing standing between the catalogue and the comparison', async () => {
    // The promise readLayout's comment makes, as an assertion. A new table is
    // compared the moment it exists; nothing else narrows the check.
    const layout = await readLayout(db);
    const expected = catalogue.filter((t) => !Object.hasOwn(NOT_COMPARED, t));
    expect([...layout.keys()].toSorted()).toEqual(expected);
  });

  it('does not name a table that no longer exists', () => {
    // A typo or a renamed table leaves an entry that excludes nothing, and the
    // push breaks on the table the entry was supposed to cover.
    expect(Object.keys(NOT_COMPARED).filter((t) => !catalogue.includes(t))).toEqual([]);
  });

  it('never names a table the push WRITES -- the failure that would be silent', () => {
    // The load-bearing case. `CLEAR_ORDER` is exactly the set db/snapshot.ts
    // empties and refills on a write, so a table in it is snapshot content and a
    // difference there means the copy is wrong. Excluding one would hide that.
    // The other end of this rule is db/sqliteSource.ts, which for
    // `resource_quarter` -- snapshot content the old file predates -- grows the
    // table on the SOURCE instead of carving it out of the comparison.
    const wrong = Object.keys(NOT_COMPARED).filter((t) => CLEAR_ORDER.includes(t));
    expect(wrong).toEqual([]);
  });

  it('does not demand app_user of a source that has never had it', async () => {
    // Stated as its own case rather than left to the set comparison above,
    // because it is the regression that brought this file into existence and a
    // reviewer skimming should see the sentence.
    const layout = await readLayout(db);
    expect([...layout.keys()]).not.toContain('app_user');
    expect(Object.keys(NOT_COMPARED)).toContain('app_user');
  });

  it('gives every exclusion a reason, so the list cannot grow by accident', () => {
    // Same bar db/snapshot.test.ts sets for `NOT_IN_THE_SNAPSHOT`, and the same
    // purpose: adding a name has to be an argument, not a reflex.
    for (const [table, reason] of Object.entries(NOT_COMPARED)) {
      expect(typeof reason, table).toBe('string');
      expect(reason.length, table).toBeGreaterThan(20);
    }
  });
});

describe('describeNotCompared', () => {
  it('names every exclusion, so the printed output cannot be one table short', () => {
    const lines = describeNotCompared();
    expect(lines).toHaveLength(Object.keys(NOT_COMPARED).length);
    for (const table of Object.keys(NOT_COMPARED)) {
      expect(
        lines.some((l) => l.includes(table)),
        table,
      ).toBe(true);
    }
  });

  it('prints a count only for a table the caller actually read', () => {
    const [appUser, migrations] = describeNotCompared(new Map([['schema_migrations', 4]]));
    expect(migrations).toMatch(/^ {7}4 schema_migrations /);
    expect(appUser).toMatch(/^ {9}app_user /);
  });
});
