import { describe, expect, it } from 'vitest';
import {
  lensBreakdown,
  proratedEstimateByQuarter,
  uncontractedBreakdown,
  uncontractedThroughQuarter,
} from './estimateSplit';

describe('uncontractedThroughQuarter', () => {
  // A project running Q3.26 (contracted, WO07) + Q4.26 (pipeline), €100k prorated
  // evenly (€50k each).
  const est = new Map([
    ['Q3.26', 50_000],
    ['Q4.26', 50_000],
  ]);

  it('counts a pipeline quarter on/before the selected quarter', () => {
    // At Q4: Q3 is contracted (0), Q4 is pipeline (50k) => 50k.
    expect(uncontractedThroughQuarter(est, { 'Q3.26': 'WO07' }, 'Q4.26')).toBe(50_000);
  });

  it('counts an uncontracted earlier quarter when standing on a later one', () => {
    // Q3 NOT contracted, at Q4 => both Q3 + Q4 pipeline count.
    expect(uncontractedThroughQuarter(est, {}, 'Q4.26')).toBe(100_000);
  });

  it('excludes a pipeline tail after the selected quarter', () => {
    // At Q3: Q4 is a future tail (the "Q1"-next-year case) => only Q3 counts.
    expect(uncontractedThroughQuarter(est, {}, 'Q3.26')).toBe(50_000);
  });

  it('excludes already-contracted quarters entirely', () => {
    // Both contracted => nothing uncontracted.
    expect(
      uncontractedThroughQuarter(est, { 'Q3.26': 'WO07', 'Q4.26': 'WO08' }, 'Q4.26'),
    ).toBe(0);
  });

  it('is zero when the project has no priced estimate', () => {
    const empty = proratedEstimateByQuarter(null, ['Q3.26'], undefined, 0);
    expect(uncontractedThroughQuarter(empty, {}, 'Q4.26')).toBe(0);
  });

  it('handles a multi-year horizon (crosses the calendar boundary)', () => {
    const multi = new Map([
      ['Q4.26', 30_000],
      ['Q1.27', 70_000],
    ]);
    // At Q4.26, Q1.27 is the next quarter (future) => excluded.
    expect(uncontractedThroughQuarter(multi, {}, 'Q4.26')).toBe(30_000);
    // At Q1.27, both count.
    expect(uncontractedThroughQuarter(multi, {}, 'Q1.27')).toBe(100_000);
  });

  it('descoped => the amount is a negative CREDIT', () => {
    const est = new Map([['Q4.26', 40_000]]);
    expect(uncontractedThroughQuarter(est, {}, 'Q4.26', true)).toBe(-40_000);
  });
});

describe('uncontractedBreakdown', () => {
  it('live project => debit, and splits off the earlier-quarter carry', () => {
    // Q3.26 (pipeline) + Q4.26 (pipeline), €12k / €48k.
    const est = new Map([
      ['Q3.26', 12_000],
      ['Q4.26', 48_000],
    ]);
    const bd = uncontractedBreakdown(est, {}, 'Q4.26', false);
    expect(bd.type).toBe('debit');
    expect(bd.total).toBe(60_000);
    expect(bd.earlier).toBe(12_000); // the Q3.26 carry — what the page's Q4-only figure omits
    expect(bd.earlierQuarters).toEqual(['Q3.26']);
  });

  it('a contracted earlier quarter is not carried', () => {
    // Q3.26 on a WO (contracted), Q4.26 pipeline.
    const est = new Map([
      ['Q3.26', 12_000],
      ['Q4.26', 48_000],
    ]);
    const bd = uncontractedBreakdown(est, { 'Q3.26': 'WO07' }, 'Q4.26', false);
    expect(bd.total).toBe(48_000);
    expect(bd.earlier).toBe(0);
    expect(bd.earlierQuarters).toEqual([]);
  });

  it('descoped => credit (negative), carry also negative', () => {
    const est = new Map([
      ['Q3.26', 10_000],
      ['Q4.26', 20_000],
    ]);
    const bd = uncontractedBreakdown(est, {}, 'Q4.26', true);
    expect(bd.type).toBe('credit');
    expect(bd.total).toBe(-30_000); // descoped counts every quarter <= selected
    expect(bd.earlier).toBe(-10_000);
  });
});

describe('lensBreakdown', () => {
  const est = new Map([
    ['Q3.26', 12_000],
    ['Q4.26', 48_000],
  ]);

  it('pipeline lens matches uncontractedBreakdown', () => {
    expect(lensBreakdown(est, {}, 'Q4.26', false, { kind: 'pipeline' })).toEqual(
      uncontractedBreakdown(est, {}, 'Q4.26', false),
    );
  });

  it('wo lens sums only the quarters on that WO (positive debit, carries earlier)', () => {
    // Q3.26 + Q4.26 both on WO07.
    const wo = { 'Q3.26': 'WO07', 'Q4.26': 'WO07' };
    const bd = lensBreakdown(est, wo, 'Q4.26', false, { kind: 'wo', code: 'WO07' });
    expect(bd.type).toBe('debit');
    expect(bd.total).toBe(60_000);
    expect(bd.earlier).toBe(12_000);
    expect(bd.earlierQuarters).toEqual(['Q3.26']);
  });

  it('wo lens ignores quarters on a different WO / pipeline', () => {
    const wo = { 'Q3.26': 'WO06', 'Q4.26': 'WO07' };
    const bd = lensBreakdown(est, wo, 'Q4.26', false, { kind: 'wo', code: 'WO07' });
    expect(bd.total).toBe(48_000); // only Q4.26 is WO07
    expect(bd.earlier).toBe(0);
  });

  it('wo lens contributes nothing for a descoped project', () => {
    const wo = { 'Q3.26': 'WO07', 'Q4.26': 'WO07' };
    const bd = lensBreakdown(est, wo, 'Q4.26', true, { kind: 'wo', code: 'WO07' });
    expect(bd.total).toBe(0);
  });
});
