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
 * A funding colour as a literal, for the canvas exporter — which cannot read CSS
 * custom properties. Resolved from the live stylesheet at call time so it tracks
 * the current THEME as well as any token edit; the fallbacks are the light-theme
 * values from tokens.css and are only reached outside a browser.
 */
const FUND_HEX_FALLBACK: Record<FundMod, string> = {
  core: '#3B5BDB',
  growth: '#0D7D6F',
  value: '#9A5B00',
  da: '#7A4FB5',
};

export function fundModColorLiteral(mod: FundMod): string {
  if (typeof document !== 'undefined') {
    const resolved = getComputedStyle(document.documentElement)
      .getPropertyValue(`--c-fund-${mod}`)
      .trim();
    if (resolved) return resolved;
  }
  return FUND_HEX_FALLBACK[mod];
}

export function fundingColorLiteral(source: FundingSource): string {
  return fundModColorLiteral(FUND_MOD[source]);
}
