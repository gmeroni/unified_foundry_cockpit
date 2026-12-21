// Reading and writing tl_person_email (db/migrations/0013_person_email.sql):
// the one-person write the People page makes, the map it reads, and the
// importer's top-up from the planning tool's owner records.
//
// NOTHING HERE TOUCHES THE FEED. No tl_change row, no workspace rev bump: the
// feed goes to every Project Planning viewer, and the table exists apart from
// tl_person so an address can never ride along. Who set the current value is
// `updated_by`; the importer leaves it NULL, as its other writes do.
//
// THE TOP-UP NEVER OVERWRITES. Production was imported before emails were
// kept, so `node scripts/timelines-import.mjs --emails-only` fills in the
// addresses for people who exist and have none. An address already stored is
// left alone even when the file disagrees: someone may have corrected it on
// the People page, and the file is the older of the two. The report counts
// those and names the people; it never prints an address.
//
// PORTABLE: runs under bare `node` like everything under db/ (relative `.ts`
// imports only; src/domain/personEmail.ts is import-free).

import type { PgConnection, PgDatabase, Queryable } from './pg.ts';
import { normaliseEmail, type PersonEmails } from '../src/domain/personEmail.ts';

/** Every stored address, by person id. */
export async function readPersonEmails(db: Queryable): Promise<PersonEmails> {
  const rows = await db.query<{ person_id: string; email: string }>(
    'SELECT person_id, email FROM tl_person_email ORDER BY person_id',
  );
  const out: PersonEmails = {};
  for (const r of rows) out[r.person_id] = r.email;
  return out;
}

export type SetPersonEmailResult = 'set' | 'cleared' | 'unchanged' | 'not-found';

export interface SetPersonEmailInput {
  personId: string;
  /** Already normalised (src/domain/personEmail.ts), or null to clear. */
  email: string | null;
  /** The app_user sub making the change. */
  actor: string | null;
  now: string;
}

/**
 * Set or clear one person's address, in one transaction.
 *
 * The person row is locked FOR KEY SHARE first -- the lock the foreign key
 * would take anyway -- so a person.delete racing this either finishes first
 * (and this answers not-found) or waits for it, never a constraint error.
 */
export async function setPersonEmail(
  db: PgDatabase,
  input: SetPersonEmailInput,
): Promise<SetPersonEmailResult> {
  return db.transact(async (tx) => {
    const person = await tx.query<{ id: string }>(
      'SELECT id FROM tl_person WHERE id = $1 FOR KEY SHARE',
      [input.personId],
    );
    if (person.length === 0) return 'not-found';
    const held = await tx.query<{ email: string }>(
      'SELECT email FROM tl_person_email WHERE person_id = $1',
      [input.personId],
    );
    const before = held[0]?.email ?? null;
    if (before === input.email) return 'unchanged';
    if (input.email === null) {
      await tx.query('DELETE FROM tl_person_email WHERE person_id = $1', [input.personId]);
      return 'cleared';
    }
    await tx.query(
      `INSERT INTO tl_person_email (person_id, email, updated_at, updated_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (person_id)
       DO UPDATE SET email = EXCLUDED.email, updated_at = EXCLUDED.updated_at,
                     updated_by = EXCLUDED.updated_by`,
      [input.personId, input.email, input.now, input.actor],
    );
    return 'set';
  });
}

// ---------------------------------------------------------------------------
// Importer top-up
// ---------------------------------------------------------------------------

export interface EmailTopUpEntry {
  /** The owner's name as the file spells it, trimmed. */
  name: string;
  /** lower(name): how tl_person is matched, the same key planImport uses. */
  key: string;
  email: string;
}

export interface EmailTopUpWarning {
  code: 'owner-unnamed' | 'owner-duplicate' | 'email-invalid' | 'email-shared';
  /** Names the owner, never the address. */
  message: string;
}

export interface EmailTopUpPlan {
  entries: EmailTopUpEntry[];
  /** Owners with no email at all: not a warning, just a count. */
  withoutEmail: number;
  warnings: EmailTopUpWarning[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * The addresses in an export's `owners`, checked. Pure.
 *
 * An invalid address is skipped with a warning naming the owner; a repeated
 * name keeps the first record (planImport's rule); one address on two names is
 * kept for both but warned about, since that is usually a paste error.
 */
export function planEmailTopUp(owners: unknown): EmailTopUpPlan {
  const entries: EmailTopUpEntry[] = [];
  const warnings: EmailTopUpWarning[] = [];
  const seen = new Set<string>();
  const byEmail = new Map<string, string[]>();
  let withoutEmail = 0;
  for (const o of Array.isArray(owners) ? owners : []) {
    if (!isRecord(o)) continue;
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    if (name === '') {
      warnings.push({ code: 'owner-unnamed', message: 'An owner has no name; skipped.' });
      continue;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      warnings.push({
        code: 'owner-duplicate',
        message: `Owner "${name}" appears twice (ignoring case); the first one is kept.`,
      });
      continue;
    }
    seen.add(key);
    if (typeof o.email !== 'string' || o.email.trim() === '') {
      withoutEmail += 1;
      continue;
    }
    const email = normaliseEmail(o.email);
    if (email === null) {
      warnings.push({
        code: 'email-invalid',
        message: `Owner "${name}": the email is not one address; skipped.`,
      });
      continue;
    }
    entries.push({ name, key, email });
    byEmail.set(email, [...(byEmail.get(email) ?? []), name]);
  }
  for (const names of byEmail.values()) {
    if (names.length > 1) {
      warnings.push({
        code: 'email-shared',
        message: `${names.map((n) => `"${n}"`).join(' and ')} have the same email; kept for each.`,
      });
    }
  }
  return { entries, withoutEmail, warnings };
}

export interface EmailTopUpResult {
  dryRun: boolean;
  /** Names that got an address. */
  added: string[];
  /** Already held exactly this address. */
  unchanged: number;
  /** Already held a DIFFERENT address, which was kept. */
  kept: string[];
  /** No tl_person by that name. */
  unmatched: string[];
}

class DryRunRollback extends Error {}

async function topUp(
  tx: PgConnection,
  plan: EmailTopUpPlan,
  now: string,
  dryRun: boolean,
): Promise<EmailTopUpResult> {
  const people = await tx.query<{ id: string; k: string; email: string | null }>(
    `SELECT p.id, lower(p.name) AS k, e.email
       FROM tl_person p LEFT JOIN tl_person_email e ON e.person_id = p.id
        FOR KEY SHARE OF p`,
  );
  const byKey = new Map(people.map((p) => [p.k, p]));
  const result: EmailTopUpResult = { dryRun, added: [], unchanged: 0, kept: [], unmatched: [] };
  const ids: string[] = [];
  const emails: string[] = [];
  for (const entry of plan.entries) {
    const person = byKey.get(entry.key);
    if (person === undefined) result.unmatched.push(entry.name);
    else if (person.email === entry.email) result.unchanged += 1;
    else if (person.email !== null) result.kept.push(entry.name);
    else {
      result.added.push(entry.name);
      ids.push(person.id);
      emails.push(entry.email);
    }
  }
  if (ids.length > 0) {
    await tx.query(
      `INSERT INTO tl_person_email (person_id, email, updated_at, updated_by)
       SELECT id, email, $3, NULL FROM unnest($1::text[], $2::text[]) AS t (id, email)
       ON CONFLICT (person_id) DO NOTHING`,
      [ids, emails, now],
    );
  }
  return result;
}

/** Write the top-up in ONE transaction; a dry run is the same work rolled back. */
export async function executeEmailTopUp(
  db: PgDatabase,
  plan: EmailTopUpPlan,
  opts: { now: string; dryRun?: boolean },
): Promise<EmailTopUpResult> {
  const dryRun = opts.dryRun === true;
  let result: EmailTopUpResult | undefined;
  try {
    await db.transact(async (tx) => {
      result = await topUp(tx, plan, opts.now, dryRun);
      if (dryRun) throw new DryRunRollback();
    });
  } catch (e) {
    if (!(e instanceof DryRunRollback)) throw e;
  }
  return result as EmailTopUpResult;
}
