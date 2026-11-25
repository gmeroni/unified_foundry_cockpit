// db/migrations/0006_sow_owner_term.sql, run against a store that already holds
// a snapshot -- the only database where it does anything.
//
// What it must do, each of which a plausible version would get wrong:
//
//   * leave every existing Work Order with NO owner and NO term (NULL), which is
//     what `migrateV12toV13` and db/sqliteSource.ts also say. A backfill of the
//     term from the quarters a WO's projects sit in would look helpful and would
//     close WOs nobody closed;
//   * move meta.schema_version to 13 without moving the revision, so
//     db/store.ts's StaleSchemaError refuses a tab still running the v12 bundle
//     instead of letting it erase every owner and term;
//   * store a date and hand it back as the SAME 'YYYY-MM-DD' text -- the
//     driver's default would hand back a Date, at a midnight that depends on
//     which driver and which time zone (db/pg.ts, `keepDateText`);
//   * refuse a term that runs backwards, which the wire, import and store gates
//     refuse too, and accept a one-day term and half a term.
//
// Built from the migration files themselves, not from db/schema.sql, because the
// point is what the chain does to data that was there before it. That the chain
// and db/schema.sql agree column for column is db/schemaParity.test.ts's job; the
// last test here pins the one table this migration touches, so a failure names it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, SCHEMA_FILE, type PgDatabase } from './pg.ts';

const MIGRATION_0006 = '0006_sow_owner_term';

async function applyOne(db: PgDatabase, id: string): Promise<void> {
  const found = migrationFiles().find((m) => m.id === id);
  if (!found) throw new Error(`no migration ${id} -- has it been renamed?`);
  await db.script(readFileSync(found.file, 'utf8'));
}

/** A database on the v12 schema: every migration before 0006. */
async function v12Schema(): Promise<PgDatabase> {
  const db = await connect();
  for (const { id } of migrationFiles()) {
    if (id >= MIGRATION_0006) break;
    await applyOne(db, id);
  }
  return db;
}

async function insertV12Rows(db: PgDatabase): Promise<void> {
  await db.query(
    `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
     VALUES (1, 12, 'test', '2026-07-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z', 'Q3.26', 7)`,
  );
  await db.query(
    `INSERT INTO sow (code, seq, label, override_value, ord) VALUES
       ('WO-A', 0, 'First', NULL, 0),
       ('WO-B', 1, NULL, 1000, 1)`,
  );
}

const sowColumns = (db: PgDatabase): Promise<Array<{ column_name: string; data_type: string }>> =>
  db.query(
    `SELECT column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'sow' ORDER BY ordinal_position`,
  );

describe('0006 adds owner and term to a store that already holds Work Orders', () => {
  it('leaves every existing WO unowned and termless and steps meta to v13', async () => {
    const db = await v12Schema();
    try {
      await insertV12Rows(db);
      await applyOne(db, MIGRATION_0006);

      expect(
        await db.query('SELECT code, label, owner, start_date, end_date FROM sow ORDER BY seq'),
      ).toEqual([
        { code: 'WO-A', label: 'First', owner: null, start_date: null, end_date: null },
        { code: 'WO-B', label: null, owner: null, start_date: null, end_date: null },
      ]);
      const meta = await db.query('SELECT schema_version, revision FROM meta');
      // The revision does not move: no client data changed, only the shape.
      expect(meta).toEqual([{ schema_version: 13, revision: 7 }]);
    } finally {
      await db.close();
    }
  });

  it('is a no-op on meta for a database with no snapshot yet', async () => {
    const db = await v12Schema();
    try {
      await applyOne(db, MIGRATION_0006);
      expect(await db.query('SELECT * FROM meta')).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('stores a date and reads back the same YYYY-MM-DD text, not a Date', async () => {
    const db = await v12Schema();
    try {
      await insertV12Rows(db);
      await applyOne(db, MIGRATION_0006);
      await db.query(
        `UPDATE sow SET owner = 'Ava Lindqvist', start_date = $1::date, end_date = $2::date
          WHERE code = 'WO-A'`,
        ['2026-01-01', '2026-12-31'],
      );
      // `SELECT *` on purpose: it is what db/snapshot.ts sends.
      const [row] = await db.query<Record<string, unknown>>(
        "SELECT * FROM sow WHERE code = 'WO-A'",
      );
      expect(row).toMatchObject({
        owner: 'Ava Lindqvist',
        start_date: '2026-01-01',
        end_date: '2026-12-31',
      });
      // The same through a batch, which PGlite runs through `exec`.
      const [batched] = await db.batch(["SELECT end_date FROM sow WHERE code = 'WO-A'"]);
      expect(batched).toEqual([{ end_date: '2026-12-31' }]);
      // And the column refuses a date the calendar does not have.
      await expect(
        db.query("UPDATE sow SET start_date = '2026-02-30' WHERE code = 'WO-B'"),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it('refuses a term that runs backwards and accepts equal or half terms', async () => {
    const db = await v12Schema();
    try {
      await insertV12Rows(db);
      await applyOne(db, MIGRATION_0006);
      await db.query(
        "UPDATE sow SET start_date = '2026-03-01', end_date = '2026-03-01' WHERE code = 'WO-A'",
      );
      await db.query(
        "UPDATE sow SET start_date = NULL, end_date = '2026-03-01' WHERE code = 'WO-B'",
      );
      await db.query(
        "UPDATE sow SET start_date = '2026-04-01', end_date = NULL WHERE code = 'WO-B'",
      );
      await expect(
        db.query(
          "UPDATE sow SET start_date = '2026-03-02', end_date = '2026-03-01' WHERE code = 'WO-A'",
        ),
      ).rejects.toThrow(/sow_term_runs_forward/);
    } finally {
      await db.close();
    }
  });

  it('gives sow the same columns, in the same order, as db/schema.sql', async () => {
    const chain = await v12Schema();
    const fresh = await connect();
    try {
      await applyOne(chain, MIGRATION_0006);
      await fresh.script(readFileSync(SCHEMA_FILE, 'utf8'));
      const fromChain = await sowColumns(chain);
      expect(fromChain).toEqual(await sowColumns(fresh));
      expect(fromChain.slice(-3)).toEqual([
        { column_name: 'owner', data_type: 'text' },
        { column_name: 'start_date', data_type: 'date' },
        { column_name: 'end_date', data_type: 'date' },
      ]);
    } finally {
      await chain.close();
      await fresh.close();
    }
  });
});
