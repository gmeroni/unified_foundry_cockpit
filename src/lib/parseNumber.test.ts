import { describe, expect, it } from 'vitest';
import { parseNumber, toDraftText } from './parseNumber';

const cases: Array<[string, string, number | null]> = [
  // [locale, text, expected]
  ['en-US', '0.5', 0.5],
  ['en-US', '0,5', 0.5],
  ['en-US', '1500,50', 1500.5],
  ['en-US', '1500.50', 1500.5],
  ['en-US', '1.500,50', 1500.5],
  ['en-US', '1,500.50', 1500.5],
  ['en-US', '1 500,50', 1500.5],
  ['en-US', '1\u00a0500,50', 1500.5],
  ['en-US', '€ 1.200', 1.2],
  ['en-US', '€1,200', 1200],
  ['en-US', '1.500', 1.5],
  ['en-US', '1,500', 1500],
  ['en-US', '1,500,000', 1500000],
  ['en-US', '-3', -3],
  ['en-US', '-0,5', -0.5],
  ['en-US', '12', 12],
  ['en-US', '.5', 0.5],
  ['it-IT', '0,5', 0.5],
  ['it-IT', '0.5', 0.5],
  ['it-IT', '1.500', 1500],
  ['it-IT', '€ 1.200', 1200],
  ['it-IT', '1.500,50', 1500.5],
  ['it-IT', '1500,50', 1500.5],
  ['it-IT', '1.500.000', 1500000],
  ['it-IT', '0.500', 0.5],
  ['de-DE', '1.500', 1500],
  ['de-DE', '1,5', 1.5],
  ['de-DE', '1.234,5', 1234.5],
  ['de-DE', '1.5', 1.5],
  ['en-US', 'abc', null],
  ['en-US', '12abc', null],
  ['en-US', '', null],
  ['en-US', '   ', null],
  ['en-US', '.', null],
  ['en-US', '€', null],
  ['en-US', '1,5,5', null],
  ['en-US', '1.5,0.3', null],
  ['en-US', '1.2.3', null],
  ['en-US', '1e3', null],
  ['en-US', '--3', null],
];

describe('parseNumber', () => {
  it.each(cases)('%s: %j -> %j', (locale, text, expected) => {
    expect(parseNumber(text, locale)).toBe(expected);
  });
});

describe('toDraftText', () => {
  it('uses the locale decimal mark and round-trips', () => {
    expect(toDraftText(0.125, 'it-IT')).toBe('0,125');
    expect(toDraftText(0.125, 'en-US')).toBe('0.125');
    expect(parseNumber(toDraftText(0.125, 'it-IT'), 'it-IT')).toBe(0.125);
    expect(parseNumber(toDraftText(1500.5, 'de-DE'), 'de-DE')).toBe(1500.5);
  });
});
