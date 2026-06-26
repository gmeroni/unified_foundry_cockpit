import type { Allocation, Resource, WeekKey } from '../../domain/types';

const MONTH_ABBR = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** 'YYYY-MM' -> 'Mon YY' (e.g. '2026-03' -> 'Mar 26'). Used for grid month bands. */
export function monthBandLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const abbr = MONTH_ABBR[m - 1] ?? monthKey;
  const yy = String(((y % 100) + 100) % 100).padStart(2, '0');
  return `${abbr} ${yy}`;
}

/** ISO week label shown in the column header (e.g. '2026-W03' -> 'W03'). */
export function weekShortLabel(weekKey: WeekKey): string {
  const idx = weekKey.indexOf('-W');
  return idx >= 0 ? weekKey.slice(idx + 1) : weekKey;
}

/**
 * Index allocations by `resourceId|weekKey` for O(1) cell lookups. The store
 * keeps allocations sparse (only non-zero cells exist), so misses mean 0.
 */
export function allocationIndex(allocations: Allocation[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const a of allocations) map.set(`${a.resourceId}|${a.weekKey}`, a.pct);
  return map;
}

export function allocationKey(resourceId: string, weekKey: WeekKey): string {
  return `${resourceId}|${weekKey}`;
}

/** Quarter average % for a resource across the shown weeks (0 when no weeks). */
export function resourceAverage(
  resourceId: string,
  weekKeys: WeekKey[],
  index: Map<string, number>,
): number {
  if (weekKeys.length === 0) return 0;
  let sum = 0;
  for (const wk of weekKeys) sum += index.get(allocationKey(resourceId, wk)) ?? 0;
  return sum / weekKeys.length;
}

/** Active resources first, otherwise stable by original order. */
export function orderResources(resources: Resource[]): Resource[] {
  return [...resources].sort((a, b) => Number(b.active) - Number(a.active));
}
