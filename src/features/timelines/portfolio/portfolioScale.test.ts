import { describe, expect, it } from 'vitest';
import { SCALE_BASE } from '../gantt/axis';
import { buildPortfolioAxis, fitPpd } from './portfolioModel';
import type { PLine } from './portfolioModel';
import { dayAt, portfolioHeader, scrollFor, shownScale, stepScale } from './portfolioScale';

describe('portfolio scale', () => {
  it('Fit (null) is the old auto-fit px/day, labelled with the nearest board scale', () => {
    const s = shownScale(null, 120, 960);
    expect(s.fitted).toBe(true);
    expect(s.ppd).toBe(fitPpd(120, 960));
    expect(s.zoom * SCALE_BASE[s.scale]).toBeCloseTo(s.ppd);
  });

  it('a stored scale is the board px/day, and a step from Fit moves one x1.4 step from what was shown', () => {
    expect(shownScale({ scale: 'month', zoom: 2 }, 120, 960)).toMatchObject({
      ppd: SCALE_BASE.month * 2,
      fitted: false,
    });
    const fit = shownScale(null, 120, 960);
    const inStep = stepScale(fit, 1);
    expect(inStep.scale).toBe(fit.scale);
    expect(inStep.zoom).toBeCloseTo(fit.zoom * 1.4, 2);
  });

  it('keeps the centre date across a zoom and lands Today at the given fraction', () => {
    const day = dayAt(400, 800, 4, 0.5);
    expect(day).toBe(200);
    expect(scrollFor(day * 8, 800, 0.5)).toBe(1200);
    expect(scrollFor(50, 800, 0.3)).toBe(0);
  });

  it('labels a Quarter scale with quarters, using the board header rows', () => {
    const lines = [{ start: '2026-01-05', end: '2027-06-30' }] as unknown as PLine[];
    const axis = buildPortfolioAxis(lines, '2026-06-01', SCALE_BASE.quarter);
    expect(axis).not.toBeNull();
    const { upper, lower } = portfolioHeader(axis!, 'quarter', '2026-06-01');
    expect(upper.map((c) => c.full)).toContain('2026');
    expect(lower.some((c) => /^Q[1-4]/.test(c.full))).toBe(true);
  });

  it('runs a short span on to fill the visible width, in whole weeks', () => {
    const lines = [{ start: '2026-03-02', end: '2026-03-06' }] as unknown as PLine[];
    expect(buildPortfolioAxis(lines, '2026-03-02', 10)?.days).toBe(7);
    const filled = buildPortfolioAxis(lines, '2026-03-02', 10, 1000);
    expect(filled?.days).toBe(105);
    expect(filled?.width).toBeGreaterThanOrEqual(1000);
  });
});
