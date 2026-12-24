// db/migrations/0018_board_presence.sql, run on top of the 0016 state -- the
// database a preview deployment finds when it migrates production. (0017 is
// RQ-0018's; the test applies whatever lies between.)
//
//   * the table exists, empty, keyed on (board_id, tab_id);
//   * it cascades from tl_board;
//   * existing writes to tl_board keep working.
//
// Built from the migration files themselves, not from db/schema.sql.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, type PgDatabase } from '../pg.ts';

async function apply(db: PgDatabase, upTo: string, after?: string): Promise<void> {
  for (const { id, file } of migrationFiles()) {
    if (id > upTo) break;
    if (after !== undefined && id <= after) continue;
    await db.script(readFileSync(file, 'utf8'));
  }
}

const T = '2026-12-24T10:00:00.000Z';

describe('0018 adds board presence', () => {
  it('creates an empty table keyed per tab, cascading from its board', async () => {
    const db = await connect();
    try {
      await apply(db, '0016_workspace_iteration_pattern');
      await db.query(
        `INSERT INTO tl_board (id, name, position, created_at, updated_at) VALUES ('board-mig-0001', 'Harbour', 1000, $1, $1)`,
        [T],
      );
      await apply(db, '0018_board_presence', '0016_workspace_iteration_pattern');
      expect(await db.query('SELECT * FROM tl_presence')).toEqual([]);

      const put = (tab: string) =>
        db.query(
          `INSERT INTO tl_presence (board_id, tab_id, user_sub, row_id, seen_at)
           VALUES ('board-mig-0001', $1, 'auth0|ann', NULL, $2)`,
          [tab, T],
        );
      await put('tab-0001-aa');
      await expect(put('tab-0001-aa')).rejects.toThrow(/tl_presence_pkey/);
      await expect(
        db.query(
          `INSERT INTO tl_presence (board_id, tab_id, user_sub, seen_at) VALUES ('board-nope-01', 't', 's', $1)`,
          [T],
        ),
      ).rejects.toThrow(/foreign key/);

      await db.query(`DELETE FROM tl_board WHERE id = 'board-mig-0001'`);
      expect(await db.query('SELECT * FROM tl_presence')).toEqual([]);
    } finally {
      await db.close();
    }
  });
});
