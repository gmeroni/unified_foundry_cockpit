import type { CSSProperties } from 'react';

/**
 * Heatmap tinting: two scales, one implementation each, one CSS contract each.
 *
 * There were four. `tintIntensity` (continuous) and `tintBucket` (quantised)
 * both lived in engine/gap.ts — presentation in the calculation core — and drove
 * the SAME diverging gap scale at two different resolutions, so the Cockpit's
 * deficit list ramped smoothly while the heatmap beside it stepped. Meanwhile
 * `heatmapTintStyle` and an inline copy in WeeklyCapacityGrid did the sequential
 * scale twice, at different ceilings and in different hues.
 *
 * The two SCALES stay separate — they are genuinely different jobs:
 *
 *   DIVERGING  a signed gap around zero. Deficit and surplus need opposite hues,
 *              so the strength travels as a `--tint` custom property and the
 *              stylesheet picks the hue from the row's tone modifier.
 *   SEQUENTIAL an unsigned magnitude in one hue. Emitted as an inline
 *              background-IMAGE so it layers over the cell's own background.
 */

/** Below this, a non-zero gap would be invisible; above it the ramp is linear. */
const MIN_VISIBLE = 1e-6;

/**
 * Quantised 0..1 strength for a signed gap, relative to the largest gap on
 * screen. Four discrete buckets, not a continuous ramp: on a dense grid a
 * continuous scale makes small gaps near-invisible and mid-values impossible to
 * rank by eye, and any non-zero gap deserves a visible bucket.
 */
export function divergingTint(gap: number, maxAbs: number): number {
  if (maxAbs <= 0 || Math.abs(gap) < MIN_VISIBLE) return 0;
  const ratio = Math.min(1, Math.abs(gap) / maxAbs);
  if (ratio <= 0.25) return 0.3;
  if (ratio <= 0.5) return 0.5;
  if (ratio <= 0.75) return 0.72;
  return 1;
}

/** Spread `--tint` onto an element the stylesheet tints by tone. */
export type TintStyle = CSSProperties & { '--tint'?: string };

export function divergingTintStyle(gap: number, maxAbs: number): TintStyle {
  return { '--tint': String(divergingTint(gap, maxAbs)) };
}

/**
 * Sequential tint for an unsigned magnitude, as an inline style.
 *
 * background-IMAGE, never `background`: the shorthand REPLACES the cell's own
 * background, and since the tint is semi-transparent it would then composite
 * over the bare table surface — wiping zebra striping and summary-column tints
 * on exactly the cells that carry a value. A background-image layers on top, so
 * the base stays continuous across the row and the tint reads as an overlay.
 *
 * Returns undefined for empty cells, so callers can pass it straight through.
 *
 * @param hue     a colour token name, e.g. 'accent' -> var(--c-accent)
 * @param ceiling the strongest wash, as a percentage. The demand grids use 55;
 *                the capacity grid uses 40 because its cells also carry text.
 */
export function sequentialTintStyle(
  value: number,
  max: number,
  hue: 'accent' | 'surplus' | 'deficit' = 'accent',
  ceiling = 55,
): CSSProperties | undefined {
  if (value <= 0 || max <= 0) return undefined;
  const pct = Math.round(Math.min(1, value / max) * ceiling);
  const tint = `color-mix(in srgb, var(--c-${hue}) ${pct}%, transparent)`;
  return { backgroundImage: `linear-gradient(${tint}, ${tint})` };
}
