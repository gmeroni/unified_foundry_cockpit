import { describe, expect, it } from 'vitest';
import { Q3_26, planningQuarters } from '@/domain/period';
import {
  businessDaysInMonth,
  businessDaysInMonthIndexed,
  currentQuarterKey,
  defaultQuarter,
  fiscalYearLabel,
  fiscalYearOf,
  indexBusinessDayOverrides,
  monthLabel,
  monthShiftToQuarter,
  monthsBetween,
  nextMonth,
  orderedFiscalYears,
  orderedQuarters,
  parseWeekKey,
  prevMonth,
  quarterKeyOf,
  quarterMonths,
  quarterWeeks,
  shiftMonth,
  weekKey,
  weekLabel,
  weeksOfMonth,
} from './time';

const at = (year: number, month0: number) => new Date(Date.UTC(year, month0, 1));

describe('fiscal year helpers', () => {
  it('fiscalYearOf maps a quarter key to its calendar year', () => {
    expect(fiscalYearOf('Q3.26')).toBe(2026);
    expect(fiscalYearOf('Q1.27')).toBe(2027);
    expect(fiscalYearOf('Q4.28')).toBe(2028);
  });
  it('fiscalYearLabel shortens the year', () => {
    expect(fiscalYearLabel(2026)).toBe('FY26');
    expect(fiscalYearLabel(2027)).toBe('FY27');
  });
  it('orderedFiscalYears returns distinct years ascending', () => {
    expect(orderedFiscalYears(['Q2.26', 'Q3.26', 'Q4.26', 'Q1.27'])).toEqual([2026, 2027]);
    expect(orderedFiscalYears([])).toEqual([]);
  });
  it('fiscalYearOf rejects a bad key', () => {
    expect(() => fiscalYearOf('nope')).toThrow();
  });
});

describe('currentQuarterKey', () => {
  it('maps the given date to its calendar quarter', () => {
    expect(currentQuarterKey(at(2026, 6))).toBe('Q3.26'); // Jul 2026
    expect(currentQuarterKey(at(2026, 0))).toBe('Q1.26'); // Jan 2026
    expect(currentQuarterKey(at(2026, 11))).toBe('Q4.26'); // Dec 2026
    expect(currentQuarterKey(at(2027, 3))).toBe('Q2.27'); // Apr 2027
  });
});

describe('planningQuarters (dynamic year window)', () => {
  it('spans the current year through +2 when there is no data', () => {
    const qs = planningQuarters([], at(2026, 6));
    expect(qs[0]).toBe('Q1.26');
    expect(qs[qs.length - 1]).toBe('Q4.28');
    expect(qs).toHaveLength(12); // 2026, 2027, 2028
  });

  it('rolls forward with the clock', () => {
    const qs = planningQuarters([], at(2027, 0));
    expect(qs[0]).toBe('Q1.27');
    expect(qs[qs.length - 1]).toBe('Q4.29');
  });

  it('always includes quarters the data spans, contiguously', () => {
    // Data reaches into 2030 (past the +2 window) and back to 2025.
    const qs = planningQuarters(['2025-11', '2030-02'], at(2026, 6));
    expect(qs[0]).toBe('Q1.25');
    expect(qs[qs.length - 1]).toBe('Q4.30');
    expect(qs).toContain('Q1.29'); // contiguous — no gap year
  });

  it('prevMonth is the inverse of nextMonth across year edges', () => {
    expect(prevMonth('2026-01')).toBe('2025-12');
    expect(nextMonth(prevMonth('2027-03'))).toBe('2027-03');
  });

  it('ignores malformed months instead of exploding the list', () => {
    // '' would parse to year 0 (Number('') === 0) and blow the window open;
    // it must be dropped, leaving the plain no-data window.
    const qs = planningQuarters(['', '2026-07', 'garbage'], at(2026, 6));
    expect(qs[0]).toBe('Q1.26');
    expect(qs[qs.length - 1]).toBe('Q4.28');
    expect(qs).toHaveLength(12);
    expect(qs.every((q) => /^Q[1-4]\.\d{2}$/.test(q))).toBe(true);
  });

  it('clamps implausible-but-valid data years so a typo cannot balloon the list', () => {
    const qs = planningQuarters(['2299-01'], at(2026, 6));
    // The 2299 outlier is ignored; window stays the default no-data span.
    expect(qs[qs.length - 1]).toBe('Q4.28');
    expect(qs.length).toBeLessThanOrEqual(12);
  });
});

// The four cases below pass NO staffed quarters, which is the documented
// fallback: with nothing staffed anywhere the rule is demand-only, exactly as it
// was before `staffedQuarters` existed. The block after them is the new
// behaviour, and it is the one that changes what the Cockpit opens on.
describe('defaultQuarter', () => {
  it('picks the current quarter when it carries data', () => {
    const data = ['Q3.26', 'Q4.26'];
    expect(defaultQuarter(data, data, [], at(2026, 6))).toBe('Q3.26');
  });

  it('falls back to the latest data quarter on/before now when current is empty runway', () => {
    // Clock is Q4.26 but data only reaches Q3.26 (capacity pinned to Q3) —
    // must land on Q3.26, not the empty current quarter, nor the first quarter.
    const available = planningQuarters(['2026-07'], at(2026, 9)); // Oct 2026
    const data = orderedQuarters(['2026-07', '2026-08', '2026-09']);
    expect(defaultQuarter(available, data, [], at(2026, 9))).toBe('Q3.26');
  });

  it('falls back to the first data quarter when all data is in the future', () => {
    const data = ['Q1.27', 'Q2.27'];
    const available = planningQuarters(['2027-01', '2027-04'], at(2026, 6));
    expect(defaultQuarter(available, data, [], at(2026, 6))).toBe('Q1.27');
  });

  it('uses the current quarter when there is no data at all', () => {
    const available = planningQuarters([], at(2026, 6));
    expect(defaultQuarter(available, [], [], at(2026, 6))).toBe('Q3.26');
  });
});

describe('defaultQuarter prefers a quarter that is STAFFED, not merely demanded', () => {
  // The defect: a quarter can hold real demand and zero roster rows, and the
  // Cockpit opens on its gap heatmap with every cell reading 0 supply against
  // real demand — an all-red page for a quarter nobody has staffed yet.
  const available = ['Q3.26', 'Q4.26', 'Q1.27'];

  it('skips the current quarter when it has demand but no roster', () => {
    // Clock is in Q3.26 and Q3.26 carries demand, so the old rule returned it
    // immediately. Nobody is staffed there; Q4.26 is.
    expect(defaultQuarter(available, ['Q3.26', 'Q4.26'], ['Q4.26'], at(2026, 6))).toBe('Q4.26');
  });

  it('still returns the current quarter when it has BOTH', () => {
    expect(defaultQuarter(available, ['Q3.26', 'Q4.26'], ['Q3.26', 'Q4.26'], at(2026, 6))).toBe(
      'Q3.26',
    );
  });

  it('applies the nearest-on-or-before rule INSIDE the staffed set', () => {
    // Clock in Q1.27. Staffed-and-demanded are Q3.26 and Q1.27; the rule must
    // pick Q1.27 (current), not merely the first staffed quarter.
    expect(
      defaultQuarter(available, ['Q3.26', 'Q4.26', 'Q1.27'], ['Q3.26', 'Q1.27'], at(2027, 0)),
    ).toBe('Q1.27');
    // And with the clock in Q4.26, the nearest staffed on-or-before is Q3.26 —
    // NOT Q4.26, which has demand but no roster.
    expect(
      defaultQuarter(available, ['Q3.26', 'Q4.26', 'Q1.27'], ['Q3.26', 'Q1.27'], at(2026, 9)),
    ).toBe('Q3.26');
  });

  it('falls back to demand alone when nothing is staffed anywhere', () => {
    // A fresh engagement estimated before anyone is assigned. An all-red
    // heatmap is the honest answer here, so the rule must not refuse to pick.
    expect(defaultQuarter(available, ['Q3.26', 'Q4.26'], [], at(2026, 6))).toBe('Q3.26');
  });

  it('ignores a staffed quarter that carries no demand', () => {
    // Staffing without demand is not a reason to open somewhere: the
    // intersection is empty, so this must behave as the demand-only rule.
    expect(defaultQuarter(available, ['Q4.26'], ['Q1.27'], at(2026, 6))).toBe('Q4.26');
  });

  it('does not care about order or duplicates in staffedQuarters', () => {
    const messy = ['Q4.26', 'Q4.26', 'Q3.26'];
    expect(defaultQuarter(available, ['Q3.26', 'Q4.26'], messy, at(2026, 6))).toBe('Q3.26');
  });
});

describe('quarter helpers', () => {
  it('quarterKeyOf maps months to calendar quarters', () => {
    expect(quarterKeyOf('2026-07')).toBe('Q3.26');
    expect(quarterKeyOf('2026-09')).toBe('Q3.26');
    expect(quarterKeyOf('2026-10')).toBe('Q4.26');
    expect(quarterKeyOf('2026-12')).toBe('Q4.26');
    expect(quarterKeyOf('2027-01')).toBe('Q1.27');
  });

  it('nextMonth advances, rolling over the year', () => {
    expect(nextMonth('2026-07')).toBe('2026-08');
    expect(nextMonth('2026-09')).toBe('2026-10');
    expect(nextMonth('2026-12')).toBe('2027-01');
  });

  it('orderedQuarters returns distinct quarters chronologically', () => {
    expect(orderedQuarters(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])).toEqual([
      'Q3.26',
      'Q4.26',
    ]);
  });

  it('quarterMonths returns the 3 calendar months of a quarter key', () => {
    expect(quarterMonths('Q3.26')).toEqual(['2026-07', '2026-08', '2026-09']);
    expect(quarterMonths('Q4.26')).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(quarterMonths('Q1.27')).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(quarterMonths('Q2.26')).toEqual(['2026-04', '2026-05', '2026-06']);
  });
});

describe('weekKey / parseWeekKey', () => {
  it('round-trips', () => {
    const w = weekKey('2026-07', 3);
    expect(w).toBe('2026-07-W3');
    expect(parseWeekKey(w)).toEqual({ monthKey: '2026-07', index: 3 });
  });
});

describe('weeksOfMonth / quarterWeeks', () => {
  it('produces 4 ordered weeks for a month', () => {
    expect(weeksOfMonth('2026-08')).toEqual([
      '2026-08-W1',
      '2026-08-W2',
      '2026-08-W3',
      '2026-08-W4',
    ]);
  });

  it('produces 12 ordered weeks for a quarter', () => {
    const weeks = quarterWeeks(Q3_26);
    expect(weeks).toHaveLength(12);
    expect(weeks[0]).toBe('2026-07-W1');
    expect(weeks[11]).toBe('2026-09-W4');
  });
});

describe('labels', () => {
  it('monthLabel', () => {
    expect(monthLabel('2026-07')).toBe('Jul 26');
    expect(monthLabel('2026-12')).toBe('Dec 26');
  });

  it('weekLabel', () => {
    expect(weekLabel('2026-09-W2')).toBe('W2');
  });
});

describe('businessDaysInMonth', () => {
  it('counts real Mon-Fri days (Aug 2026 = 21)', () => {
    expect(businessDaysInMonth('2026-08', [])).toBe(21);
  });

  it('honours an override for that month', () => {
    expect(businessDaysInMonth('2026-07', [{ monthKey: '2026-07', businessDays: 20 }])).toBe(20);
  });

  it('ignores an override for a different month', () => {
    expect(businessDaysInMonth('2026-08', [{ monthKey: '2026-07', businessDays: 20 }])).toBe(21);
  });
});

// --- Slice 1: the business-day caches ----------------------------------------
// A month's Mon–Fri count is immutable, so it is memoized; the override scan is
// hoisted into a reusable index for hot loops. Both must agree with the original
// single-shot form for every month of a multi-year span, overrides or not.
describe('business-day caching', () => {
  const months: string[] = [];
  for (let y = 2025; y <= 2028; y++) {
    for (let m = 1; m <= 12; m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
  }

  it('is stable across repeated calls (memoized, not drifting)', () => {
    for (const m of months) {
      expect(businessDaysInMonth(m, [])).toBe(businessDaysInMonth(m, []));
    }
    // A known figure still holds after the cache is warm.
    expect(businessDaysInMonth('2026-08', [])).toBe(21);
  });

  it('indexBusinessDayOverrides + businessDaysInMonthIndexed match the linear form', () => {
    const overrides = [
      { monthKey: '2026-07', businessDays: 20 },
      { monthKey: '2027-02', businessDays: 15 },
    ];
    const index = indexBusinessDayOverrides(overrides);
    for (const m of months) {
      expect(businessDaysInMonthIndexed(m, index)).toBe(businessDaysInMonth(m, overrides));
    }
    expect(businessDaysInMonthIndexed('2026-07', index)).toBe(20);
    expect(businessDaysInMonthIndexed('2027-02', index)).toBe(15);
  });

  it('the index is FIRST-wins on a duplicated month, like overrides.find()', () => {
    const dupes = [
      { monthKey: '2026-07', businessDays: 20 },
      { monthKey: '2026-07', businessDays: 5 },
    ];
    expect(indexBusinessDayOverrides(dupes).get('2026-07')).toBe(20);
    expect(businessDaysInMonthIndexed('2026-07', indexBusinessDayOverrides(dupes))).toBe(
      businessDaysInMonth('2026-07', dupes),
    );
  });
});

describe('shiftMonth / monthsBetween', () => {
  it('shifts forward across a year boundary — the Sep-to-Jan case', () => {
    expect(shiftMonth('2026-09', 4)).toBe('2027-01');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', 12)).toBe('2027-01');
  });

  it('shifts backward across a year boundary', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2027-01', -4)).toBe('2026-09');
    expect(shiftMonth('2026-03', -14)).toBe('2025-01');
  });

  it('a zero delta is the identity', () => {
    expect(shiftMonth('2026-07', 0)).toBe('2026-07');
  });

  it('measures the signed distance, and inverts shiftMonth', () => {
    expect(monthsBetween('2026-09', '2027-01')).toBe(4);
    expect(monthsBetween('2027-01', '2026-09')).toBe(-4);
    expect(monthsBetween('2026-07', '2026-07')).toBe(0);
    for (const [a, b] of [
      ['2026-09', '2027-01'],
      ['2025-12', '2026-01'],
      ['2028-03', '2026-11'],
    ] as const) {
      expect(shiftMonth(a, monthsBetween(a, b))).toBe(b);
    }
  });

  it('agrees with monthShiftToQuarter when the offset is a whole quarter', () => {
    // The two helpers must not drift: a quarter-aligned shift is just a
    // shiftMonth of 3n, and duplicate/shift would otherwise disagree.
    const months = ['2026-07', '2026-08', '2026-09'];
    const viaQuarter = months.map(monthShiftToQuarter(months, 'Q1.27'));
    expect(viaQuarter).toEqual(months.map((m) => shiftMonth(m, 6)));
  });
});
