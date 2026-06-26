import type { GapCell } from '../../engine';
import type { ID } from '../../domain/types';

/** Gaps with |gap| below this read as balanced (neutral tint). */
export const GAP_EPSILON = 0.01;

export type GapTone = 'deficit' | 'surplus' | 'neutral';

export function gapTone(gap: number): GapTone {
  if (gap <= -GAP_EPSILON) return 'deficit';
  if (gap >= GAP_EPSILON) return 'surplus';
  return 'neutral';
}

/**
 * Continuous tint intensity (0..1) for a cell, scaled against the largest
 * absolute gap in the visible set. A small floor keeps non-zero gaps visible.
 */
export function tintIntensity(gap: number, maxAbsGap: number): number {
  if (maxAbsGap <= 0) return 0;
  const tone = gapTone(gap);
  if (tone === 'neutral') return 0;
  const ratio = Math.min(1, Math.abs(gap) / maxAbsGap);
  const FLOOR = 0.18;
  return FLOOR + (1 - FLOOR) * ratio;
}

/** Largest absolute gap across the cells (0 if none are meaningful). */
export function maxAbsGap(cells: GapCell[]): number {
  let max = 0;
  for (const c of cells) {
    const a = Math.abs(c.gap);
    if (a > max) max = a;
  }
  return max;
}

/** Distinct period keys in first-seen (chronological, engine-ordered) order. */
export function distinctPeriods(cells: GapCell[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of cells) {
    if (!seen.has(c.periodKey)) {
      seen.add(c.periodKey);
      out.push(c.periodKey);
    }
  }
  return out;
}

/** Index cells by `${skillProfileId}|${periodKey}` for O(1) grid lookup. */
export function indexCells(cells: GapCell[]): Map<string, GapCell> {
  const m = new Map<string, GapCell>();
  for (const c of cells) m.set(cellId(c.skillProfileId, c.periodKey), c);
  return m;
}

export function cellId(skillProfileId: ID, periodKey: string): string {
  return `${skillProfileId}|${periodKey}`;
}
