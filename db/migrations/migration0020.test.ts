// db/migrations/0020_app_user_email_verified.sql, run on top of the 0019-or-
// earlier state a preview deployment finds when it migrates production.
//
//   * existing rows gain `email_verified = false`;
//   * an INSERT written by the older code, which does not name the column,
//     still succeeds and reads as unverified;
//   * the column refuses NULL.
//
// Built from the migration files themselves, not from db/schema.sql.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connect, migrationFiles, type PgDatabase } from '../pg.ts';

const THIS = '0020_app_user_email_verified';

async function applyBefore(db: PgDatabase): Promise<void> {
  for (const { id, file } of migrationFiles()) {
    if (id >= THIS) break;
    await db.script(readFileSync(file, 'utf8'));
  }
}

async function applyThis(db: PgDatabase): Promise<void> {
  const file = migrationFiles().find((m) => m.id === THIS);
  if (file === undefined) throw new Error(`${THIS} is missing`);
  await db.script(readFileSync(file.file, 'utf8'));
}

const T = '2026-12-31T10:00:00.000Z';
const OLD_INSERT = `INSERT INTO app_user (sub, email, role, created_at, updated_at, updated_by, last_seen_at, revoked_at)
                    VALUES ($1, $2, 'pending', $3, $3, NULL, $3, NULL)`;

describe('0020 adds app_user.email_verified', () => {
  it('backfills existing rows as unverified, keeps old inserts working, refuses NULL', async () => {
    const db = await connect();
    try {
      await applyBefore(db);
      await db.query(OLD_INSERT, ['auth0|before', 'before@example.test', T]);
      await applyThis(db);

      const rows = await db.query<{ sub: string; email_verified: boolean }>(
        'SELECT sub, email_verified FROM app_user ORDER BY sub',
      );
      expect(rows).toEqual([{ sub: 'auth0|before', email_verified: false }]);

      // Production's older code, unaware of the column, during a preview's life.
      await db.query(OLD_INSERT, ['auth0|after', 'after@example.test', T]);
      const [after] = await db.query<{ email_verified: boolean }>(
        `SELECT email_verified FROM app_user WHERE sub = 'auth0|after'`,
      );
      expect(after?.email_verified).toBe(false);

      await expect(
        db.query(`UPDATE app_user SET email_verified = NULL WHERE sub = 'auth0|after'`),
      ).rejects.toThrow(/null/i);
    } finally {
      await db.close();
    }
  });
});
