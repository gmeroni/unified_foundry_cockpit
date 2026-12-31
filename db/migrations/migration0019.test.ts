// db/migrations/0019_row_ado_unique.sql, run on top of the 0018 state -- the
// database a preview deployment finds when it migrates production.
//
//   * a clean store gains the index: a second live row on the same work item
//     is refused, a deleted row, another board and a row with no link are not;
//   * a store that already holds a duplicate is refused LOUDLY, naming the pair,
//     and the refused run leaves no index behind (migrations run in a transaction);
//   * schema_version does not move (tl_row is outside the snapshot).
//
// Built from the migration files themselves, not from db/schema.sql.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyMigrations, connect, migrationFiles, type PgDatabase } from '../pg.ts';

const FILE = '0019_row_ado_unique';
const BEFORE = '0018_board_presence';

async function apply(db: PgDatabase, upTo: string, after?: string): Promise<void> {
  for (const { id, file } of migrationFiles()) {
    if (id > upTo) break;
    if (after !== undefined && id <= after) continue;
    await db.script(readFileSync(file, 'utf8'));
  }
}

const T = '2026-12-31T10:00:00.000Z';

async function boardsAndGroup(db: PgDatabase): Promise<void> {
  for (const b of ['board-mig-0001', 'board-mig-0002']) {
    await db.query(
      `INSERT INTO tl_board (id, name, position, created_at, updated_at) VALUES ($1, 'Harbour', 1000, $2, $2)`,
      [b, T],
    );
  }
}

/** A level-1 row; `deleted` soft-deletes it. */
function row(
  db: PgDatabase,
  id: string,
  board: string,
  num: number,
  ado: number | null,
  deleted = false,
): Promise<unknown> {
  return db.query(
    `INSERT INTO tl_row (id, board_id, parent_id, level, position, num, name, ado_id, deleted_at, created_at, updated_at)
     VALUES ($1, $2, NULL, 1, $3, $3, 'Row', $4, $5, $6, $6)`,
    [id, board, num, ado, deleted ? T : null, T],
  );
}

const indexes = (db: PgDatabase) =>
  db.query<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes WHERE tablename = 'tl_row' AND indexname = 'tl_row_board_ado_key'`,
  );

describe('0019 makes a DevOps work item unique per board among live rows', () => {
  it('adds the index on a clean store and enforces it, partially', async () => {
    const db = await connect();
    try {
      await apply(db, BEFORE);
      await boardsAndGroup(db);
      await row(db, 'row-mig-0001', 'board-mig-0001', 1, 4242);
      await row(db, 'row-mig-0002', 'board-mig-0001', 2, 4242, true); // deleted: not counted
      await row(db, 'row-mig-0003', 'board-mig-0002', 1, 4242); // another board
      await row(db, 'row-mig-0004', 'board-mig-0001', 3, null);
      await row(db, 'row-mig-0005', 'board-mig-0001', 4, null);
      await apply(db, FILE, BEFORE);
      expect(await indexes(db)).toHaveLength(1);

      await expect(row(db, 'row-mig-0006', 'board-mig-0001', 5, 4242)).rejects.toThrow(
        /tl_row_board_ado_key/,
      );
      // Soft-deleting the holder frees the work item.
      await db.query(`UPDATE tl_row SET deleted_at = $1 WHERE id = 'row-mig-0001'`, [T]);
      await row(db, 'row-mig-0006', 'board-mig-0001', 5, 4242);
      // ...and restoring the old holder now collides.
      await expect(
        db.query(`UPDATE tl_row SET deleted_at = NULL WHERE id = 'row-mig-0001'`),
      ).rejects.toThrow(/tl_row_board_ado_key/);
    } finally {
      await db.close();
    }
  });

  it('refuses a store that already holds a duplicate, naming it, and leaves no index', async () => {
    const db = await connect();
    try {
      await apply(db, BEFORE);
      await boardsAndGroup(db);
      await row(db, 'row-mig-0001', 'board-mig-0001', 1, 4242);
      await row(db, 'row-mig-0002', 'board-mig-0001', 7, 4242);
      await row(db, 'row-mig-0003', 'board-mig-0002', 1, 5151);
      await row(db, 'row-mig-0004', 'board-mig-0002', 2, 5151);
      const sql = readFileSync(migrationFiles().find((m) => m.id === FILE)!.file, 'utf8');
      const run = db.transact((tx) => tx.script(sql));
      await expect(run).rejects.toThrow(
        /2 DevOps work item\(s\).*board board-mig-0001, ADO 4242, rows #1, #7/,
      );
      expect(await indexes(db)).toEqual([]);
    } finally {
      await db.close();
    }
  });

  it('is applied by applyMigrations and does not move schema_version', async () => {
    const db = await connect();
    try {
      const applied = await applyMigrations(db);
      expect(applied).toContain(FILE);
      expect(await indexes(db)).toHaveLength(1);
      const sql = readFileSync(migrationFiles().find((m) => m.id === FILE)!.file, 'utf8');
      expect(sql).not.toMatch(/UPDATE\s+meta/i);
    } finally {
      await db.close();
    }
  });
});
