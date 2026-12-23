import { describe, expect, it } from 'vitest';
import { formatDate, parseDateInput } from './dates';
import type { DateFormat } from './dates';

describe('formatDate', () => {
  const iso = '2026-05-02';
  it.each<[DateFormat, string]>([
    ['dmy2', '02/05/26'],
    ['dmy', '02/05/2026'],
    ['dMy', '2 May 2026'],
    ['dMy2', '2 May 26'],
    ['mdy', '05/02/2026'],
    ['iso', '2026-05-02'],
  ])('%s', (format, expected) => {
    expect(formatDate(iso, format)).toBe(expected);
  });
  it('prints nothing for no date', () => {
    expect(formatDate(null, 'dmy2')).toBe('');
  });
  it('does not pad the day in the month-name formats', () => {
    expect(formatDate('2026-12-31', 'dMy')).toBe('31 Dec 2026');
  });
});

describe('parseDateInput', () => {
  it('returns "" for empty or blank text', () => {
    expect(parseDateInput('', 'dmy2')).toBe('');
    expect(parseDateInput('   ', 'iso')).toBe('');
  });
  it.each(['2026-05-12', '2026/05/12', '2026.5.12'])('reads year-first %s', (text) => {
    expect(parseDateInput(text, 'dmy2')).toBe('2026-05-12');
  });
  it('reads day-first with 2- and 4-digit years', () => {
    expect(parseDateInput('12/05/26', 'dmy2')).toBe('2026-05-12');
    expect(parseDateInput('12/05/2026', 'dmy')).toBe('2026-05-12');
    expect(parseDateInput('1.2.26', 'iso')).toBe('2026-02-01');
    expect(parseDateInput('12-05-2026', 'dMy')).toBe('2026-05-12');
  });
  it('reads month-first only in the mdy format', () => {
    expect(parseDateInput('05/12/2026', 'mdy')).toBe('2026-05-12');
    expect(parseDateInput('05/12/2026', 'dmy')).toBe('2026-12-05');
    expect(parseDateInput('13/05/2026', 'mdy')).toBeNull();
  });
  it('reads English and Italian month names, any case', () => {
    expect(parseDateInput('12 May 2026', 'dmy2')).toBe('2026-05-12');
    expect(parseDateInput('12 Mag 26', 'dmy2')).toBe('2026-05-12');
    expect(parseDateInput('3 dic 2026', 'dmy2')).toBe('2026-12-03');
    expect(parseDateInput('3 DECEMBER 2026', 'dmy2')).toBe('2026-12-03');
    expect(parseDateInput('15 Set. 26', 'dmy2')).toBe('2026-09-15');
    expect(parseDateInput('7  gen   2027', 'dmy2')).toBe('2027-01-07');
  });
  it('rejects an unknown month name', () => {
    expect(parseDateInput('12 Foo 2026', 'dmy2')).toBeNull();
  });
  it('rejects impossible dates by round trip', () => {
    expect(parseDateInput('31/02/2026', 'dmy')).toBeNull();
    expect(parseDateInput('2026-02-30', 'iso')).toBeNull();
    expect(parseDateInput('29/02/2026', 'dmy')).toBeNull();
    expect(parseDateInput('00/01/2026', 'dmy')).toBeNull();
    expect(parseDateInput('31 Apr 2026', 'dmy')).toBeNull();
    expect(parseDateInput('2026-13-01', 'iso')).toBeNull();
  });
  it('accepts a real leap day', () => {
    expect(parseDateInput('29/02/2028', 'dmy')).toBe('2028-02-29');
    expect(parseDateInput('29/02/28', 'dmy2')).toBe('2028-02-29');
  });
  it('rejects text that is not a date', () => {
    expect(parseDateInput('tomorrow', 'dmy2')).toBeNull();
    expect(parseDateInput('12/05', 'dmy2')).toBeNull();
    expect(parseDateInput('12/05/202', 'dmy2')).toBeNull();
  });
  it('round-trips every format', () => {
    for (const f of ['dmy', 'dMy', 'mdy', 'iso'] as DateFormat[]) {
      expect(parseDateInput(formatDate('2026-11-09', f), f)).toBe('2026-11-09');
    }
    expect(parseDateInput(formatDate('2026-11-09', 'dmy2'), 'dmy2')).toBe('2026-11-09');
    expect(parseDateInput(formatDate('2026-11-09', 'dMy2'), 'dMy2')).toBe('2026-11-09');
  });
});
