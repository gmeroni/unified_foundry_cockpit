import type { CSSProperties } from 'react';

/**
 * Sequential heatmap tint for a demand (FTE) cell, relative to the busiest cell.
 *
 * Applied as a background-IMAGE (a flat gradient), NOT `background`/
 * `background-color`: an inline `background` would REPLACE the cell's own
 * background, and since the tint is semi-transparent it would composite over the
 * bare table surface — wiping out zebra striping and summary-column tints on the
 * tinted cells (the grey base would stop wherever a value sat). A background-
 * image layers ON TOP of the cell's background-color, so the striping/summary
 * base stays continuous across the whole row and the tint reads as an overlay.
 *
 * Returns undefined for empty cells (no tint).
 */
export function heatmapTintStyle(fte: number, maxCell: number): CSSProperties | undefined {
  if (fte <= 0 || maxCell <= 0) return undefined;
  const pct = Math.round((fte / maxCell) * 55);
  const tint = `color-mix(in srgb, var(--c-accent) ${pct}%, transparent)`;
  return { backgroundImage: `linear-gradient(${tint}, ${tint})` };
}
