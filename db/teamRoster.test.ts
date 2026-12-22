// The roster export's reads (db/teamRoster.ts) against a real PGlite store:
// quarter membership, roster order, skill names, and the name match to a
// Project Planning person's work email. Names and addresses are invented.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from './pg.ts';
import { readRosterEmails, readRosterForExport } from './teamRoster.ts';

const NOW = '2026-12-22T10:00:00.000Z';
const Q = 'Q1.27';
const OTHER = 'Q2.27';

let db: PgDatabase;
beforeAll(async () => {
  db = await openMemoryDb();
});
afterAll(async () => {
  await db.close();
});

let seq = 0;
async function resource(id: string, name: string, area: string, skill: string, quarters: string[]) {
  const s = seq++;
  await db.query(
    `INSERT INTO resource (id, seq, name, area, skill_profile_id, ord) VALUES ($1, $2, $3, $4, $5, $2)`,
    [id, s, name, area, skill],
  );
  for (const q of quarters) {
    await db.query(
      `INSERT INTO resource_quarter (resource_id, quarter_key, seq) VALUES ($1, $2, $3)`,
      [id, q, seq++],
    );
  }
}

async function person(id: string, name: string, fullName: string | null, email: string | null) {
  await db.query(
    `INSERT INTO tl_person (id, name, full_name, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)`,
    [id, name, fullName, NOW],
  );
  if (email !== null) {
    await db.query(
      `INSERT INTO tl_person_email (person_id, email, updated_at) VALUES ($1, $2, $3)`,
      [id, email, NOW],
    );
  }
}

beforeEach(async () => {
  seq = 0;
  await db.script(
    `DELETE FROM tl_person_email; DELETE FROM tl_person;
     DELETE FROM resource_quarter; DELETE FROM allocation; DELETE FROM resource;
     DELETE FROM skill_profile;`,
  );
  await db.query(
    `INSERT INTO skill_profile (id, seq, name, premium_flex, ord) VALUES
       ('sk-eng', 0, 'Engineer', false, 1), ('sk-ana', 1, 'Analyst', true, 0)`,
  );
});

describe('readRosterForExport', () => {
  it('returns only the quarter’s people, in roster order, with the skill name as role', async () => {
    await resource('r1', 'Person C', 'Delivery', 'sk-eng', [Q]);
    await resource('r2', 'Person A', 'Platform', 'sk-ana', [Q, OTHER]);
    await resource('r3', 'Person Other', 'Platform', 'sk-eng', [OTHER]);
    await resource('r4', 'Person B', 'Delivery', 'sk-ana', [Q]);
    expect(await readRosterForExport(db, Q)).toEqual([
      { id: 'r1', name: 'Person C', area: 'Delivery', role: 'Engineer', skillOrder: 1 },
      { id: 'r2', name: 'Person A', area: 'Platform', role: 'Analyst', skillOrder: 0 },
      { id: 'r4', name: 'Person B', area: 'Delivery', role: 'Analyst', skillOrder: 0 },
    ]);
  });

  it('returns [] for a quarter nobody is on', async () => {
    await resource('r1', 'Person A', 'Delivery', 'sk-eng', [OTHER]);
    expect(await readRosterForExport(db, Q)).toEqual([]);
  });
});

describe('readRosterEmails', () => {
  it('matches on full name first, case-insensitively and trimmed', async () => {
    await resource('r1', '  ana rossi ', 'Delivery', 'sk-eng', [Q]);
    await person('p1', 'Ana', 'Ana Rossi', 'ana@example.test');
    // A short name equal to the resource name loses to the full-name match.
    await person('p2', 'Ana Rossi', null, 'other@example.test');
    expect(await readRosterEmails(db, Q)).toEqual({ r1: 'ana@example.test' });
  });

  it('falls back to the short name, case-insensitively', async () => {
    await resource('r1', 'BRUNO', 'Delivery', 'sk-eng', [Q]);
    await person('p1', 'Bruno', 'Bruno Bianchi', 'bruno@example.test');
    expect(await readRosterEmails(db, Q)).toEqual({ r1: 'bruno@example.test' });
  });

  it('leaves an ambiguous full name blank rather than guessing', async () => {
    await resource('r1', 'Carla Verdi', 'Delivery', 'sk-eng', [Q]);
    await person('p1', 'Carla', 'Carla Verdi', 'carla1@example.test');
    await person('p2', 'Carla V', 'carla verdi', 'carla2@example.test');
    expect(await readRosterEmails(db, Q)).toEqual({});
  });

  it('leaves no match, and a match without an address, blank', async () => {
    await resource('r1', 'Dario', 'Delivery', 'sk-eng', [Q]);
    await resource('r2', 'Elena', 'Delivery', 'sk-eng', [Q]);
    await person('p1', 'Elena', null, null);
    expect(await readRosterEmails(db, Q)).toEqual({});
  });

  it('excludes another quarter’s people', async () => {
    await resource('r1', 'Fabio', 'Delivery', 'sk-eng', [OTHER]);
    await resource('r2', 'Gina', 'Delivery', 'sk-eng', [Q]);
    await person('p1', 'Fabio', null, 'fabio@example.test');
    await person('p2', 'Gina', null, 'gina@example.test');
    expect(await readRosterEmails(db, Q)).toEqual({ r2: 'gina@example.test' });
  });
});
