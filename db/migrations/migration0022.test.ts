// db/migrations/0022_scenario.sql, run on top of everything before it -- the
// database a preview deployment finds when it migrates production.
//
//   * the table exists, empty, with its constraints;
//   * schema_version does NOT move, so the deployed build keeps saving;
//   * it holds whole AppState documents as jsonb, round-tripped exactly;
//   * the snapshot tables are untouched.
//
// Built from the migration files themselves, not from db/schema.sql.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seedState } from '../../src/state/seed.ts';
import { connect, migrationFiles, type PgDatabase } from '../pg.ts';

const MIGRATION = '0022_scenario';

async function applyRange(db: PgDatabase, from: string | null, upTo: string): Promise<void> {
  for (const { id, file } of migrationFiles()) {
    if (id > upTo) break;
    if (from !== null && id <= from) continue;
    await db.script(readFileSync(file, 'utf8'));
  }
}

function previous(): string {
  const before = migrationFiles()
    .map((m) => m.id)
    .filter((id) => id < MIGRATION);
  return before[before.length - 1]!;
}

const T = '2026-12-31T10:00:00.000Z';

describe('0022 adds the scenario table', () => {
  it('is additive: an empty table, no schema_version change, snapshot rows untouched', async () => {
    const db = await connect();
    try {
      await applyRange(db, null, previous());
      await db.query(
        `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
         VALUES (1, 16, 'Cockpit', $1, $1, 'Q3.26', 7)`,
        [T],
      );
      const metaBefore = await db.query('SELECT * FROM meta');

      await applyRange(db, previous(), MIGRATION);

      expect(await db.query('SELECT * FROM scenario')).toEqual([]);
      expect(await db.query('SELECT * FROM meta')).toEqual(metaBefore);
    } finally {
      await db.close();
    }
  });

  it('stores whole plans as jsonb and enforces its constraints', async () => {
    const db = await connect();
    try {
      await applyRange(db, null, MIGRATION);
      const plan = seedState();
      const insert = (id: string, name: string, extra = '', params: unknown[] = []) =>
        db.query(
          `INSERT INTO scenario (id, name, created_by, created_at, updated_by, updated_at,
                                 base_fingerprint, base, plan ${extra ? `, ${extra}` : ''})
           VALUES ($1, $2, 'auth0|ann', $3, 'auth0|ann', $3, 'fp', $4::jsonb, $4::jsonb
                   ${params.map((_, i) => `, $${i + 5}`).join('')})`,
          [id, name, T, JSON.stringify(plan), ...params],
        );

      await insert('sc-0001', 'Two more engineers');
      const [row] = await db.query<{
        plan: unknown;
        rev: number;
        archived: boolean;
        description: string;
      }>('SELECT plan, rev, archived, description FROM scenario');
      const stored = typeof row!.plan === 'string' ? JSON.parse(row!.plan) : row!.plan;
      expect(stored).toEqual(JSON.parse(JSON.stringify(plan)));
      expect(row).toMatchObject({ rev: 1, archived: false, description: '' });

      await expect(insert('sc-0001', 'again')).rejects.toThrow(/scenario_pkey/);
      await expect(insert('sc-0002', ' padded')).rejects.toThrow(/scenario_name_trimmed/);
      await expect(insert('sc-0003', '')).rejects.toThrow(/scenario_name_trimmed/);
      await expect(insert('sc-0004', 'x'.repeat(81))).rejects.toThrow(/scenario_name_trimmed/);
      await expect(insert('sc-0005', 'ok', 'description', ['d'.repeat(601)])).rejects.toThrow(
        /scenario_description_length/,
      );
      await expect(insert('sc-0006', 'ok', 'rev', [0])).rejects.toThrow(/scenario_rev_positive/);
      await expect(insert('sc-0007', 'ok', 'applied_at', [T])).rejects.toThrow(
        /scenario_applied_together/,
      );
    } finally {
      await db.close();
    }
  });
});
