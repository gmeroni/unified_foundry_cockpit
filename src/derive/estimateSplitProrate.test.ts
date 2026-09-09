// proratedEstimateByQuarter — the one function that turns a project's single
// manual € clientEstimate into a per-quarter figure. Every "official" money
// number in the Contract and Demand views is built on it.
//
// ./estimateSplit.test.ts covers uncontractedBreakdown / lensBreakdown and calls
// this function only once, with a null estimate. Neither weight branch was
// executed by any test, and `seedState()` cannot reach them either (every seeded
// clientEstimate is null, so the function returns early). Both branches are
// pinned here.

import { describe, expect, it } from 'vitest';
import { money, moneyRecord } from '@/test/fixtures';
import { proratedEstimateByQuarter } from './estimateSplit';

const QS = ['Q3.26', 'Q4.26'];

describe('proratedEstimateByQuarter — early exits', () => {
  it('a null clientEstimate yields an EMPTY map, not a map of zeros', () => {
    // Callers rely on `.get(q) ?? 0`, so empty and zero read the same downstream —
    // but `pipelineEstByProject` distinguishes them, so the shape matters.
    expect(moneyRecord(proratedEstimateByQuarter(null, QS, undefined, 0))).toEqual({});
    expect(proratedEstimateByQuarter(null, QS, new Map([['Q3.26', 999]]), 999).size).toBe(0);
  });

  it('no quarters yields an empty map even with an estimate', () => {
    expect(proratedEstimateByQuarter(100_000, [], undefined, 0).size).toBe(0);
  });

  it('an estimate of 0 yields a map of zeros (0 is not null)', () => {
    expect(moneyRecord(proratedEstimateByQuarter(0, QS, undefined, 0))).toEqual({
      'Q3.26': 0,
      'Q4.26': 0,
    });
  });
});

describe('proratedEstimateByQuarter — weighted by Actual share (actualTotal > 0)', () => {
  it('splits by each quarter’s share of computed Actual cost', () => {
    const actual = new Map([
      ['Q3.26', 600],
      ['Q4.26', 1400],
    ]);
    expect(moneyRecord(proratedEstimateByQuarter(100_000, QS, actual, 2000))).toEqual({
      'Q3.26': 30_000,
      'Q4.26': 70_000,
    });
  });

  it('a quarter with no Actual gets €0, and the shares still sum to the estimate', () => {
    const actual = new Map([['Q3.26', 2000]]);
    const out = proratedEstimateByQuarter(100_000, QS, actual, 2000);
    expect(moneyRecord(out)).toEqual({ 'Q3.26': 100_000, 'Q4.26': 0 });
    let sum = 0;
    out.forEach((v) => (sum += v));
    expect(money(sum)).toBe(100_000);
  });

  it('an undefined actualByQuarter with a positive actualTotal yields all zeros', () => {
    // Defensive path: the €100,000 silently VANISHES rather than being split.
    // Callers always pass the map they derived actualTotal from, so this cannot
    // happen today; pinned so a refactor that changes the signature notices.
    expect(moneyRecord(proratedEstimateByQuarter(100_000, QS, undefined, 2000))).toEqual({
      'Q3.26': 0,
      'Q4.26': 0,
    });
  });

  it('an actualTotal LARGER than Σ actual over the quarters loses the difference', () => {
    // Same caveat as above, and the reason `contractOfficial` recomputes
    // actualTotal from exactly the quarters it passes in.
    const actual = new Map([
      ['Q3.26', 500],
      ['Q4.26', 500],
    ]);
    const out = proratedEstimateByQuarter(100_000, QS, actual, 4000);
    expect(moneyRecord(out)).toEqual({ 'Q3.26': 12_500, 'Q4.26': 12_500 });
    let sum = 0;
    out.forEach((v) => (sum += v));
    expect(money(sum)).toBe(25_000); // NOT 100,000
  });

  it('carries a 1/3 : 2/3 share at full float precision (no per-quarter rounding)', () => {
    const actual = new Map([
      ['Q3.26', 1000],
      ['Q4.26', 500],
    ]);
    const out = proratedEstimateByQuarter(100_000, QS, actual, 1500);
    expect(money(out.get('Q3.26')!)).toBe(66666.666667);
    expect(money(out.get('Q4.26')!)).toBe(33333.333333);
  });
});

describe('proratedEstimateByQuarter — EVEN-SPLIT fallback (actualTotal <= 0)', () => {
  // This is the path every newly created pipeline project takes: a client
  // Estimate is entered before any estimate row is priced, so Actual is still 0.
  it('splits evenly across the quarters when Actual is 0', () => {
    expect(moneyRecord(proratedEstimateByQuarter(90_000, QS, undefined, 0))).toEqual({
      'Q3.26': 45_000,
      'Q4.26': 45_000,
    });
  });

  it('splits evenly even when actualByQuarter exists but is all zeros', () => {
    const zeros = new Map([
      ['Q3.26', 0],
      ['Q4.26', 0],
      ['Q1.27', 0],
    ]);
    expect(moneyRecord(proratedEstimateByQuarter(90_000, [...QS, 'Q1.27'], zeros, 0))).toEqual({
      'Q1.27': 30_000,
      'Q3.26': 30_000,
      'Q4.26': 30_000,
    });
  });

  it('a single quarter takes the whole estimate', () => {
    expect(moneyRecord(proratedEstimateByQuarter(90_000, ['Q3.26'], undefined, 0))).toEqual({
      'Q3.26': 90_000,
    });
  });

  it('a NEGATIVE actualTotal also falls back to the even split (guard is > 0)', () => {
    // Reachable in principle: a pure-credit quarter can make Actual negative.
    expect(moneyRecord(proratedEstimateByQuarter(90_000, QS, new Map(), -500))).toEqual({
      'Q3.26': 45_000,
      'Q4.26': 45_000,
    });
  });

  it('the even split always sums back to the full estimate', () => {
    const out = proratedEstimateByQuarter(100_000, ['Q1.26', 'Q2.26', 'Q3.26'], undefined, 0);
    let sum = 0;
    out.forEach((v) => (sum += v));
    expect(money(sum)).toBe(100_000);
    expect(money(out.get('Q1.26')!)).toBe(33333.333333);
  });
});
