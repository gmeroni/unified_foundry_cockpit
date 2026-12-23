import type { CSSProperties } from 'react';

/**
 * Heatmap tinting: ONE scale, one implementation, one CSS contract.
 *
 * There were four, then two, now one.
 *
 * `tintIntensity` (continuous) and `tintBucket` (quantised) both lived in
 * engine/gap.ts — presentation in the calculation core — and drove the SAME
 * diverging gap scale at two different resolutions, so the Cockpit's deficit
 * list ramped smoothly while the heatmap beside it stepped. Meanwhile
 * `heatmapTintStyle` and an inline copy in WeeklyCapacityGrid did the
 * sequential scale twice, at different ceilings and in different hues. That
 * collapse left two: `divergingTint` and `sequentialTintStyle`.
 *
 * THE DIVERGING PAIR IS GONE TOO, and it is worth saying what replaced it
 * rather than just that it was unused. It scaled a gap RELATIVE to the worst
 * cell on screen, which makes a quarter where everything is nearly fine look
 * exactly like a quarter where everything is on fire — the ramp always spends
 * its full range. The Cockpit's rebuild replaced it with an ABSOLUTE ramp
 * keyed to the tolerance band (features/team/gap/GapHeatmap.css), so a cell's
 * colour means the same thing in every quarter. Verified by grep before
 * deleting: no consumer, no test, no CSS reading `--tint`.
 *
 * SEQUENTIAL an unsigned magnitude in one hue, at one ceiling. Two live
 *            consumers. Emitted as an inline background-IMAGE so it layers
 *            over the cell's own background.
 */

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
 * ONE HUE AND ONE CEILING, BECAUSE THAT IS ALL THERE EVER WAS. This took `hue`
 * and `ceiling` parameters and no caller passed either — both live consumers
 * (Demand's roll-up and the combined-team modal) call it `(value, max)`. So
 * the 'surplus' and 'deficit' hues were unreachable, and the line explaining
 * the ceiling named the capacity grid, which does not import this module at
 * all: the stale comment docs/history/2026-10-stripi-redesign.md had already flagged. A parameter nobody
 * passes is a second contract to keep true, and this one was false. A second
 * ceiling can come back when a second caller needs one.
 */
const CEILING = 55;

export function sequentialTintStyle(value: number, max: number): CSSProperties | undefined {
  if (value <= 0 || max <= 0) return undefined;
  const pct = Math.round(Math.min(1, value / max) * CEILING);
  const tint = `color-mix(in srgb, var(--c-accent) ${pct}%, transparent)`;
  return { backgroundImage: `linear-gradient(${tint}, ${tint})` };
}
