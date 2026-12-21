// Work emails on Project Planning people: the one rule for what counts as an
// address, and the wire shape of /api/timelines/people/emails. Pure and
// import-free, so the browser, the route and the portable importer under db/
// all apply the same check (db/ imports it by relative path).
//
// WHY A SEPARATE SHAPE AND NOT A FIELD ON TlPerson. TlPerson travels in the
// workspace feed every Project Planning viewer receives. An email is for the
// Azure DevOps export only, and only Planning settings editors may see it, so
// it never joins TlPerson: it is fetched on its own, by those who may.
// db/migrations/0013_person_email.sql and PRODUCT.md give the full reasoning.

/** The SMTP path limit; the database CHECK uses the same number. */
export const EMAIL_MAX = 254;

/**
 * One mailbox, nothing around it: no whitespace, no second `@`, and none of the
 * characters a pasted "Name <a@b.com>" or "a@b.com; c@d.com" would bring.
 * Loose on purpose otherwise -- this feeds an export column, it does not decide
 * whether mail is deliverable. The stored CHECK is looser still (whitespace and
 * `@` only), so this is the stricter of the two and runs first.
 */
const EMAIL_RE = /^[^@\s<>"',;()]+@[^@\s<>"',;()]+\.[^@\s<>"',;()]+$/;

/** The address as stored (trimmed, lower-case), or null when it is not one. */
export function normaliseEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (email === '' || email.length > EMAIL_MAX || !EMAIL_RE.test(email)) return null;
  return email;
}

/** person id -> email, for the people who have one. */
export type PersonEmails = Record<string, string>;

/** GET /api/timelines/people/emails */
export interface PersonEmailsResponse {
  emails: PersonEmails;
}

/** PUT /api/timelines/people/emails: set an address, or clear it with null. */
export interface PersonEmailPut {
  personId: string;
  email: string | null;
}

/** Same shape the wire uses for every Timelines id (db/timelinesWire.ts ID_RE). */
const PERSON_ID_RE = /^[A-Za-z0-9_-]{8,40}$/;

export type PersonEmailPutParse =
  | { ok: true; value: PersonEmailPut }
  | { ok: false; errors: string[] };

/**
 * The PUT body, exactly: `personId` and `email`, nothing else. A blank email
 * clears like null does, so emptying the field in the table is a clear. The
 * error names the field, never echoes the value.
 */
export function parsePersonEmailPut(body: unknown): PersonEmailPutParse {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, errors: ['body: expected an object'] };
  }
  const raw = body as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of Object.keys(raw)) {
    if (key !== 'personId' && key !== 'email') errors.push(`${key}: not a known field`);
  }
  const personId = raw.personId;
  if (typeof personId !== 'string' || !PERSON_ID_RE.test(personId)) {
    errors.push('personId: expected a person id');
  }
  let email: string | null = null;
  if (raw.email === null || (typeof raw.email === 'string' && raw.email.trim() === '')) {
    email = null;
  } else if (!('email' in raw)) {
    errors.push('email: required (null clears it)');
  } else {
    email = normaliseEmail(raw.email);
    if (email === null) errors.push('email: expected one work email address');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { personId: personId as string, email } };
}
