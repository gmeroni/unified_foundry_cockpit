// Ripple timing (design.md §1.3): 40ms per generation, capped at depth 10, so
// the last bar always lands within 600ms of the edit.

import { describe, expect, it } from 'vitest';
import { RIPPLE_MOVE_MS, rippleDelay, ripplePlan } from './ripple';

describe('rippleDelay', () => {
  it('waits 40ms per generation', () => {
    expect(rippleDelay(1)).toBe(40);
    expect(rippleDelay(2)).toBe(80);
    expect(rippleDelay(0)).toBe(0);
  });

  it('caps at depth 10 and tolerates junk', () => {
    expect(rippleDelay(10)).toBe(400);
    expect(rippleDelay(25)).toBe(400);
    expect(rippleDelay(-3)).toBe(0);
    expect(rippleDelay(Number.NaN)).toBe(0);
    expect(rippleDelay(2.7)).toBe(80);
  });
});

describe('ripplePlan', () => {
  it('lands the last bar at its delay plus 200ms', () => {
    const plan = ripplePlan([
      { id: 'a', depth: 1 },
      { id: 'b', depth: 2 },
      { id: 'c', depth: 2 },
    ]);
    expect(plan.items).toEqual([
      { id: 'a', delay: 40 },
      { id: 'b', delay: 80 },
      { id: 'c', delay: 80 },
    ]);
    expect(plan.total).toBe(80 + RIPPLE_MOVE_MS);
  });

  it('never exceeds 600ms however deep the chain', () => {
    const deep = Array.from({ length: 40 }, (_, i) => ({ id: `r${i}`, depth: i + 1 }));
    expect(ripplePlan(deep).total).toBe(600);
  });

  it('is empty for no rows', () => {
    expect(ripplePlan([])).toEqual({ items: [], total: 0 });
  });
});
