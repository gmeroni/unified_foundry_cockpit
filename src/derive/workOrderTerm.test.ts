import { describe, expect, it } from 'vitest';
import { isIsoDate, isTermOrdered } from '@/domain/sowFields';
import { formatMonthYear, formatTerm, isClosed, todayIso } from './workOrderTerm';

const TODAY = '2026-11-24';

describe('isClosed', () => {
  it('closes the day AFTER the end date, not on it', () => {
    expect(isClosed({ endDate: '2026-11-23' }, TODAY)).toBe(true);
    expect(isClosed({ endDate: TODAY }, TODAY)).toBe(false);
    expect(isClosed({ endDate: '2026-11-25' }, TODAY)).toBe(false);
  });

  it('reads no end date as OPEN', () => {
    expect(isClosed({ endDate: null }, TODAY)).toBe(false);
    expect(isClosed({ endDate: undefined }, TODAY)).toBe(false);
    expect(isClosed({}, TODAY)).toBe(false);
    expect(isClosed({ endDate: '' }, TODAY)).toBe(false);
    expect(isClosed({ endDate: '2026-02-30' }, TODAY)).toBe(false);
  });

  it('ignores the start date', () => {
    expect(isClosed({ startDate: '2020-01-01', endDate: '2025-12-31' }, TODAY)).toBe(true);
    expect(isClosed({ startDate: '2020-01-01' }, TODAY)).toBe(false);
  });

  it('compares across a year boundary chronologically', () => {
    expect(isClosed({ endDate: '2026-12-31' }, '2027-01-01')).toBe(true);
    expect(isClosed({ endDate: '2027-01-01' }, '2026-12-31')).toBe(false);
  });

  it('closes nothing against an invalid today', () => {
    expect(isClosed({ endDate: '2000-01-01' }, '24/11/2026')).toBe(false);
  });
});

describe('todayIso', () => {
  it('is the LOCAL calendar date, zero-padded', () => {
    // Local constructor: 23:30 on 5 March is 5 March here whatever the offset.
    expect(todayIso(new Date(2026, 2, 5, 23, 30))).toBe('2026-03-05');
    expect(todayIso(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01');
  });

  it('defaults to the real clock and yields a valid date', () => {
    expect(isIsoDate(todayIso())).toBe(true);
  });
});

describe('formatTerm', () => {
  it('formats both ends, either end, or neither', () => {
    expect(formatTerm({ startDate: '2026-01-15', endDate: '2027-03-31' })).toBe(
      'Jan 2026 – Mar 2027',
    );
    expect(formatTerm({ startDate: '2026-01-01' })).toBe('from Jan 2026');
    expect(formatTerm({ endDate: '2027-03-31', startDate: null })).toBe('until Mar 2027');
    expect(formatTerm({})).toBeNull();
    expect(formatTerm({ startDate: '', endDate: null })).toBeNull();
  });

  it('never shifts a first-of-month date into the previous month', () => {
    expect(formatMonthYear('2026-01-01')).toBe('Jan 2026');
    expect(formatMonthYear('2026-12-31')).toBe('Dec 2026');
  });

  it('treats an unreadable date as absent', () => {
    expect(formatTerm({ startDate: '2026-13-01', endDate: '2027-02-28' })).toBe('until Feb 2027');
  });
});

describe('sowFields', () => {
  it('accepts real calendar dates only', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-04-31')).toBe(false);
    expect(isIsoDate('2026-1-01')).toBe(false);
    expect(isIsoDate('2026-01-01T00:00:00Z')).toBe(false);
    expect(isIsoDate(20260101)).toBe(false);
  });

  it('orders a term, passing half terms and one-day terms', () => {
    expect(isTermOrdered('2026-01-01', '2026-01-01')).toBe(true);
    expect(isTermOrdered('2026-01-02', '2026-01-01')).toBe(false);
    expect(isTermOrdered(null, '2026-01-01')).toBe(true);
    expect(isTermOrdered('2026-01-01', undefined)).toBe(true);
  });
});
