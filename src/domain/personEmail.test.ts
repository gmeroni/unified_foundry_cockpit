// The one rule for what a stored work email is, and the PUT body's shape.
// Addresses are invented (example.test).

import { describe, expect, it } from 'vitest';
import { EMAIL_MAX, normaliseEmail, parsePersonEmailPut } from './personEmail';

describe('normaliseEmail', () => {
  it('trims and lower-cases one address', () => {
    expect(normaliseEmail('  Person.A@Example.Test ')).toBe('person.a@example.test');
  });

  it.each([
    ['empty', ''],
    ['blank', '   '],
    ['no @', 'person.example.test'],
    ['no dot after @', 'person@example'],
    ['two @', 'a@b@example.test'],
    ['inner space', 'person a@example.test'],
    ['a pasted display name', 'Person A <person.a@example.test>'],
    ['two addresses', 'a@example.test; b@example.test'],
    ['a quoted local part', '"a"@example.test'],
  ])('refuses %s', (_, raw) => {
    expect(normaliseEmail(raw)).toBeNull();
  });

  it('refuses a non-string', () => {
    expect(normaliseEmail(42)).toBeNull();
    expect(normaliseEmail(null)).toBeNull();
    expect(normaliseEmail(undefined)).toBeNull();
  });

  it('caps at the SMTP path limit', () => {
    const at = (n: number) => `${'a'.repeat(n - '@example.test'.length)}@example.test`;
    expect(normaliseEmail(at(EMAIL_MAX))).toBe(at(EMAIL_MAX));
    expect(normaliseEmail(at(EMAIL_MAX + 1))).toBeNull();
  });
});

describe('parsePersonEmailPut', () => {
  const ID = 'person-aaaa';

  it('takes an address, normalised', () => {
    expect(parsePersonEmailPut({ personId: ID, email: ' A@Example.Test ' })).toEqual({
      ok: true,
      value: { personId: ID, email: 'a@example.test' },
    });
  });

  it('reads null and a blank string as a clear', () => {
    for (const email of [null, '', '   ']) {
      expect(parsePersonEmailPut({ personId: ID, email })).toEqual({
        ok: true,
        value: { personId: ID, email: null },
      });
    }
  });

  it('needs the email key, so a missing field is not a silent clear', () => {
    const out = parsePersonEmailPut({ personId: ID });
    expect(out.ok).toBe(false);
  });

  it('refuses unknown keys, a bad id and a bad address, without echoing the value', () => {
    const out = parsePersonEmailPut({ personId: 'x', email: 'not-an-address', role: 'admin' });
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.errors).toEqual([
      'role: not a known field',
      'personId: expected a person id',
      'email: expected one work email address',
    ]);
    expect(out.errors.join(' ')).not.toContain('not-an-address');
  });

  it('refuses a non-object body', () => {
    for (const body of [null, [], 'a@example.test', 1]) {
      expect(parsePersonEmailPut(body).ok).toBe(false);
    }
  });
});
