import type { Project, RateConfig } from './types';

/**
 * Rate cutoff. Projects created ON/AFTER this instant price flex effort at the
 * corrected USD→EUR rates (RateConfig.newFlex*); projects created before it keep
 * the legacy flex rates (RateConfig.flex*). Chosen so every pre-existing / seeded
 * project (created ~Mar–Apr 2026) falls before the cutoff, and any project added
 * from the rate fix onward falls after it.
 */
export const RATE_CUTOFF_ISO = '2026-08-31T00:00:00.000Z';

/**
 * Whether a project bills flex effort at the NEW (post-cutoff) rates. An empty or
 * missing `createdAt` sorts before the cutoff → legacy (safe default).
 */
export function usesNewRates(project: Pick<Project, 'createdAt'>): boolean {
  return project.createdAt >= RATE_CUTOFF_ISO;
}

/** One selectable rate on the card: what it costs, and what it MEANS. */
export interface RateCardEntry {
  rate: number;
  kind: 'baseline' | 'flexSimple' | 'flexPremium';
  /**
   * True only for the PRE-cutoff half of a pair whose halves actually differ.
   * When a legacy rate and its post-cutoff counterpart hold the same number
   * there is no era to tell apart, so the one surviving entry is not legacy.
   */
  legacy: boolean;
}

/**
 * Every DISTINCT rate on the card, ascending — the full range a row may be
 * PINNED to, both eras at once.
 *
 * Deliberately WIDER than what `resolveCellRate` would charge an AUTO cell on
 * any one project. A pre-cutoff project's auto effort can only ever reach the
 * legacy flex rates, but its rows may still be pinned to a post-cutoff one: a
 * row override is a STATED PRICE, not a tier, and the era rule has no claim on
 * it. RATE_CUTOFF_ISO still decides auto cells, and nothing here changes that.
 *
 * Built from RateConfig rather than from literals because the rate card is
 * DATA — editable in Data & Settings, and different in every environment (the
 * seeded demo card shares none of the live figures).
 */
export function rateCard(rateConfig: RateConfig): RateCardEntry[] {
  const pair = (
    kind: 'flexSimple' | 'flexPremium',
    legacyRate: number,
    currentRate: number,
  ): RateCardEntry[] =>
    legacyRate === currentRate
      ? [{ rate: currentRate, kind, legacy: false }]
      : [
          { rate: legacyRate, kind, legacy: true },
          { rate: currentRate, kind, legacy: false },
        ];

  // Baseline is built FIRST so that it wins the de-duplication below: a flex
  // rate that happens to equal the baseline rate is one option that prices once
  // and reads as the baseline, not two that price alike and read differently.
  const entries: RateCardEntry[] = [
    { rate: rateConfig.baselineRate, kind: 'baseline', legacy: false },
    ...pair('flexSimple', rateConfig.flexSimpleRate, rateConfig.newFlexSimpleRate),
    ...pair('flexPremium', rateConfig.flexPremiumRate, rateConfig.newFlexPremiumRate),
  ];

  const seen = new Set<number>();
  const distinct: RateCardEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.rate)) continue;
    seen.add(entry.rate);
    distinct.push(entry);
  }
  return distinct.sort((a, b) => a.rate - b.rate);
}
