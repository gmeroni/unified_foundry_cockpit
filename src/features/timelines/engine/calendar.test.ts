import { describe, expect, it } from 'vitest';
import {
  addWork,
  fromDay,
  isWorkingDay,
  snapBack,
  snapForward,
  todayIso,
  toDay,
  workdayCount,
  workdays,
} from './calendar';

// 2026-03-02 is a Monday.
const MON = toDay('2026-03-02');
const FRI = toDay('2026-03-06');
const SAT = toDay('2026-03-07');
const SUN = toDay('2026-03-08');
const NEXT_MON = toDay('2026-03-09');

describe('day numbers', () => {
  it('counts from the epoch and round-trips', () => {
    expect(toDay('1970-01-01')).toBe(0);
    expect(toDay('1970-01-02')).toBe(1);
    expect(fromDay(toDay('2026-02-28'))).toBe('2026-02-28');
    expect(fromDay(toDay('2028-02-29'))).toBe('2028-02-29');
  });
});

describe('isWorkingDay', () => {
  it('is Monday to Friday by default', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => isWorkingDay(MON + i))).toEqual([
      true,
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });
  it('follows a custom mask (Sunday to Thursday = 79)', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => isWorkingDay(MON + i, 79))).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      true,
    ]);
  });
  it('reads an empty mask as Monday to Friday instead of looping forever', () => {
    expect(isWorkingDay(SAT, 0)).toBe(false);
    expect(addWork(MON, 1, 0)).toBe(MON + 1);
  });
});

describe('workdays', () => {
  it('counts (a, b]', () => {
    expect(workdays(MON, MON)).toBe(0);
    expect(workdays(MON, FRI)).toBe(4);
    expect(workdays(FRI, NEXT_MON)).toBe(1);
    expect(workdays(SAT, NEXT_MON)).toBe(1);
    expect(workdays(MON, SAT)).toBe(4);
    expect(workdays(SAT, SUN)).toBe(0);
  });
  it('is signed', () => {
    expect(workdays(FRI, MON)).toBe(-4);
    expect(workdays(NEXT_MON, FRI)).toBe(-1);
  });
  it('agrees with a brute-force count for every mask over several weeks', () => {
    for (const mask of [31, 79, 127, 1, 96, 21]) {
      for (let a = MON - 9; a < MON + 40; a += 3) {
        for (let b = a - 20; b < a + 20; b += 1) {
          let expected = 0;
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          for (let n = lo + 1; n <= hi; n += 1) if (isWorkingDay(n, mask)) expected += 1;
          expect(workdays(a, b, mask)).toBe(a <= b ? expected : expected === 0 ? 0 : -expected);
        }
      }
    }
  });
  it('handles dates before the epoch', () => {
    // 1969-12-29 is a Monday, 1970-01-02 a Friday.
    expect(workdays(toDay('1969-12-29'), toDay('1970-01-02'))).toBe(4);
  });
});

describe('workdayCount', () => {
  it('is inclusive', () => {
    expect(workdayCount(MON, FRI)).toBe(5);
    expect(workdayCount(MON, MON)).toBe(1);
    expect(workdayCount(MON, NEXT_MON)).toBe(6);
  });
  it('is 0 for a weekend-only span or a reversed one', () => {
    expect(workdayCount(SAT, SUN)).toBe(0);
    expect(workdayCount(FRI, MON)).toBe(0);
  });
  it('uses the mask', () => {
    expect(workdayCount(MON, SUN, 127)).toBe(7);
    expect(workdayCount(MON, SUN, 79)).toBe(5);
  });
});

describe('addWork', () => {
  it('steps over weekends', () => {
    expect(addWork(FRI, 1)).toBe(NEXT_MON);
    expect(addWork(MON, 5)).toBe(NEXT_MON);
    expect(addWork(MON, 4)).toBe(FRI);
  });
  it('from a weekend with k > 0 first moves forward without spending', () => {
    expect(addWork(SAT, 1)).toBe(NEXT_MON);
    expect(addWork(SUN, 2)).toBe(NEXT_MON + 1);
  });
  it('goes backwards for negative k', () => {
    expect(addWork(MON, -1)).toBe(MON - 3);
    expect(addWork(SAT, -1)).toBe(FRI);
    expect(addWork(NEXT_MON, -5)).toBe(MON);
  });
  it('returns n unchanged for k = 0, even on a weekend', () => {
    expect(addWork(SAT, 0)).toBe(SAT);
    expect(addWork(MON, 0)).toBe(MON);
  });
  it('honours a custom mask', () => {
    expect(addWork(MON, 4, 79)).toBe(MON + 6); // Mon..Thu then Sun
    expect(addWork(MON, 1, 127)).toBe(MON + 1);
  });
  it('is the inverse of workdays when landing on a working day', () => {
    for (let k = -12; k <= 12; k += 1) {
      const r = addWork(MON, k);
      expect(workdays(MON, r)).toBe(k);
    }
  });
});

describe('snapForward / snapBack', () => {
  it('leave a working day alone', () => {
    expect(snapForward(MON)).toBe(MON);
    expect(snapBack(FRI)).toBe(FRI);
  });
  it('move a weekend day', () => {
    expect(snapForward(SAT)).toBe(NEXT_MON);
    expect(snapForward(SUN)).toBe(NEXT_MON);
    expect(snapBack(SAT)).toBe(FRI);
    expect(snapBack(SUN)).toBe(FRI);
  });
  it('use the mask', () => {
    expect(snapForward(toDay('2026-03-06'), 79)).toBe(toDay('2026-03-08'));
  });
});

describe('todayIso', () => {
  it('reads the date in the given zone, not the machine zone', () => {
    const now = new Date('2026-03-01T23:30:00Z');
    expect(todayIso('Europe/Rome', now)).toBe('2026-03-02');
    expect(todayIso('UTC', now)).toBe('2026-03-01');
    expect(todayIso('America/Los_Angeles', now)).toBe('2026-03-01');
  });
  it('defaults to Rome', () => {
    expect(todayIso(undefined, new Date('2026-06-30T22:30:00Z'))).toBe('2026-07-01');
  });
});
