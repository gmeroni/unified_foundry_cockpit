import { describe, expect, it } from 'vitest';
import { hasEmail, stripEmails } from './privacy';

describe('stripEmails', () => {
  it('removes a plain and a bracketed address', () => {
    expect(stripEmails('Doe, Jane <jane@example.com> and bob@example.org').text).toBe(
      'Doe, Jane and',
    );
  });

  it('leaves no address behind when removal splices a new one together', () => {
    // Cutting the inner address joins "a@b" and ".co" into a fresh address.
    const nested = 'a@b<x@y.com>.co';
    const out = stripEmails(nested);
    expect(hasEmail(out.text)).toBe(false);
    expect(out.removed).toBeGreaterThanOrEqual(2);
  });

  it('terminates on pathological input', () => {
    const text = 'a@b'.repeat(200) + '<x@y.com>'.repeat(200) + '.co';
    expect(hasEmail(stripEmails(text).text)).toBe(false);
  });

  it('returns clean text untouched', () => {
    expect(stripEmails('no address here')).toEqual({ text: 'no address here', removed: 0 });
  });
});
