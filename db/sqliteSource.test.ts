// The pre-Postgres file, read through the CURRENT schema's mapper.
//
// THE HOLE THIS FILLS. `db/migration0003.test.ts` already opens a throwaway
// SQLite file, but it only ever asks for the derived `resource_quarter` rows --
// so nothing anywhere exercised the SQLite source through the project mapper,
// and the suite stayed green while `npm run push:live` was broken.
//
// It broke because `project.archived` (schema v11) postdates the file: `SELECT
// *` returns rows with no such key, `db/snapshot.ts`'s `archived: r.archived`
// reads `undefined`, and `writeSnapshot` then offers that to a `boolean NOT
// NULL` column. Measured against the real `data/cockpit.db` before the fix: 23
// of 23 projects came out `archived: undefined`.
//
// Every table is created here WITHOUT the columns the file predates, which is
// the point -- a fixture built from today's `db/schema.sql` would have the
// column and could not reproduce anything.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assembleSnapshot } from './snapshot.ts';
import { openSqliteSource } from './sqliteSource.ts';

let dir: string;
let file: string;

/** The pre-v11 `project` table: twelve columns, ending at `credit_wo`. */
const LEGACY_PROJECT_DDL = `
  CREATE TABLE project (
    id text PRIMARY KEY, seq integer NOT NULL, name text NOT NULL,
    description text NOT NULL, ord integer NOT NULL, created_at text NOT NULL,
    funding_source text NOT NULL, secondary_source text, secondary_pct real,
    descoped integer NOT NULL, client_estimate real, credit_wo text)`;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'sqlite-source-'));
  file = path.join(dir, 'legacy.db');
  const write = new DatabaseSync(file);
  try {
    write.exec(
      `CREATE TABLE meta (id integer PRIMARY KEY, schema_version integer NOT NULL,
         app_name text NOT NULL, created_at text NOT NULL, updated_at text NOT NULL,
         period_label text NOT NULL, revision integer NOT NULL);
       CREATE TABLE period_month (seq integer PRIMARY KEY, month_key text NOT NULL);
       CREATE TABLE estimate_month (seq integer PRIMARY KEY, month_key text NOT NULL);
       CREATE TABLE skill_profile (id text PRIMARY KEY, seq integer NOT NULL,
         name text NOT NULL, premium_flex integer NOT NULL, ord integer NOT NULL);
       CREATE TABLE resource (id text PRIMARY KEY, seq integer NOT NULL, name text NOT NULL,
         area text NOT NULL, skill_profile_id text NOT NULL, ord integer NOT NULL);
       CREATE TABLE allocation (resource_id text NOT NULL, week_key text NOT NULL,
         fte real NOT NULL, seq integer NOT NULL, PRIMARY KEY (resource_id, week_key));
       CREATE TABLE sow (code text PRIMARY KEY, seq integer NOT NULL, label text,
         override_value real, ord integer NOT NULL);
       ${LEGACY_PROJECT_DDL};
       CREATE TABLE project_estimate_month (project_id text NOT NULL, seq integer NOT NULL,
         month_key text NOT NULL, PRIMARY KEY (project_id, month_key));
       CREATE TABLE project_wo (project_id text NOT NULL, seq integer NOT NULL,
         quarter_key text NOT NULL, sow_code text NOT NULL, PRIMARY KEY (project_id, quarter_key));
       CREATE TABLE estimate_row (id text PRIMARY KEY, seq integer NOT NULL,
         project_id text NOT NULL, role_label text NOT NULL, skill_profile_id text NOT NULL,
         ord integer NOT NULL, rate_override real);
       CREATE TABLE estimate (row_id text NOT NULL, month_key text NOT NULL, fte real NOT NULL,
         seq integer NOT NULL, PRIMARY KEY (row_id, month_key));
       CREATE TABLE rate_config (id integer PRIMARY KEY, currency text NOT NULL,
         baseline_threshold_md real NOT NULL, baseline_rate real NOT NULL,
         flex_simple_rate real NOT NULL, flex_premium_rate real NOT NULL,
         new_flex_simple_rate real NOT NULL, new_flex_premium_rate real NOT NULL);
       CREATE TABLE business_day_override (month_key text PRIMARY KEY, seq integer NOT NULL,
         business_days integer NOT NULL)`,
    );
    write
      .prepare(
        `INSERT INTO meta VALUES (1, 10, 'legacy', '2026-07-01T00:00:00.000Z',
           '2026-07-01T00:00:00.000Z', 'Q3.26', 7)`,
      )
      .run();
    write.prepare('INSERT INTO period_month VALUES (?, ?)').run(0, '2026-07');
    write.prepare('INSERT INTO estimate_month VALUES (?, ?)').run(0, '2026-07');
    write.prepare('INSERT INTO skill_profile VALUES (?, ?, ?, ?, ?)').run('sp-1', 0, 'Eng', 0, 0);
    write
      .prepare('INSERT INTO rate_config VALUES (1, ?, ?, ?, ?, ?, ?, ?)')
      .run('EUR', 400, 800, 500, 1100, 380, 900);
    // Two projects, one of them descoped — so the boolean CONVERSION and the
    // column DEFAULT are distinguishable in the same read.
    write
      .prepare('INSERT INTO project VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(
        'p-1',
        0,
        'Live',
        '',
        0,
        '2026-01-01T00:00:00.000Z',
        'EOS Core',
        null,
        null,
        0,
        null,
        null,
      );
    write
      .prepare('INSERT INTO project VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(
        'p-2',
        1,
        'Cut',
        '',
        1,
        '2026-01-01T00:00:00.000Z',
        'EOS Core',
        null,
        null,
        1,
        null,
        null,
      );
    for (const id of ['p-1', 'p-2']) {
      write.prepare('INSERT INTO project_estimate_month VALUES (?, ?, ?)').run(id, 0, '2026-07');
    }
  } finally {
    write.close();
  }
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('a column the pre-Postgres file predates', () => {
  it('presents project.archived as false, not undefined', async () => {
    const source = openSqliteSource(file);
    try {
      const { data } = await assembleSnapshot(source);
      expect(data.projects).toHaveLength(2);
      // `false`, not `undefined`: the value db/migrations/0004_project_archived.sql's
      // `DEFAULT false` writes on the other path into the same schema. Both
      // paths have to agree, and this is what pins that they do.
      for (const p of data.projects) {
        expect(p.archived).toBe(false);
        expect(typeof p.archived).toBe('boolean');
      }
    } finally {
      source.close();
    }
  });

  it('still converts the booleans the file does have', async () => {
    // The default must not shadow the conversion: `descoped` is INTEGER 0/1 in
    // this file and has to arrive as a real boolean, per project.
    const source = openSqliteSource(file);
    try {
      const { data } = await assembleSnapshot(source);
      const byId = new Map(data.projects.map((p) => [p.id, p]));
      expect(byId.get('p-1')!.descoped).toBe(false);
      expect(byId.get('p-2')!.descoped).toBe(true);
    } finally {
      source.close();
    }
  });

  it('adds the column to project rows ONLY, so a cell-by-cell diff stays honest', async () => {
    // A default keyed by column name instead of by table would staple
    // `archived` onto every table in the file, and `npm run check:fidelity`
    // compares the two stores cell by cell, per table.
    const source = openSqliteSource(file);
    try {
      const sows = await source.query<Record<string, unknown>>('SELECT * FROM sow ORDER BY seq');
      const skills = await source.query<Record<string, unknown>>(
        'SELECT * FROM skill_profile ORDER BY seq',
      );
      const projects = await source.query<Record<string, unknown>>(
        'SELECT * FROM project ORDER BY seq',
      );
      expect(sows.every((r) => !('archived' in r))).toBe(true);
      expect(skills.every((r) => !('archived' in r))).toBe(true);
      expect(projects.every((r) => 'archived' in r)).toBe(true);
    } finally {
      source.close();
    }
  });

  it('leaves a file that DOES carry the column alone', async () => {
    // The default only ever ADDS a missing key. A future source with a real
    // `archived` keeps its own value — converted, because SQLite stores it 0/1.
    const withCol = path.join(dir, 'with-archived.db');
    const write = new DatabaseSync(withCol);
    try {
      write.exec(
        `${LEGACY_PROJECT_DDL.replace('credit_wo text)', 'credit_wo text, archived integer NOT NULL)')}`,
      );
      write
        .prepare('INSERT INTO project VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(
          'p-9',
          0,
          'Shelved',
          '',
          0,
          '2026-01-01T00:00:00.000Z',
          'EOS Core',
          null,
          null,
          0,
          null,
          null,
          1,
        );
    } finally {
      write.close();
    }

    const source = openSqliteSource(withCol);
    try {
      const rows = await source.query<{ archived: unknown }>('SELECT * FROM project ORDER BY seq');
      expect(rows[0]!.archived).toBe(true);
    } finally {
      source.close();
    }
  });
});

describe('a table the pre-Postgres file predates', () => {
  it('presents project_name EMPTY, which is what migration 0007 creates', async () => {
    // The file never recorded which names are standard, so there is nothing to
    // derive -- and without the table presented, READ_STATEMENTS' `project_name`
    // read would fail and take `npm run push:live` down with it.
    const source = openSqliteSource(file);
    try {
      expect(await source.query('SELECT * FROM project_name ORDER BY seq')).toEqual([]);
      expect((await assembleSnapshot(source)).data.projectNames).toEqual([]);
      expect(source.tableNames()).toContain('project_name');
      expect(() => source.query('SELECT count(*) FROM project_name')).toThrow(
        /DERIVED here, not stored/,
      );
    } finally {
      source.close();
    }
  });
});
