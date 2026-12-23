// db/migrations/0011_timelines.sql, run against a store that already holds a
// cockpit snapshot -- the database production has.
//
// What it must do, each of which a plausible version would get wrong:
//
//   * create every Timelines table EMPTY except the one tl_workspace row, and
//     leave the snapshot's meta untouched (nothing here is snapshot content);
//   * keep tl_board_quotation free of any foreign key to `project`, because
//     writeSnapshot deletes every project row on every autosave: a cascade would
//     wipe the links, a plain key would fail the save;
//   * enforce the row shape in storage: a level-1 row has no parent and every
//     other row has one, statuses and dependency types are the known lists,
//     effort is on the 0 / 0.5 / 1..30 scale in tenths, dates are ordered;
//   * keep `num` unique among LIVE rows only, so a deleted row frees its number;
//   * cascade a board's rows, dependencies, baselines and links away with it.
//
// Built from the migration files themselves, not from db/schema.sql.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, type PgDatabase } from '../pg.ts';

const MIGRATION_0011 = '0011_timelines';
const NOW = '2026-12-18T20:00:00.000Z';

async function applyOne(db: PgDatabase, id: string): Promise<void> {
  const found = migrationFiles().find((m) => m.id === id);
  if (!found) throw new Error(`no migration ${id} -- has it been renamed?`);
  await db.script(readFileSync(found.file, 'utf8'));
}

/** Every migration up to and including 0011. */
async function through0011(): Promise<PgDatabase> {
  const db = await connect();
  for (const { id } of migrationFiles()) {
    if (id > MIGRATION_0011) break;
    await applyOne(db, id);
  }
  return db;
}

async function board(db: PgDatabase, id = 'b-1'): Promise<void> {
  await db.query(
    `INSERT INTO tl_board (id, name, position, created_at, updated_at)
     VALUES ($1, 'Harbour Intake', 1000, $2, $2)`,
    [id, NOW],
  );
}

function row(
  db: PgDatabase,
  values: { id: string; parent?: string | null; level: number; num: number } & Record<
    string,
    unknown
  >,
) {
  const { id, parent = null, level, num, ...rest } = values;
  const extraCols = Object.keys(rest);
  const cols = [
    'id',
    'board_id',
    'parent_id',
    'level',
    'position',
    'num',
    'created_at',
    'updated_at',
  ]
    .concat(extraCols)
    .join(', ');
  const params = [id, 'b-1', parent, level, 1000, num, NOW, NOW, ...Object.values(rest)];
  const marks = params.map((_, i) => `$${i + 1}`).join(', ');
  return db.query(`INSERT INTO tl_row (${cols}) VALUES (${marks})`, params);
}

describe('0011 adds the Timelines store beside an existing snapshot', () => {
  it('creates every table empty except the workspace row, and leaves meta alone', async () => {
    const db = await connect();
    try {
      for (const { id } of migrationFiles()) {
        if (id >= MIGRATION_0011) break;
        await applyOne(db, id);
      }
      await db.query(
        `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
         VALUES (1, 16, 'test', $1, $1, 'Q4.26', 7)`,
        [NOW],
      );
      await applyOne(db, MIGRATION_0011);
      for (const table of [
        'tl_area',
        'tl_person',
        'tl_budget_group',
        'tl_board',
        'tl_row',
        'tl_dependency',
        'tl_baseline',
        'tl_baseline_row',
        'tl_board_quotation',
        'tl_change',
        'tl_op',
      ]) {
        expect(await db.query(`SELECT * FROM ${table}`), table).toEqual([]);
      }
      expect(await db.query('SELECT id, rev, timezone FROM tl_workspace')).toEqual([
        { id: 'default', rev: 0, timezone: 'Europe/Rome' },
      ]);
      expect(await db.query('SELECT schema_version, revision FROM meta')).toEqual([
        { schema_version: 16, revision: 7 },
      ]);
    } finally {
      await db.close();
    }
  });

  it('links a board to any quotation id, with no foreign key to project', async () => {
    const db = await through0011();
    try {
      await board(db);
      await db.query(
        `INSERT INTO tl_board_quotation (board_id, project_id, position, linked_at)
         VALUES ('b-1', 'no-such-project', 0, $1)`,
        [NOW],
      );
      const fks = await db.query<{ ref: string }>(
        `SELECT ccu.table_name AS ref
           FROM information_schema.table_constraints tc
           JOIN information_schema.constraint_column_usage ccu
             ON tc.constraint_name = ccu.constraint_name
          WHERE tc.table_name = 'tl_board_quotation' AND tc.constraint_type = 'FOREIGN KEY'`,
      );
      expect(fks.map((f) => f.ref)).toEqual(['tl_board']);
    } finally {
      await db.close();
    }
  });

  it('enforces the row shape in storage', async () => {
    const db = await through0011();
    try {
      await board(db);
      await row(db, { id: 'g', level: 1, num: 1 });
      await row(db, { id: 'i', parent: 'g', level: 2, num: 2 });
      await expect(row(db, { id: 'x1', level: 2, num: 3 })).rejects.toThrow(/check/i);
      await expect(row(db, { id: 'x2', parent: 'g', level: 1, num: 4 })).rejects.toThrow(/check/i);
      await expect(row(db, { id: 'x3', parent: 'i', level: 4, num: 5 })).rejects.toThrow(/check/i);
      await expect(
        row(db, { id: 'x4', parent: 'g', level: 2, num: 6, status: 'blocked' }),
      ).rejects.toThrow(/check/i);
      await expect(
        row(db, { id: 'x5', parent: 'g', level: 2, num: 7, effort_tenths: 7 }),
      ).rejects.toThrow(/check/i);
      await expect(
        row(db, { id: 'x6', parent: 'g', level: 2, num: 8, effort_tenths: 310 }),
      ).rejects.toThrow(/check/i);
      await row(db, { id: 'ok5', parent: 'g', level: 2, num: 9, effort_tenths: 5 });
      await row(db, { id: 'ok300', parent: 'g', level: 2, num: 10, effort_tenths: 300 });
      await expect(
        row(db, {
          id: 'x7',
          parent: 'g',
          level: 2,
          num: 11,
          start_date: '2026-12-10',
          end_date: '2026-12-09',
        }),
      ).rejects.toThrow(/check/i);
      await expect(row(db, { id: 'x8', parent: 'g', level: 2, num: 12, pct: 101 })).rejects.toThrow(
        /check/i,
      );
    } finally {
      await db.close();
    }
  });

  it('keeps num unique among live rows only', async () => {
    const db = await through0011();
    try {
      await board(db);
      await row(db, { id: 'g', level: 1, num: 1 });
      await row(db, { id: 'a', parent: 'g', level: 2, num: 2 });
      await expect(row(db, { id: 'b', parent: 'g', level: 2, num: 2 })).rejects.toThrow(
        /duplicate|unique/i,
      );
      await db.query("UPDATE tl_row SET deleted_at = $1 WHERE id = 'a'", [NOW]);
      await row(db, { id: 'b', parent: 'g', level: 2, num: 2 });
    } finally {
      await db.close();
    }
  });

  it('refuses a self-dependency, an unknown type and a duplicate pair', async () => {
    const db = await through0011();
    try {
      await board(db);
      await row(db, { id: 'g', level: 1, num: 1 });
      await row(db, { id: 'a', parent: 'g', level: 2, num: 2 });
      await row(db, { id: 'b', parent: 'g', level: 2, num: 3 });
      const dep = (id: string, pred: string, succ: string, type = 'FS', lag = 0) =>
        db.query(
          `INSERT INTO tl_dependency (id, board_id, pred_id, succ_id, type, lag_days, created_at, updated_at)
           VALUES ($1, 'b-1', $2, $3, $4, $5, $6, $6)`,
          [id, pred, succ, type, lag, NOW],
        );
      await dep('d1', 'a', 'b', 'SS', -2);
      await expect(dep('d2', 'a', 'a')).rejects.toThrow(/check/i);
      await expect(dep('d3', 'b', 'a', 'XX')).rejects.toThrow(/check/i);
      await expect(dep('d4', 'a', 'b')).rejects.toThrow(/duplicate|unique/i);
      await expect(dep('d5', 'b', 'a', 'FS', 400)).rejects.toThrow(/check/i);
    } finally {
      await db.close();
    }
  });

  it('cascades rows, dependencies, baselines and links away with their board', async () => {
    const db = await through0011();
    try {
      await board(db);
      await row(db, { id: 'g', level: 1, num: 1 });
      await row(db, { id: 'a', parent: 'g', level: 2, num: 2 });
      await row(db, { id: 'b', parent: 'g', level: 2, num: 3 });
      await db.query(
        `INSERT INTO tl_dependency (id, board_id, pred_id, succ_id, created_at, updated_at)
         VALUES ('d1', 'b-1', 'a', 'b', $1, $1)`,
        [NOW],
      );
      await db.query(
        `INSERT INTO tl_baseline (id, board_id, name, created_at) VALUES ('bl', 'b-1', 'Kick-off', $1)`,
        [NOW],
      );
      await db.query(
        `INSERT INTO tl_baseline_row (baseline_id, row_id, status, pct) VALUES ('bl', 'a', 'done', 100)`,
      );
      await db.query(
        `INSERT INTO tl_board_quotation (board_id, project_id, position, linked_at)
         VALUES ('b-1', 'p-1', 0, $1)`,
        [NOW],
      );
      await db.query("DELETE FROM tl_board WHERE id = 'b-1'");
      for (const table of [
        'tl_row',
        'tl_dependency',
        'tl_baseline',
        'tl_baseline_row',
        'tl_board_quotation',
      ]) {
        expect(await db.query(`SELECT * FROM ${table}`), table).toEqual([]);
      }
    } finally {
      await db.close();
    }
  });
});
