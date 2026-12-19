// Calendar arithmetic for the DateInput popover.

import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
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
});
