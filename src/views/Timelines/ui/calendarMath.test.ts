// Calendar arithmetic for the DateInput popover.

import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  initialFocus,
  isoOf,
  monthCells,
  monthTitle,
  partsOf,
  weekdayOf,
} from './calendarMath';

describe('calendarMath', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('adds months, clamping to the target month length', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-03-15', -12)).toBe('2025-03-15');
  });

  it('numbers weekdays from Monday', () => {
    expect(weekdayOf('2026-03-02')).toBe(0);
    expect(weekdayOf('2026-03-08')).toBe(6);
  });

  it('lays a month out as 42 days from the Monday on or before the 1st', () => {
    const cells = monthCells(2026, 2);
    expect(cells).toHaveLength(42);
    expect(cells[0]).toBe('2026-02-23');
    expect(cells).toContain('2026-03-31');
    expect(weekdayOf(cells[0])).toBe(0);
  });

  it('builds and reads ISO dates', () => {
    expect(isoOf(2026, 11, 18)).toBe('2026-12-18');
    expect(partsOf('2026-12-18')).toEqual({ y: 2026, m0: 11, d: 18 });
    expect(monthTitle(2026, 11)).toBe('December 2026');
  });

  describe('initialFocus', () => {
    const today = '2026-12-22';
    it('opens on the value when it is present and not below min', () => {
      expect(initialFocus('2027-03-10', '2027-02-26', '2027-02-26', today)).toBe('2027-03-10');
      expect(initialFocus('2027-02-26', '2027-02-26', '2027-02-26', today)).toBe('2027-02-26');
      expect(initialFocus('2025-05-05', null, null, today)).toBe('2025-05-05');
    });

    it('opens on openAt, then min, when the value is below min', () => {
      expect(initialFocus('2027-01-04', '2027-02-26', '2027-02-26', today)).toBe('2027-02-26');
      expect(initialFocus('2027-01-04', '2027-02-26', null, today)).toBe('2027-02-26');
    });

    it('opens on openAt when there is no value', () => {
      expect(initialFocus(null, null, '2027-02-26', today)).toBe('2027-02-26');
      expect(initialFocus(null, '2027-02-26', null, today)).toBe('2027-02-26');
    });

    it('falls back to today with nothing at all', () => {
      expect(initialFocus(null, null, null, today)).toBe(today);
    });
  });
});
