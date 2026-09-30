// Funding-source presentation: the one place a source maps to a colour.
//
// Six copies of this existed — FUND_MOD four times, FUND_TOKEN once, and
// FUND_COLOR once with HARDCODED HEX that duplicated tokens.css and could only
// ever drift from it. Adding a fifth funding source needed six edits.

import type { FundingSource } from './generated';

/** BEM modifier suffix for a funding source, e.g. `.funding-stack__seg--core`. */
export type FundMod = 'core' | 'growth' | 'value' | 'da';

export const FUND_MOD: Record<FundingSource, FundMod> = {
  'EOS Core': 'core',
  'EOS Growth': 'growth',
  'EOS Value': 'value',
  'D&A': 'da',
};

/** The CSS custom property holding a source's colour, e.g. `var(--c-fund-core)`. */
export function fundingColorVar(source: FundingSource): string {
  return `var(--c-fund-${FUND_MOD[source]})`;
}

/**
 * A funding colour as a literal, for the canvas exporters — which cannot read
 * CSS custom properties.
 *
 * THE LIGHT-THEME VALUES, ALWAYS, AND THIS USED TO READ THE LIVE STYLESHEET.
 * `getComputedStyle(document.documentElement)` was sold as tracking a token
 * edit, and src/lib/canvasImage.ts's header names it as "the one exception" on
 * exactly that ground. It tracked the THEME too, which is the failure the very
 * next sentence there forbids: an export is a deck slide and a deck slide is
 * light whatever theme its author happens to be in. Measured — a dark-theme
 * user exported a PNG whose card and canvas were the light palette's, with
 * funding bars in the DARK palette's pastels sitting on top of them. Lower
 * contrast than intended, and inconsistent with every other literal in the
 * same image. (The exact hexes that story quoted are gone: the Stripi port
 * replaced every one of them, which is itself the point — the failure was
 * structural, not about those four values.)
 *
 * The "tracks a token edit" benefit is kept by a TEST rather than by reading the
 * DOM: scripts/tokens.test.mjs asserts this map equals the `:root` block's
 * `--c-fund-*` values, so editing one without the other fails the suite.
 */
const FUND_HEX: Record<FundMod, string> = {
  core: '#2a5b9e',
  growth: '#0f766e',
  value: '#8a5a2b',
  da: '#7c3aed',
};

export function fundModColorLiteral(mod: FundMod): string {
  return FUND_HEX[mod];
}

export function fundingColorLiteral(source: FundingSource): string {
  return fundModColorLiteral(FUND_MOD[source]);
}
