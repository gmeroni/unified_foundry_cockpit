// db/migrations/0015_board_versions.sql, run on top of the 0014 state -- the
// database a preview deployment finds when it migrates production.
//
// What it must do, each of which a plausible version would get wrong:
//
//   * create tl_board_version and leave every existing table alone, so the
//     code production still runs keeps working while the table sits empty;
//   * cascade from tl_board, so purging a board takes its versions with it;
//   * refuse a `reason` other than 'session' or 'restore' in storage.
//
// Built from the migration files themselves, not from db/schema.sql.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, type PgDatabase } from '../pg.ts';

const NOW = '2026-12-22T09:00:00.000Z';

async function apply(db: PgDatabase, upTo: string, after?: string): Promise<void> {
  for (const { id, file } of migrationFiles()) {
    if (id > upTo) break;
    if (after !== undefined && id <= after) continue;
    await db.script(readFileSync(file, 'utf8'));
  }
}

async function aBoard(db: PgDatabase, id = 'b-1'): Promise<void> {
  await db.query(
    `INSERT INTO tl_board (id, name, position, created_at, updated_at)
     VALUES ($1, 'Harbour Intake', 1000, $2, $2)`,
    [id, NOW],
  );
}

const version = (db: PgDatabase, id: string, reason: string, boardId = 'b-1') =>
  db.query(
    `INSERT INTO tl_board_version (id, board_id, rev, taken_at, actor, reason, row_count, payload)
     VALUES ($1, $2, 3, $3, NULL, $4, 0, '{"rows":[]}'::jsonb)`,
    [id, boardId, NOW, reason],
  );

describe('0015 adds tl_board_version', () => {
  it('creates the table on a database that already holds boards, and changes nothing else', async () => {
    const db = await connect();
    try {
      await apply(db, '0014_dependency_strictness');
      await aBoard(db);
      const before = await db.query<{ table_name: string; n: number }>(
        `SELECT table_name, count(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' GROUP BY table_name ORDER BY table_name`,
      );
      await apply(db, '0015_board_versions', '0014_dependency_strictness');
      const after = await db.query<{ table_name: string; n: number }>(
        `SELECT table_name, count(*)::int AS n FROM information_schema.columns
          WHERE table_schema = 'public' GROUP BY table_name ORDER BY table_name`,
      );
      expect(after.filter((t) => t.table_name !== 'tl_board_version')).toEqual(before);
      expect(after.find((t) => t.table_name === 'tl_board_version')?.n).toBe(8);
      expect(await db.query('SELECT * FROM tl_board_version')).toEqual([]);
      expect(await db.query('SELECT id FROM tl_board')).toEqual([{ id: 'b-1' }]);
    } finally {
      await db.close();
    }
  });

  it("removes a board's versions when the board is deleted, and only that board's", async () => {
    const db = await connect();
    try {
      await apply(db, '0015_board_versions');
      await aBoard(db);
      await aBoard(db, 'b-2');
      await version(db, 'v-1', 'session');
      await version(db, 'v-2', 'restore');
      await version(db, 'v-3', 'session', 'b-2');
      await db.query("DELETE FROM tl_board WHERE id = 'b-1'");
      expect(await db.query('SELECT id FROM tl_board_version')).toEqual([{ id: 'v-3' }]);
    } finally {
      await db.close();
    }
  });

  it('accepts session and restore, and refuses any other reason or a missing board', async () => {
    const db = await connect();
    try {
      await apply(db, '0015_board_versions');
      await aBoard(db);
      await version(db, 'v-1', 'session');
      await version(db, 'v-2', 'restore');
      await expect(version(db, 'v-3', 'manual')).rejects.toThrow(/tl_board_version_reason_known/);
      await expect(version(db, 'v-4', '')).rejects.toThrow(/tl_board_version_reason_known/);
      await expect(version(db, 'v-5', 'session', 'b-none')).rejects.toThrow(/foreign key/);
    } finally {
      await db.close();
    }
  });
});
