// Drag and keyboard snapping (design.md §4.7–4.8). 2026-03-02 is a Monday;
// the board works Monday to Friday (mask 31) unless a test says otherwise.

import { describe, expect, it } from 'vitest';
import { dayDelta, dragDates, edgeScroll, hitZones, nudgeDates, sameDates } from './drag';

const WEEK = { start: '2026-03-02', end: '2026-03-06' };

describe('dragDates: move', () => {
  it('keeps the working-day duration', () => {
    expect(dragDates('move', WEEK, 1, 31)).toEqual({ start: '2026-03-03', end: '2026-03-09' });
  });

  it('snaps the start in the direction of travel', () => {
    expect(dragDates('move', WEEK, 5, 31)).toEqual({ start: '2026-03-09', end: '2026-03-13' });
    expect(dragDates('move', WEEK, -1, 31)).toEqual({ start: '2026-02-27', end: '2026-03-05' });
  });

  it('keeps one-date rows one-date', () => {
    expect(dragDates('move', { start: '2026-03-02', end: null }, 2, 31)).toEqual({
      start: '2026-03-04',
      end: null,
    });
    expect(dragDates('move', { start: null, end: '2026-03-06' }, 1, 31)).toEqual({
      start: null,
      end: '2026-03-09',
    });
  });

  it('keeps the calendar length of a row that sits on non-working days', () => {
    expect(dragDates('move', { start: '2026-03-07', end: '2026-03-08' }, 2, 31)).toEqual({
      start: '2026-03-09',
      end: '2026-03-10',
    });
  });

  it('follows the board week, not Saturday and Sunday', () => {
    // Sunday to Thursday: Friday 6 March is off, so the move lands on Sunday 8th.
    expect(dragDates('move', { start: '2026-03-05', end: '2026-03-05' }, 1, 0b1001111)).toEqual({
      start: '2026-03-08',
      end: '2026-03-08',
    });
  });

  it('returns the origin for no movement or no dates', () => {
    expect(dragDates('move', WEEK, 0, 31)).toBe(WEEK);
    const none = { start: null, end: null };
    expect(dragDates('move', none, 3, 31)).toBe(none);
  });
});

describe('dragDates: resize', () => {
  it('snaps the end back over a weekend and never before the start', () => {
    expect(dragDates('end', WEEK, 1, 31)).toEqual(WEEK);
    expect(dragDates('end', WEEK, 3, 31)).toEqual({ start: '2026-03-02', end: '2026-03-09' });
    expect(dragDates('end', WEEK, -10, 31)).toEqual({ start: '2026-03-02', end: '2026-03-02' });
  });

  it('snaps the start forward and never past the end', () => {
    expect(dragDates('start', WEEK, -1, 31)).toEqual(WEEK);
    expect(dragDates('start', WEEK, -3, 31)).toEqual({ start: '2026-02-27', end: '2026-03-06' });
    expect(dragDates('start', WEEK, 10, 31)).toEqual({ start: '2026-03-06', end: '2026-03-06' });
  });

  it('gives a one-date row its missing date', () => {
    expect(dragDates('end', { start: '2026-03-02', end: null }, 2, 31)).toEqual({
      start: '2026-03-02',
      end: '2026-03-04',
    });
  });
});

describe('dayDelta', () => {
  it('rounds to whole days and never returns -0', () => {
    expect(dayDelta(14, 28)).toBe(1);
    expect(Object.is(dayDelta(-14, 28), 0)).toBe(true);
    expect(dayDelta(-15, 28)).toBe(-1);
    expect(dayDelta(95, 10)).toBe(10);
  });
});

describe('nudgeDates', () => {
  it('moves one working day either way', () => {
    expect(nudgeDates('move', { start: '2026-03-06', end: '2026-03-06' }, 1, 31)).toEqual({
      start: '2026-03-09',
      end: '2026-03-09',
    });
    expect(nudgeDates('move', WEEK, -1, 31)).toEqual({ start: '2026-02-27', end: '2026-03-05' });
  });

  it('moves the end one working day and refuses an end before the start', () => {
    expect(nudgeDates('end', WEEK, 1, 31)).toEqual({ start: '2026-03-02', end: '2026-03-09' });
    expect(nudgeDates('end', { start: '2026-03-02', end: '2026-03-02' }, -1, 31)).toBeNull();
    expect(nudgeDates('move', { start: null, end: null }, 1, 31)).toBeNull();
  });

  it('compares dates', () => {
    expect(sameDates(WEEK, { ...WEEK })).toBe(true);
    expect(sameDates(WEEK, { ...WEEK, end: null })).toBe(false);
  });
});

describe('hit zones and auto-scroll', () => {
  it('shrinks the inner resize part so a 12px move zone remains', () => {
    expect(hitZones(8)).toEqual({ inner: 0, resize: false, link: false });
    expect(hitZones(12)).toEqual({ inner: 0, resize: true, link: true });
    expect(hitZones(20)).toEqual({ inner: 4, resize: true, link: true });
    expect(hitZones(36)).toEqual({ inner: 12, resize: true, link: true });
    expect(hitZones(200).inner).toBe(12);
  });

  it('scrolls faster the deeper the pointer is in the 24px edge zone', () => {
    expect(edgeScroll(500, 100, 900)).toBe(0);
    expect(edgeScroll(124, 100, 900)).toBe(0);
    expect(edgeScroll(100, 100, 900)).toBe(-12);
    expect(edgeScroll(112, 100, 900)).toBe(-6);
    expect(edgeScroll(900, 100, 900)).toBe(12);
  });

  it('caps the step past the edge and never scrolls a view too narrow for two zones', () => {
    expect(edgeScroll(2000, 100, 900)).toBe(24);
    expect(edgeScroll(-500, 100, 900)).toBe(-24);
    expect(edgeScroll(60, 0, 0)).toBe(0);
    expect(edgeScroll(10, 0, 60)).toBe(0);
  });
});
