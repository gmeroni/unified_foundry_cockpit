// db/migrations/0014_dependency_strictness.sql, run on top of the 0012 state --
// the database a preview deployment finds when it migrates production.
//
// What it must do, each of which a plausible version would get wrong:
//
//   * add `strictness` NULLABLE with NO default and NO backfill: a link that
//     existed before, and one that code which never heard of the column inserts
//     afterwards, both read NULL = "follow the board";
//   * let the old INSERT shape (no strictness column) keep working;
//   * refuse any value other than 'flexible' or 'strict' in storage.
//
// Built from the migration files themselves, not from db/schema.sql.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, type PgDatabase } from '../pg.ts';

const NOW = '2026-12-21T09:00:00.000Z';

async function apply(db: PgDatabase, upTo: string, after?: string): Promise<void> {
  for (const { id, file } of migrationFiles()) {
    if (id > upTo) break;
    if (after !== undefined && id <= after) continue;
    await db.script(readFileSync(file, 'utf8'));
  }
}

async function twoRowsAndALink(db: PgDatabase): Promise<void> {
  await db.query(
    `INSERT INTO tl_board (id, name, position, created_at, updated_at)
     VALUES ('b-1', 'Harbour Intake', 1000, $1, $1)`,
    [NOW],
  );
  for (const [id, num] of [
    ['r-1', 1],
    ['r-2', 2],
    ['r-3', 3],
  ] as const) {
    await db.query(
      `INSERT INTO tl_row (id, board_id, parent_id, level, position, num, created_at, updated_at)
       VALUES ($1, 'b-1', NULL, 1, 1000, $2, $3, $3)`,
      [id, num, NOW],
    );
  }
  await db.query(
    `INSERT INTO tl_dependency (id, board_id, pred_id, succ_id, created_at, updated_at)
     VALUES ('d-old', 'b-1', 'r-1', 'r-2', $1, $1)`,
    [NOW],
  );
}

describe('0014 adds a nullable per-link strictness', () => {
  it('leaves an existing link NULL, and a link inserted by old code NULL too', async () => {
    const db = await connect();
    try {
      await apply(db, '0012_page_access');
      await twoRowsAndALink(db);
      await apply(db, '0014_dependency_strictness', '0012_page_access');

      // The old column list: what production's code still runs.
      await db.query(
        `INSERT INTO tl_dependency (id, board_id, pred_id, succ_id, type, lag_days, created_at, updated_at)
         VALUES ('d-new', 'b-1', 'r-2', 'r-3', 'SS', 2, $1, $1)`,
        [NOW],
      );
      expect(await db.query('SELECT id, strictness FROM tl_dependency ORDER BY id')).toEqual([
        { id: 'd-new', strictness: null },
        { id: 'd-old', strictness: null },
      ]);

      const col = await db.query<{ is_nullable: string; column_default: string | null }>(
        `SELECT is_nullable, column_default FROM information_schema.columns
          WHERE table_name = 'tl_dependency' AND column_name = 'strictness'`,
      );
      expect(col).toEqual([{ is_nullable: 'YES', column_default: null }]);
    } finally {
      await db.close();
    }
  });

  it('accepts flexible, strict and NULL, and refuses anything else', async () => {
    const db = await connect();
    try {
      await apply(db, '0014_dependency_strictness');
      await twoRowsAndALink(db);
      await db.query(`UPDATE tl_dependency SET strictness = 'strict' WHERE id = 'd-old'`);
      await db.query(`UPDATE tl_dependency SET strictness = 'flexible' WHERE id = 'd-old'`);
      await db.query(`UPDATE tl_dependency SET strictness = NULL WHERE id = 'd-old'`);
      await expect(
        db.query(`UPDATE tl_dependency SET strictness = 'none' WHERE id = 'd-old'`),
      ).rejects.toThrow(/tl_dependency_strictness_known/);
      await expect(
        db.query(`UPDATE tl_dependency SET strictness = '' WHERE id = 'd-old'`),
      ).rejects.toThrow(/tl_dependency_strictness_known/);
    } finally {
      await db.close();
    }
  });
});
