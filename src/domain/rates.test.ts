// `rateCard` — the full range of rates a row may be PINNED to.
//
// Invented figures throughout, deliberately: the live rate card is a client
// figure, and a test that pins it would put it back in the repository by the
// back door. What matters here is the SHAPE (both eras offered at once,
// de-duplicated, ascending), which invented numbers exercise just as well.

import { describe, expect, it } from 'vitest';
import type { RateConfig } from './types';
import { rateCard } from './rates';

const card = (over: Partial<RateConfig> = {}): RateConfig => ({
  currency: 'EUR',
  baselineThresholdMD: 10,
  baselineRate: 700,
  flexSimpleRate: 500, // legacy (pre-cutoff)
  flexPremiumRate: 900, // legacy (pre-cutoff)
  newFlexSimpleRate: 400, // post-cutoff
  newFlexPremiumRate: 800, // post-cutoff
  ...over,
});

describe('rateCard', () => {
  it('offers all five rates at once, ascending, with both eras side by side', () => {
    expect(rateCard(card())).toEqual([
      { rate: 400, kind: 'flexSimple', legacy: false },
      { rate: 500, kind: 'flexSimple', legacy: true },
      { rate: 700, kind: 'baseline', legacy: false },
      { rate: 800, kind: 'flexPremium', legacy: false },
      { rate: 900, kind: 'flexPremium', legacy: true },
    ]);
  });

  // The point of the whole change: the era a project was created in narrows what
  // its AUTO cells bill, and must not narrow what a row can be pinned to.
  it('does not depend on any project — a pre-cutoff project can still be pinned post-cutoff', () => {
    expect(rateCard(card()).map((e) => e.rate)).toContain(400);
  });

  it('reads the card, never a literal — a re-priced card re-prices the options', () => {
    expect(rateCard(card({ baselineRate: 111, newFlexSimpleRate: 1 })).map((e) => e.rate)).toEqual([
      1, 111, 500, 800, 900,
    ]);
  });

  it('collapses a pair whose halves are the same number, and drops the era label with it', () => {
    const entries = rateCard(card({ newFlexSimpleRate: 500 }));
    expect(entries.filter((e) => e.kind === 'flexSimple')).toEqual([
      { rate: 500, kind: 'flexSimple', legacy: false },
    ]);
    expect(entries).toHaveLength(4);
  });

  it('collapses a flex rate that equals the baseline INTO the baseline', () => {
    const entries = rateCard(card({ flexSimpleRate: 700 }));
    expect(entries.filter((e) => e.rate === 700)).toEqual([
      { rate: 700, kind: 'baseline', legacy: false },
    ]);
  });

  it('never repeats a rate, however many card fields hold it', () => {
    const flat = card({
      baselineRate: 600,
      flexSimpleRate: 600,
      flexPremiumRate: 600,
      newFlexSimpleRate: 600,
      newFlexPremiumRate: 600,
    });
    expect(rateCard(flat)).toEqual([{ rate: 600, kind: 'baseline', legacy: false }]);
  });
});
