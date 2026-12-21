// tl_person_email (migration 0013) against a real PGlite store: the one-person
// write the People page makes, the CHECK that backs the domain rule, the
// cascade, and the importer's top-up. Names and addresses are invented.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import {
  executeEmailTopUp,
  planEmailTopUp,
  readPersonEmails,
  setPersonEmail,
} from './personEmail.ts';
import { readWorkspace } from './timelines.ts';

const NOW = '2026-12-21T10:00:00.000Z';
const A = 'person-aaaa';
const B = 'person-bbbb';
const C = 'person-cccc';

let db: PgDatabase;
beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.script('DELETE FROM tl_person_email; DELETE FROM tl_person;');
  for (const [id, name] of [
    [A, 'Person A'],
    [B, 'Person B'],
    [C, 'Person C'],
  ]) {
    await db.query(
      `INSERT INTO tl_person (id, name, created_at, updated_at) VALUES ($1, $2, $3, $3)`,
      [id, name, NOW],
    );
  }
});

const set = (personId: string, email: string | null, actor: string | null = 'auth0|editor') =>
  setPersonEmail(db, { personId, email, actor, now: NOW });

describe('setPersonEmail', () => {
  it('sets, reads back, updates and clears one address', async () => {
    expect(await set(A, 'a@example.test')).toBe('set');
    expect(await readPersonEmails(db)).toEqual({ [A]: 'a@example.test' });
    expect(await set(A, 'a@example.test')).toBe('unchanged');
    expect(await set(A, 'a2@example.test')).toBe('set');
    expect(await readPersonEmails(db)).toEqual({ [A]: 'a2@example.test' });
    expect(await set(A, null)).toBe('cleared');
    expect(await readPersonEmails(db)).toEqual({});
    expect(await set(A, null)).toBe('unchanged');
  });

  it('records who set the current value', async () => {
    await set(B, 'b@example.test', 'auth0|someone');
    const [row] = await db.query<{ updated_by: string; updated_at: string }>(
      'SELECT updated_by, updated_at FROM tl_person_email WHERE person_id = $1',
      [B],
    );
    expect(row).toEqual({ updated_by: 'auth0|someone', updated_at: NOW });
  });

  it('answers not-found for a person who does not exist, writing nothing', async () => {
    expect(await set('person-gone', 'x@example.test')).toBe('not-found');
    expect(await readPersonEmails(db)).toEqual({});
  });

  it('writes nothing to the feed and leaves the workspace rev alone', async () => {
    const before = await readWorkspace(db);
    await set(A, 'a@example.test');
    const after = await readWorkspace(db);
    expect(after.wrev).toBe(before.wrev);
    expect(await db.query('SELECT 1 FROM tl_change')).toEqual([]);
    expect(JSON.stringify(after)).not.toContain('@');
  });
});

describe('the table itself', () => {
  it('goes with its person', async () => {
    await set(A, 'a@example.test');
    await set(B, 'b@example.test');
    await db.query('DELETE FROM tl_person WHERE id = $1', [A]);
    expect(await readPersonEmails(db)).toEqual({ [B]: 'b@example.test' });
  });

  it.each([
    ['upper case', 'A@example.test'],
    ['padding', ' a@example.test'],
    ['no @', 'a.example.test'],
    ['inner space', 'a b@example.test'],
    ['past 254 characters', `${'a'.repeat(250)}@example.test`],
  ])('refuses %s even written directly', async (_, email) => {
    await expect(
      db.query('INSERT INTO tl_person_email (person_id, email, updated_at) VALUES ($1, $2, $3)', [
        A,
        email,
        NOW,
      ]),
    ).rejects.toThrow();
  });
});

describe('planEmailTopUp', () => {
  it('keeps valid addresses by name, counts owners without one, warns by name only', () => {
    const plan = planEmailTopUp([
      { name: ' Person A ', email: ' A@Example.Test ' },
      { name: 'Person B', email: '' },
      { name: 'Person C' },
      { name: 'Person D', email: 'Person D <d@example.test>' },
      { name: 'person a', email: 'dup@example.test' },
      { name: '', email: 'nobody@example.test' },
      { name: 'Person E', email: 'shared@example.test' },
      { name: 'Person F', email: 'shared@example.test' },
      'not a record',
    ]);
    expect(plan.entries).toEqual([
      { name: 'Person A', key: 'person a', email: 'a@example.test' },
      { name: 'Person E', key: 'person e', email: 'shared@example.test' },
      { name: 'Person F', key: 'person f', email: 'shared@example.test' },
    ]);
    expect(plan.withoutEmail).toBe(2);
    expect(plan.warnings.map((w) => w.code)).toEqual([
      'email-invalid',
      'owner-duplicate',
      'owner-unnamed',
      'email-shared',
    ]);
    expect(plan.warnings.map((w) => w.message).join(' ')).not.toContain('@');
  });

  it('is empty for a file with no owners', () => {
    expect(planEmailTopUp(undefined)).toEqual({ entries: [], withoutEmail: 0, warnings: [] });
  });
});

describe('executeEmailTopUp', () => {
  const plan = planEmailTopUp([
    { name: 'Person A', email: 'a@example.test' },
    { name: 'PERSON B', email: 'b-file@example.test' },
    { name: 'Person C', email: 'c@example.test' },
    { name: 'Person Z', email: 'z@example.test' },
  ]);

  it('fills in missing addresses, keeps a different stored one, reports the unmatched', async () => {
    await set(B, 'b-app@example.test');
    await set(C, 'c@example.test');
    const out = await executeEmailTopUp(db, plan, { now: NOW });
    expect(out).toEqual({
      dryRun: false,
      added: ['Person A'],
      unchanged: 1,
      kept: ['PERSON B'],
      unmatched: ['Person Z'],
    });
    expect(await readPersonEmails(db)).toEqual({
      [A]: 'a@example.test',
      [B]: 'b-app@example.test',
      [C]: 'c@example.test',
    });
    const [row] = await db.query<{ updated_by: string | null }>(
      'SELECT updated_by FROM tl_person_email WHERE person_id = $1',
      [A],
    );
    expect(row.updated_by).toBeNull();
  });

  it('a dry run reports the same and writes nothing', async () => {
    const out = await executeEmailTopUp(db, plan, { now: NOW, dryRun: true });
    expect(out.dryRun).toBe(true);
    expect(out.added).toEqual(['Person A', 'PERSON B', 'Person C']);
    expect(await readPersonEmails(db)).toEqual({});
  });

  it('a second run changes nothing', async () => {
    await executeEmailTopUp(db, plan, { now: NOW });
    const again = await executeEmailTopUp(db, plan, { now: NOW });
    expect(again.added).toEqual([]);
    expect(again.unchanged).toBe(3);
  });
});
