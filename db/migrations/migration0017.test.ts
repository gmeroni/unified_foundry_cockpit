// db/migrations/0017_board_key_contacts.sql, run on top of the 0016 state --
// the database a preview deployment finds when it migrates production.
//
//   * the three contact columns exist, NULLABLE with NO default, and an
//     existing board reads NULL in all three (no backfill from lead_id);
//   * the old INSERT and UPDATE shapes that write lead_id keep working, so
//     production's current build is unaffected until promotion;
//   * deleting a person clears every contact column that names them.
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

const NOW = '2026-12-24T10:00:00.000Z';
const CONTACTS = ['functional_contact_id', 'backend_contact_id', 'frontend_contact_id'];

describe('0017 adds three nullable key contact columns to tl_board', () => {
  it('reads NULL on an existing board, and the lead_id writes production still runs work', async () => {
    const db = await connect();
    try {
      await apply(db, '0016_workspace_iteration_pattern');
      await db.query(
        `INSERT INTO tl_person (id, name, created_at, updated_at) VALUES ('p1', 'Person A', $1, $1)`,
        [NOW],
      );
      // A board production's build made, with a lead.
      await db.query(
        `INSERT INTO tl_board (id, name, lead_id, position, created_at, updated_at)
         VALUES ('b1', 'Before', 'p1', 1000, $1, $1)`,
        [NOW],
      );
      await apply(db, '0017_board_key_contacts', '0016_workspace_iteration_pattern');

      // What production's code still runs after the preview migrated.
      await db.query(
        `INSERT INTO tl_board (id, name, lead_id, position, created_at, updated_at)
         VALUES ('b2', 'After', 'p1', 2000, $1, $1)`,
        [NOW],
      );
      await db.query(`UPDATE tl_board SET lead_id = NULL WHERE id = 'b2'`);

      expect(
        await db.query(`SELECT id, lead_id, ${CONTACTS.join(', ')} FROM tl_board ORDER BY id`),
      ).toEqual([
        {
          id: 'b1',
          lead_id: 'p1',
          functional_contact_id: null,
          backend_contact_id: null,
          frontend_contact_id: null,
        },
        {
          id: 'b2',
          lead_id: null,
          functional_contact_id: null,
          backend_contact_id: null,
          frontend_contact_id: null,
        },
      ]);

      const cols = await db.query<{
        column_name: string;
        is_nullable: string;
        column_default: string | null;
      }>(
        `SELECT column_name, is_nullable, column_default FROM information_schema.columns
          WHERE table_name = 'tl_board' AND column_name = ANY($1) ORDER BY column_name`,
        [CONTACTS],
      );
      expect(cols).toEqual(
        [...CONTACTS]
          .sort()
          .map((column_name) => ({ column_name, is_nullable: 'YES', column_default: null })),
      );
    } finally {
      await db.close();
    }
  });

  it('refuses an unknown person and clears a deleted one', async () => {
    const db = await connect();
    try {
      await apply(db, '0017_board_key_contacts');
      await db.query(
        `INSERT INTO tl_person (id, name, created_at, updated_at)
         VALUES ('p1', 'Person A', $1, $1), ('p2', 'Person B', $1, $1)`,
        [NOW],
      );
      await db.query(
        `INSERT INTO tl_board (id, name, position, functional_contact_id, backend_contact_id,
                               frontend_contact_id, created_at, updated_at)
         VALUES ('b1', 'Board', 1000, 'p1', 'p1', 'p2', $1, $1)`,
        [NOW],
      );
      await expect(
        db.query(`UPDATE tl_board SET backend_contact_id = 'nobody' WHERE id = 'b1'`),
      ).rejects.toThrow(/foreign key/);

      await db.query(`DELETE FROM tl_person WHERE id = 'p1'`);
      expect(await db.query(`SELECT ${CONTACTS.join(', ')} FROM tl_board WHERE id = 'b1'`)).toEqual(
        [{ functional_contact_id: null, backend_contact_id: null, frontend_contact_id: 'p2' }],
      );
    } finally {
      await db.close();
    }
  });
});
