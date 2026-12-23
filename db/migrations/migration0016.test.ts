// db/migrations/0016_workspace_iteration_pattern.sql, run on top of the 0015
// state -- the database a preview deployment finds when it migrates production.
//
//   * the column exists, NULLABLE with NO default, and the singleton reads NULL;
//   * the old UPDATE shape (no pattern column) keeps working;
//   * storage refuses a pattern past 255 characters.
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

describe('0016 adds a nullable workspace iteration path pattern', () => {
  it('adds the column NULL on the existing singleton, and old writes still work', async () => {
    const db = await connect();
    try {
      await apply(db, '0015_board_versions');
      await apply(db, '0016_workspace_iteration_pattern', '0015_board_versions');

      // What production's code still runs.
      await db.query(
        `UPDATE tl_workspace SET timezone = 'Europe/Rome', ado_base_url = NULL WHERE id = 'default'`,
      );
      expect(await db.query('SELECT id, ado_iteration_pattern FROM tl_workspace')).toEqual([
        { id: 'default', ado_iteration_pattern: null },
      ]);

      const col = await db.query<{ is_nullable: string; column_default: string | null }>(
        `SELECT is_nullable, column_default FROM information_schema.columns
          WHERE table_name = 'tl_workspace' AND column_name = 'ado_iteration_pattern'`,
      );
      expect(col).toEqual([{ is_nullable: 'YES', column_default: null }]);
    } finally {
      await db.close();
    }
  });

  it('accepts 255 characters and refuses 256', async () => {
    const db = await connect();
    try {
      await apply(db, '0016_workspace_iteration_pattern');
      const set = (v: string) =>
        db.query(`UPDATE tl_workspace SET ado_iteration_pattern = $1 WHERE id = 'default'`, [v]);
      await set('x'.repeat(255));
      await expect(set('x'.repeat(256))).rejects.toThrow(
        /tl_workspace_ado_iteration_pattern_length/,
      );
    } finally {
      await db.close();
    }
  });
});
