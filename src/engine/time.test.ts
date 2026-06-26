import type { AppState, FiscalConfig } from '../domain/types';
import { seedState } from '../domain/defaults';
import {
  businessDaysInMonth,
  fiscalYearLabel,
  isoWeeksOverlappingMonth,
  monthOfWeek,
  monthsInQuarter,
  orderedQuarterKeys,
  quarterKeyOf,
  quarterLabel,
  weeksInQuarter,
} from './time';

const cfgJan: FiscalConfig = { fyStartMonth: 1, fyLabelScheme: 'endYear' };
const cfgSep: FiscalConfig = { fyStartMonth: 9, fyLabelScheme: 'endYear' };

describe('businessDaysInMonth', () => {
  it('counts Mon–Fri in a month', () => {
    expect(businessDaysInMonth('2026-02', [])).toBe(20); // Feb 2026 (#15 baseline)
  });

  it('honors a business-day override (#4)', () => {
    expect(
      businessDaysInMonth('2026-12', [{ monthKey: '2026-12', businessDays: 18 }]),
    ).toBe(18);
  });

  it('counts leap-Feb business days (#15)', () => {
    expect(businessDaysInMonth('2028-02', [])).toBe(21); // Feb 2028 leap
  });
});

describe('quarters with configurable FY start (#5)', () => {
  it('Sep FY start: Q1 = Sep,Oct,Nov', () => {
    expect(monthsInQuarter(quarterKeyOf('2025-10', cfgSep), cfgSep)).toEqual([
      '2025-09',
      '2025-10',
      '2025-11',
    ]);
  });

  it('Jan FY start: Q1 = Jan,Feb,Mar', () => {
    expect(monthsInQuarter(quarterKeyOf('2026-02', cfgJan), cfgJan)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
    ]);
  });

  it('Sep FY: December rolls into Q2 (Dec–Feb)', () => {
    expect(monthsInQuarter(quarterKeyOf('2025-12', cfgSep), cfgSep)).toEqual([
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
  });
});

describe('fiscal year labels', () => {
  it('Sep FY ending-year scheme labels Oct 2025 as FY26', () => {
    expect(fiscalYearLabel('2025-10', cfgSep)).toBe('FY26');
    expect(fiscalYearLabel('2025-08', cfgSep)).toBe('FY25');
  });

  it('Jan FY labels the calendar year (no off-by-one)', () => {
    expect(fiscalYearLabel('2026-02', cfgJan)).toBe('FY26');
    expect(fiscalYearLabel('2026-12', cfgJan)).toBe('FY26');
  });

  it('start-year scheme labels by the opening year', () => {
    expect(
      fiscalYearLabel('2025-10', { fyStartMonth: 9, fyLabelScheme: 'startYear' }),
    ).toBe('FY25');
  });
});

describe('quarterLabel', () => {
  it('renders FY + quarter number + month range', () => {
    expect(quarterLabel(quarterKeyOf('2025-10', cfgSep), cfgSep)).toBe(
      'FY26 Q1 (Sep–Nov 25)',
    );
  });

  it('shows both years when the quarter straddles a year boundary', () => {
    expect(quarterLabel(quarterKeyOf('2025-12', cfgSep), cfgSep)).toBe(
      'FY26 Q2 (Dec 25–Feb 26)',
    );
  });
});

describe('isoWeeksOverlappingMonth', () => {
  it('splits a week straddling Jun/Jul across both months (#1)', () => {
    const jun = isoWeeksOverlappingMonth('2026-06');
    const jul = isoWeeksOverlappingMonth('2026-07');
    const wk = '2026-W27'; // Mon Jun 29, Tue Jun 30, Wed–Fri Jul 1–3
    const inJun = jun.find((w) => w.weekKey === wk)?.businessDaysInMonth ?? 0;
    const inJul = jul.find((w) => w.weekKey === wk)?.businessDaysInMonth ?? 0;
    expect(inJun).toBe(2);
    expect(inJul).toBe(3);
    expect(inJun + inJul).toBe(5);
  });

  it('every weekday of the month is attributed exactly once across its weeks (#3)', () => {
    const weeks = isoWeeksOverlappingMonth('2026-02');
    const total = weeks.reduce((a, w) => a + w.businessDaysInMonth, 0);
    expect(total).toBe(businessDaysInMonth('2026-02', []));
  });

  it('uses the ISO week-numbering year at a year boundary (#14)', () => {
    // Jan 1–2 2022 (Sat/Sun) belong to ISO week 52 of 2021.
    expect(isoWeeksOverlappingMonth('2022-01')[0].weekKey).toBe('2021-W52');
  });

  it('recognises a 53-week year (#14)', () => {
    const dec = isoWeeksOverlappingMonth('2020-12').map((w) => w.weekKey);
    expect(dec).toContain('2020-W53');
  });
});

describe('monthOfWeek', () => {
  it('assigns a straddling week to the month of its Thursday', () => {
    expect(monthOfWeek('2026-W27')).toBe('2026-07'); // Thursday Jul 2 2026
  });
});

describe('weeksInQuarter', () => {
  it('lists ~13 unique weeks across the quarter, each tagged with a month', () => {
    const weeks = weeksInQuarter(quarterKeyOf('2026-02', cfgJan), cfgJan); // Q1 2026
    const keys = weeks.map((w) => w.weekKey);
    expect(new Set(keys).size).toBe(keys.length); // unique
    expect(keys.length).toBeGreaterThanOrEqual(13);
    expect(keys.length).toBeLessThanOrEqual(14);
    // weeks are chronological and every month tag is one of the quarter's months
    const months = monthsInQuarter(quarterKeyOf('2026-02', cfgJan), cfgJan);
    for (const w of weeks) expect(months).toContain(w.monthKey);
    expect([...keys]).toEqual([...keys].sort());
  });
});

describe('orderedQuarterKeys', () => {
  it('collects quarters from demand, projects, commitments and allocations, sorted (#8)', () => {
    const base = seedState();
    const eng = base.skillProfiles[0].id;
    const state: AppState = {
      ...base,
      fiscalConfig: cfgJan,
      resources: [
        {
          id: 'r1',
          name: 'A',
          skillProfileId: eng,
          resourceClass: 'Baseline',
          active: true,
        },
      ],
      allocations: [{ resourceId: 'r1', weekKey: '2026-W02', pct: 100 }], // Jan 2026 -> Q1
      projects: [
        {
          id: 'p1',
          name: 'P',
          priced: true,
          startMonth: '2026-05',
          endMonth: '2026-08',
        },
      ], // Q2 + Q3
      demandLines: [
        {
          id: 'd1',
          projectId: 'p1',
          skillProfileId: eng,
          monthKey: '2026-11',
          fte: 1,
          demandClass: 'Flex',
        },
      ], // Q4
      quarterCommitments: [{ quarterKey: '2026-01', committed: 500000 }],
    };
    expect(orderedQuarterKeys(state)).toEqual([
      '2026-01',
      '2026-04',
      '2026-07',
      '2026-10',
    ]);
  });
});
