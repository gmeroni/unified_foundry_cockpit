// db/migrations/0021_state_write_log.sql, run on top of the state before it:
//
//   * the table exists, empty;
//   * ids are assigned by the database, so a repeated revision is not a conflict;
//   * `exact` refuses NULL, and `units` holds a JSON array.
//
// Built from the migration files themselves, not from db/schema.sql.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, type PgDatabase } from '../pg.ts';

const THIS = '0021_state_write_log';

async function apply(db: PgDatabase, through: string): Promise<void> {
  for (const { id, file } of migrationFiles()) {
    if (id > through) break;
    await db.script(readFileSync(file, 'utf8'));
  }
}

const T = '2026-12-31T10:00:00.000Z';
const INSERT = `INSERT INTO state_write_log (written_at, revision, basis, actor_sub, units, exact)
                VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING id`;

describe('0021 adds state_write_log', () => {
  it('creates an empty table that numbers its own rows and keeps labels as JSON', async () => {
    const db = await connect();
    try {
      await apply(db, THIS);
      expect(await db.query('SELECT * FROM state_write_log')).toEqual([]);

      const [a] = await db.query<{ id: number }>(INSERT, [
        T,
        5,
        4,
        'auth0|x',
        '["the rate card"]',
        true,
      ]);
      // A restore can bring a revision back; the record must still insert.
      const [b] = await db.query<{ id: number }>(INSERT, [T, 5, null, null, null, false]);
      expect(b!.id).toBeGreaterThan(a!.id);

      const [row] = await db.query<{ units: unknown }>(
        'SELECT units FROM state_write_log WHERE id = $1',
        [a!.id],
      );
      expect(row?.units).toEqual(['the rate card']);

      await expect(db.query(INSERT, [T, 6, 5, null, null, null])).rejects.toThrow(/null/i);
    } finally {
      await db.close();
    }
  });
});
