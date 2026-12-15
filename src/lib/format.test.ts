// format.ts had no test file. Every € and MD figure the user reads goes through
// here, so the exact strings are pinned — including the ambiguous and the plainly
// surprising ones, which are labelled as such.
//
// Locale/timezone note: formatMoney pins 'en-IE', formatDate pins 'en-GB', and
// formatDate renders in the LOCAL timezone. Date inputs below use an explicit
// midday UTC instant so the rendered day is stable across any realistic TZ.

import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatFte,
  formatMD,
  formatMoney,
  formatMoneyK,
  formatPercent,
  formatPercentOf100,
  formatSignedMD,
} from './format';

describe('formatFte', () => {
  it('trims to at most 2 decimals and drops trailing zeros', () => {
    expect(formatFte(1)).toBe('1');
    expect(formatFte(0.75)).toBe('0.75');
    expect(formatFte(0.5)).toBe('0.5');
    expect(formatFte(0.2)).toBe('0.2');
    expect(formatFte(0.05)).toBe('0.05');
    expect(formatFte(10.5)).toBe('10.5');
    expect(formatFte(10.05)).toBe('10.05');
    expect(formatFte(0)).toBe('0');
  });

  it('keeps whole numbers whole, including ones ending in zeros', () => {
    // The trailing-zero strip is anchored to the decimal point, so integer zeros
    // survive: '100.00' -> '100', never '1'.
    expect(formatFte(10)).toBe('10');
    expect(formatFte(100)).toBe('100');
    expect(formatFte(200)).toBe('200');
    expect(formatFte(1000)).toBe('1000');
    expect(formatFte(100.5)).toBe('100.5');
  });

  it('rounds away anything below 0.005 and keeps the sign', () => {
    expect(formatFte(0.001)).toBe('0');
    expect(formatFte(0.004)).toBe('0');
    expect(formatFte(0.006)).toBe('0.01');
    expect(formatFte(-0.5)).toBe('-0.5');
    expect(formatFte(-1)).toBe('-1');
  });
});

describe('formatMoney', () => {
  it('is whole-euro en-IE currency formatting', () => {
    expect(formatMoney(381700)).toBe('€381,700');
    expect(formatMoney(596000)).toBe('€596,000');
    expect(formatMoney(1234567)).toBe('€1,234,567');
    expect(formatMoney(0)).toBe('€0');
    expect(formatMoney(999)).toBe('€999');
  });

  it('rounds fractional cents away and renders negatives with a leading minus', () => {
    expect(formatMoney(1000.4)).toBe('€1,000');
    expect(formatMoney(0.4)).toBe('€0');
    expect(formatMoney(-999)).toBe('-€999');
    expect(formatMoney(-0.4)).toBe('-€0'); // surprising but harmless: negative zero
  });

  it('honours a non-default currency', () => {
    expect(formatMoney(1234, 'USD')).toBe('US$1,234');
  });
});

describe('formatMoneyK', () => {
  it('uses compact thousands at/above €1,000', () => {
    expect(formatMoneyK(1000)).toBe('€1k');
    expect(formatMoneyK(596000)).toBe('€596k');
    expect(formatMoneyK(381700)).toBe('€381.7k');
    expect(formatMoneyK(544794.3)).toBe('€544.8k');
  });

  it('falls back to the full amount below €1,000 (either sign)', () => {
    expect(formatMoneyK(999)).toBe('€999');
    expect(formatMoneyK(0)).toBe('€0');
    expect(formatMoneyK(-999)).toBe('-€999');
  });

  it('drops a trailing .0 and rounds to 1 decimal', () => {
    expect(formatMoneyK(1000.4)).toBe('€1k');
    expect(formatMoneyK(1049)).toBe('€1k');
    expect(formatMoneyK(1050)).toBe('€1.1k');
  });

  it('signs negatives BEFORE the € symbol (unlike formatMoney)', () => {
    // '-€1.5k' here vs '-€1,500' from formatMoney — same order by luck, but this
    // one is hand-built rather than Intl-driven, so it is pinned separately.
    expect(formatMoneyK(-1500)).toBe('-€1.5k');
    expect(formatMoneyK(-596000)).toBe('-€596k');
  });

  it('does NOT thousands-separate the k figure itself', () => {
    // Known cosmetic gap: millions read as '€1234.6k', not '€1,234.6k' or '€1.2m'.
    expect(formatMoneyK(1234567)).toBe('€1234.6k');
  });
});

describe('formatMD', () => {
  it('is 1 decimal with a trimmed .0 and an MD suffix', () => {
    expect(formatMD(821.9)).toBe('821.9 MD');
    expect(formatMD(1011.9)).toBe('1011.9 MD');
    expect(formatMD(375.1)).toBe('375.1 MD');
    expect(formatMD(100)).toBe('100 MD');
    expect(formatMD(0)).toBe('0 MD');
  });

  it('rounds sub-0.05 to a bare 0 and keeps negatives', () => {
    expect(formatMD(0.04)).toBe('0 MD');
    expect(formatMD(-5.25)).toBe('-5.3 MD');
  });
});

describe('formatSignedMD', () => {
  it('signs a surplus and keeps a deficit', () => {
    expect(formatSignedMD(15)).toBe('+15 MD');
    expect(formatSignedMD(14.62)).toBe('+14.6 MD');
    expect(formatSignedMD(-3.26)).toBe('-3.3 MD');
  });

  it('puts zero, and a float residue either side of it, on the positive side', () => {
    expect(formatSignedMD(0)).toBe('+0 MD');
    expect(formatSignedMD(-0.04)).toBe('+0 MD');
    expect(formatSignedMD(-1e-13)).toBe('+0 MD');
  });

  it('rounds exactly as formatMD does, so sign and digits agree', () => {
    expect(formatSignedMD(-5.25)).toBe(formatMD(-5.25));
  });
});

describe('formatDate', () => {
  it('renders an ISO instant as a short en-GB date', () => {
    expect(formatDate('2026-04-08T12:00:00Z')).toBe('8 Apr 2026');
    expect(formatDate('2026-01-01T12:00:00Z')).toBe('1 Jan 2026');
    expect(formatDate('2026-12-31T12:00:00Z')).toBe('31 Dec 2026');
    // The seed's own project timestamps (09:00Z).
    expect(formatDate('2026-03-02T09:00:00.000Z')).toBe('2 Mar 2026');
  });

  it('returns an em dash for anything unparseable', () => {
    expect(formatDate('')).toBe('—');
    expect(formatDate('nope')).toBe('—');
    expect(formatDate('2026-13-45T00:00:00Z')).toBe('—');
  });
});

describe('formatPercent — one rule, the caller states the unit', () => {
  it('scales a ratio and trims a trailing zero', () => {
    expect(formatPercent(0.873)).toBe('87.3%');
    expect(formatPercent(0.5)).toBe('50%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(-0.5)).toBe('-50%');
    expect(formatPercent(1)).toBe('100%');
  });

  it('no longer guesses: 1.5 is 150%, not 2%', () => {
    // formatPct read a magnitude > 1 as an already-scaled percent, so this
    // returned '2%'. The heuristic is gone; a ratio is a ratio.
    expect(formatPercent(1.5)).toBe('150%');
    expect(formatPercent(-1.5)).toBe('-150%');
  });

  it('rounds to one decimal', () => {
    expect(formatPercent(0.375)).toBe('37.5%');
    expect(formatPercent(0.005)).toBe('0.5%');
    // A half at the rounding position is decided by the float, not by a rule:
    // 0.3755 * 100 is 37.549999999999997, so this rounds DOWN. Pinned, not
    // endorsed — no caller depends on the fourth decimal of a percentage.
    expect(formatPercent(0.3755)).toBe('37.5%');
  });

  it('formatPercentOf100 takes the 0..100 form and agrees', () => {
    expect(formatPercentOf100(33.333)).toBe('33.3%');
    expect(formatPercentOf100(25.22)).toBe('25.2%');
    expect(formatPercentOf100(50)).toBe('50%');
    // The G1a defect: the SAME split now renders identically in both views.
    expect(formatPercentOf100(33.3)).toBe(formatPercent(0.333));
  });

  it('pins the seed baselineFraction the Cockpit actually renders', () => {
    expect(formatPercent(0.37068880324142706)).toBe('37.1%');
  });
});

describe('formatMoney with a code Intl refuses', () => {
  it('never throws; reads the code and the number', () => {
    expect(formatMoney(381700, 'EURO')).toBe('EURO 381,700');
    expect(formatMoney(5, '')).toBe(' 5');
  });
});
