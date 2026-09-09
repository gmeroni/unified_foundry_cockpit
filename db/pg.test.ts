// The driver contract, asserted rather than assumed.
//
// Everything above db/pg.ts is written against `Queryable` and cannot see which
// driver answered. That is what makes the Neon path a one-variable change -- and
// it is also what would let a wrong assumption about the driver travel a long
// way before anything looked wrong. These are the assumptions:
//
//   * `double precision` is stored in 8 bytes. This is THE dangerous line of the
//     SQLite -> Postgres port: `real` is a 4-byte single, it accepts every value
//     `double precision` does, and it silently re-rounds all of them. The check
//     below asks the server for the stored width instead of trusting the DDL.
//   * `batch` returns one row array per statement, in order. The snapshot
//     assembler indexes into that array positionally.
//   * `transact` rolls back on a throw.
//
// One migrated database for the file. Nothing here writes anything a later test
// reads, and booting PGlite is the expensive part by two orders of magnitude.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, openMemoryDb, type PgDatabase } from './pg.ts';

let db: PgDatabase;

beforeAll(async () => {
  db = await openMemoryDb();
});

afterAll(async () => {
  await db.close();
});

describe('double precision is an 8-byte IEEE double', () => {
  it('stores 8 bytes per value, as the server reports it', async () => {
    // A single row through the real write path's column type, then ask Postgres
    // how wide the stored datum actually is. `real` answers 4 here.
    await db.script(`
      INSERT INTO rate_config (id, currency, baseline_threshold_md, baseline_rate,
        flex_simple_rate, flex_premium_rate, new_flex_simple_rate, new_flex_premium_rate)
      VALUES (1, 'EUR', 420, 833, 520, 1120, 395, 840);
    `);
    const [row] = await db.query<{ width: number; type: string }>(
      `SELECT pg_column_size(baseline_rate) AS width, pg_typeof(baseline_rate)::text AS type
         FROM rate_config WHERE id = 1`,
    );
    expect(row).toEqual({ width: 8, type: 'double precision' });
  });

  it('would have lost value in a `real` column, so the type is load-bearing', async () => {
    // Not a test of our schema -- a test of the claim the schema rests on. If
    // `real` were harmless, `double precision` would be a preference.
    const [row] = await db.query<{ as_real: number; as_double: number; width: number }>(
      `SELECT 0.1::real::double precision AS as_real,
              0.1::double precision       AS as_double,
              pg_column_size(0.1::real)   AS width`,
    );
    expect(row!.width).toBe(4);
    expect(row!.as_double).toBe(0.1);
    expect(row!.as_real).not.toBe(0.1);
  });

  it('would round-trip WRONGLY if the server rendered fewer digits', async () => {
    // Why openDb asserts extra_float_digits >= 1. float8 crosses the wire as
    // TEXT, so exactness depends on the server emitting the shortest string that
    // parses back to the same bits -- which it stops doing at 0. This is the
    // failure the assertion prevents, demonstrated rather than described: one
    // `ALTER ROLE ... SET extra_float_digits = 0` on a Neon branch re-rounds
    // every euro in the store, and nothing else in this repo would notice.
    const exact = async (): Promise<number | undefined> =>
      (await db.query<{ v: number }>("SELECT '833.0000000000001'::double precision AS v"))[0]?.v;

    expect(await exact()).toBe(833.0000000000001);
    await db.script('SET extra_float_digits = 0');
    try {
      expect(await exact()).toBe(833);
    } finally {
      await db.script('SET extra_float_digits = 1');
    }
    expect(await exact()).toBe(833.0000000000001);
  });

  it('round-trips a double through a bound array parameter without rounding', async () => {
    // Rows reach the store as `unnest($n::double precision[])`, which means every
    // number is serialised to text and parsed back. Both directions use the
    // shortest round-tripping representation, so this is exact -- and these are
    // the values that prove it rather than merely suggest it.
    const values = [0.1 + 0.2, 1 / 3, 5e-324, 1.7976931348623157e308, 2.2250738585072014e-308, 833];
    const rows = await db.query<{ v: number }>(
      'SELECT v FROM unnest($1::double precision[]) WITH ORDINALITY AS t(v, n) ORDER BY n',
      [values],
    );
    expect(rows.map((r) => r.v)).toHaveLength(values.length);
    expect(values.every((v, i) => Object.is(v, rows[i]!.v))).toBe(true);
  });
});

describe('the Queryable contract', () => {
  it('returns one row array per batched statement, in order', async () => {
    const results = await db.batch([
      "SELECT 'first' AS which",
      'SELECT name FROM funding_source ORDER BY seq',
      "SELECT 'last' AS which",
    ]);
    expect(results).toHaveLength(3);
    expect(results[0]).toEqual([{ which: 'first' }]);
    expect(results[1]).toHaveLength(4);
    expect(results[2]).toEqual([{ which: 'last' }]);
  });

  it('rolls a transaction back on a throw', async () => {
    await expect(
      db.transact(async (tx) => {
        await tx.query('INSERT INTO funding_source (name, seq) VALUES ($1, $2)', ['ghost', 98]);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.query("SELECT 1 FROM funding_source WHERE name = 'ghost'")).toEqual([]);
  });

  it('applies the migration chain on open, and records it', async () => {
    const rows = await db.query<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id');
    expect(rows.map((r) => r.id)).toContain('0001_initial_schema');
  });

  it('opens an unmigrated database when asked for one', async () => {
    // The one test that needs its own instance: `connect` is `openDb` without
    // the migrations, and db/schemaParity.test.ts is built on it holding.
    const blank = await connect();
    const tables = await blank.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
    );
    expect(tables).toEqual([]);
    await blank.close();
  });
});
