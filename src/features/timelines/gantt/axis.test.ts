// The Gantt axis maths: zoom, span, date <-> x, header bands, calendar marks
// and fit. Dates are invented; 2026-03-02 is a Monday.

import { describe, expect, it } from 'vitest';
import { fromDay, toDay } from '@/features/timelines/engine';
import {
  barSpan,
  buildAxis,
  calendarBackground,
  clampZoom,
  dayToX,
  fitScale,
  headerRows,
  labelWidth,
  mondayOf,
  monthLines,
  pxPerDay,
  scrollKey,
  scrollLeftFor,
  snapDay,
  spanOf,
  stepZoom,
  weekdayOf,
  xAtFraction,
  xToDay,
  xToDayExact,
  zoomForSpan,
} from './axis';

const MON = toDay('2026-03-02');

describe('zoom', () => {
  it('multiplies the scale base', () => {
    expect(pxPerDay('day', 1)).toBe(28);
    expect(pxPerDay('week', 1)).toBe(10);
    expect(pxPerDay('month', 1)).toBeCloseTo(4.2);
    expect(pxPerDay('quarter', 2)).toBeCloseTo(3.2);
    expect(pxPerDay('year', 1)).toBeCloseTo(1.1);
  });

  it('clamps to 0.4–8 and three decimals', () => {
    expect(clampZoom(20)).toBe(8);
    expect(clampZoom(0.1)).toBe(0.4);
    expect(clampZoom(Number.NaN)).toBe(1);
    expect(clampZoom(1.23456)).toBe(1.235);
  });

  it('steps by ×1.4 and stops at the limits', () => {
    expect(stepZoom(1, 1)).toBe(1.4);
    expect(stepZoom(1.4, 1)).toBe(1.96);
    expect(stepZoom(1, -1)).toBe(0.714);
    expect(stepZoom(8, 1)).toBe(8);
    expect(stepZoom(0.5, -1)).toBe(0.4);
  });

  it('keys the scroll memory by view, scale and rounded zoom', () => {
    expect(scrollKey('split', 'week', 1.96)).toBe('split:week:1.96');
    expect(scrollKey('gantt', 'day', 1.4 * 1.4 * 1.4)).toBe('gantt:day:2.744');
  });
});

describe('span and axis', () => {
  it('takes the earliest and latest date over every row, one-date rows included', () => {
    const span = spanOf([
      ['2026-03-04', '2026-03-10'],
      [null, '2026-04-01'],
      ['2026-02-20', null],
      [null, null],
    ]);
    expect(span).toEqual({ min: toDay('2026-02-20'), max: toDay('2026-04-01') });
    expect(spanOf([[null, null]])).toBeNull();
  });

  it('pads 14 days, starts on a Monday and contains today', () => {
    const span = { min: MON, max: toDay('2026-04-01') };
    const axis = buildAxis({ span, today: '2026-03-04', scale: 'week', zoom: 1 });
    expect(fromDay(axis.start)).toBe('2026-02-16');
    expect(weekdayOf(axis.start)).toBe(0);
    expect(fromDay(axis.end)).toBe('2026-04-15');
    expect(axis.days).toBe(axis.end - axis.start + 1);
    expect(axis.width).toBe(Math.ceil(axis.days * 10));

    const later = buildAxis({ span, today: '2026-06-01', scale: 'week', zoom: 1 });
    expect(fromDay(later.end)).toBe('2026-06-15');
    expect(later.start).toBe(axis.start);
  });

  it('runs on past the data to fill the pane, without moving the start', () => {
    const span = { min: MON, max: toDay('2026-04-01') };
    const base = buildAxis({ span, today: '2026-03-04', scale: 'week', zoom: 1 });
    const wide = buildAxis({ span, today: '2026-03-04', scale: 'week', zoom: 1, minWidth: 2000 });
    expect(wide.start).toBe(base.start);
    expect(wide.width).toBeGreaterThanOrEqual(2000);
    expect(wide.dataDays).toBe(base.days);
    const narrow = buildAxis({ span, today: '2026-03-04', scale: 'week', zoom: 1, minWidth: 100 });
    expect(narrow.end).toBe(base.end);
  });

  it('draws eight weeks either side of today when nothing has a date', () => {
    const axis = buildAxis({ span: null, today: '2026-03-04', scale: 'week', zoom: 1 });
    expect(axis.end).toBe(toDay('2026-03-04') + 56);
    expect(axis.start).toBe(mondayOf(toDay('2026-03-04') - 56));
    expect(axis.span).toBeNull();
  });

  it('does not depend on which rows are visible: the caller feeds every row', () => {
    const all = spanOf([
      ['2026-03-02', '2026-03-06'],
      ['2026-05-04', '2026-05-29'],
    ]);
    const a = buildAxis({ span: all, today: '2026-03-04', scale: 'week', zoom: 1 });
    // Collapsing the May group changes the visible rows, not the span.
    const b = buildAxis({ span: all, today: '2026-03-04', scale: 'week', zoom: 1 });
    expect(dayToX(b, toDay('2026-03-02'))).toBe(dayToX(a, toDay('2026-03-02')));
  });

  it('maps dates to x and back', () => {
    const axis = buildAxis({
      span: { min: MON, max: MON + 30 },
      today: '2026-03-04',
      scale: 'day',
      zoom: 1,
    });
    const x = dayToX(axis, MON + 3);
    expect(xToDay(axis, x)).toBe(MON + 3);
    expect(xToDay(axis, x + 27.9)).toBe(MON + 3);
    expect(xToDay(axis, x + 28)).toBe(MON + 4);
    expect(xToDayExact(axis, x + 14)).toBeCloseTo(MON + 3.5);
  });

  it('draws inclusive bars, never narrower than 6px and never backwards', () => {
    const axis = buildAxis({
      span: { min: MON, max: MON + 30 },
      today: '2026-03-04',
      scale: 'week',
      zoom: 1,
    });
    expect(barSpan(axis, MON, MON + 4)).toEqual({ x: dayToX(axis, MON), w: 50 });
    const month = { ...axis, ppd: 4.2 };
    expect(barSpan(month, MON, MON).w).toBe(6);
    expect(barSpan(axis, MON + 4, MON).w).toBe(10);
  });

  it('snaps a weekend forward or back', () => {
    const sat = MON + 5;
    expect(fromDay(snapDay(sat, 31, 1))).toBe('2026-03-09');
    expect(fromDay(snapDay(sat, 31, -1))).toBe('2026-03-06');
    expect(snapDay(MON, 31, -1)).toBe(MON);
  });
});

describe('header rows', () => {
  const span = { min: toDay('2026-11-23'), max: toDay('2027-02-10') };

  it('week: months above, Monday numbers below', () => {
    const axis = buildAxis({ span, today: '2026-12-18', scale: 'week', zoom: 1 });
    const { upper, lower } = headerRows(axis);
    expect(lower[0].x).toBe(0);
    expect(lower.every((c) => c.w <= 70)).toBe(true);
    const dec14 = lower.find((c) => c.full === 'Week of 14 December');
    expect(dec14?.label).toBe('14');
    const dec = upper.find((c) => c.full === 'December 2026');
    expect(dec?.label).toBe('December 2026');
    expect(dec?.zoom).toMatchObject({ scale: 'day', name: 'December 2026' });
    expect(upper.find((c) => c.full === 'January 2027')?.strong).toBe(true);
  });

  it('shortens month names to what fits', () => {
    const axis = buildAxis({ span, today: '2026-12-18', scale: 'week', zoom: 0.4 });
    const dec = headerRows(axis).upper.find((c) => c.full === 'December 2026');
    // 31 days × 4px = 124px: "December 2026" needs 99, so it still fits.
    expect(dec?.label).toBe('December 2026');
    const narrow = buildAxis({ span, today: '2026-12-18', scale: 'month', zoom: 0.4 });
    const lowerDec = headerRows(narrow).lower.find((c) => c.full === 'December 2026');
    expect(lowerDec && labelWidth(lowerDec.label) <= lowerDec.w).toBe(true);
    expect(lowerDec?.label).toBe('Dec');
  });

  it('day: day numbers with weekday letters', () => {
    const axis = buildAxis({ span, today: '2026-12-18', scale: 'day', zoom: 1 });
    const { upper, lower } = headerRows(axis);
    expect(lower).toHaveLength(axis.days);
    const d18 = lower.find((c) => c.full === '18 December 2026');
    expect(d18).toMatchObject({ label: '18', sub: 'F', w: 28 });
    expect(upper.find((c) => c.full === 'December 2026')?.zoom?.scale).toBe('day');
  });

  it('day at low zoom: numbers on Mondays only, no letters', () => {
    const axis = buildAxis({ span, today: '2026-12-18', scale: 'day', zoom: 0.4 });
    const { lower } = headerRows(axis);
    expect(lower.find((c) => c.full === '18 December 2026')?.label).toBe('');
    expect(lower.find((c) => c.full === '14 December 2026')?.label).toBe('14');
    expect(lower[0].sub).toBeUndefined();
  });

  it('month: years above with month zoom, months below with day zoom', () => {
    const axis = buildAxis({ span, today: '2026-12-18', scale: 'month', zoom: 1 });
    const { upper, lower } = headerRows(axis);
    expect(upper.map((c) => c.full)).toEqual(['2026', '2027']);
    expect(upper[1].zoom).toMatchObject({
      scale: 'month',
      from: toDay('2027-01-01'),
      to: toDay('2027-12-31'),
    });
    expect(lower.find((c) => c.full === 'December 2026')?.label).toBe('December');
  });

  it('quarter and year', () => {
    const q = headerRows(buildAxis({ span, today: '2026-12-18', scale: 'quarter', zoom: 1 }));
    expect(q.lower.map((c) => c.label)).toEqual(['Q4', 'Q1']);
    const y = headerRows(buildAxis({ span, today: '2026-12-18', scale: 'year', zoom: 1 }));
    expect(y.lower.map((c) => c.label)).toEqual(['N', 'D', 'J', 'F']);
  });
});

describe('calendar marks', () => {
  const span = { min: toDay('2026-11-23'), max: toDay('2027-02-10') };

  it('puts a gridline at every month start, the year boundary strong', () => {
    const axis = buildAxis({ span, today: '2026-12-18', scale: 'week', zoom: 1 });
    const lines = monthLines(axis);
    // The axis runs 9 Nov 2026 – 24 Feb 2027: December, January, February.
    expect(lines.map((l) => l.key)).toEqual(['2026-11', '2027-0', '2027-1']);
    expect(lines.find((l) => l.strong)?.x).toBe(dayToX(axis, toDay('2027-01-01')));
    expect(lines.every((l) => l.x > 0)).toBe(true);
  });

  it('shades non-working days on day and week scales only', () => {
    const week = buildAxis({ span, today: '2026-12-18', scale: 'week', zoom: 1 });
    expect(calendarBackground(week, 31)).toBe(
      'repeating-linear-gradient(to right, transparent 0px 50px, var(--tl-weekend) 50px 70px)',
    );
    const day = buildAxis({ span, today: '2026-12-18', scale: 'day', zoom: 1 });
    const bg = calendarBackground(day, 31) ?? '';
    expect(bg).toContain('var(--tl-grid-week) 0 1px, transparent 1px 196px');
    expect(bg).toContain('var(--tl-weekend) 140px 196px');
    // Sunday to Thursday: Friday and Saturday shaded.
    expect(calendarBackground(week, 0b1001111)).toContain('var(--tl-weekend) 40px 60px');
    expect(calendarBackground(week, 127)).toBeNull();
    expect(calendarBackground({ ...week, scale: 'month' }, 31)).toBeNull();
  });
});

describe('fit and scroll arithmetic', () => {
  it('picks the nearest scale and a zoom inside the UF clamps', () => {
    expect(fitScale(365, 800)).toEqual({ scale: 'quarter', zoom: 1.369 });
    expect(fitScale(20, 800)).toEqual({ scale: 'day', zoom: 1.428 });
    expect(fitScale(70, 700)).toEqual({ scale: 'week', zoom: 1 });
    // Ten years into 400px: year scale held at its 0.3 floor, then the 0.4 zoom floor.
    expect(fitScale(3650, 400)).toEqual({ scale: 'year', zoom: 0.4 });
    // Two days into a wide pane: day scale held at its 64 px/day ceiling.
    expect(fitScale(2, 2000)).toEqual({ scale: 'day', zoom: 2.285 });
  });

  it('fits a header click: a month into the pane on the day scale', () => {
    expect(zoomForSpan('day', toDay('2026-12-01'), toDay('2026-12-31'), 868)).toBe(1);
    expect(zoomForSpan('month', toDay('2027-01-01'), toDay('2027-12-31'), 100)).toBe(0.4);
  });

  it('places an x at a fraction of the visible pane and reads it back', () => {
    const frame = { paneStart: 537, tableWidth: 536, viewWidth: 800 };
    const left = scrollLeftFor(frame, 1000, 0.3);
    expect(left).toBe(537 + 1000 - 536 - 240);
    expect(xAtFraction(frame, left, 0.3)).toBe(1000);
    expect(scrollLeftFor(frame, 0, 0.5)).toBe(0);
  });
});
