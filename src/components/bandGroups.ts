import type { DataGridGroup } from './DataGrid';

/**
 * Build a DataGrid group header row: leading unlabelled columns, one band per
 * key, then trailing unlabelled columns.
 *
 * Five grids hand-rolled this — quarter bands in DemandRollup, CombinedTeamModal
 * and ProjectEstimateGrid, fiscal-year bands in PipelineBreakdown, month bands in
 * WeeklyCapacityGrid. Each carried its own `{ label: '', span: 1 }` padding, and
 * ProjectEstimateGrid's version documented the real invariant in a COMMENT:
 *
 *   "Group spans must sum to columns.length"
 *
 * A comment cannot catch a miscount. `assertBandGroups` does, and DataGrid runs
 * it in development — a one-off band shifts every header after it, which reads
 * as a rendering glitch rather than an off-by-one in the caller.
 */
export interface BandSpec<K> {
  /** The band keys, in column order (quarter keys, fiscal years, months…). */
  keys: ReadonlyArray<K>;
  /** How many leaf columns the band for `key` covers. Zero-span bands are dropped. */
  span: (key: K) => number;
  /** The band's header text. Defaults to `String(key)`. */
  label?: (key: K) => string;
  /** Extra class on the band cell, e.g. to highlight the selected quarter. */
  className?: (key: K) => string | undefined;
  /** Unlabelled span-1 columns before the bands (sticky label columns). */
  leading?: number;
  /** Unlabelled span-1 columns after the bands (row totals / averages). */
  trailing?: number;
}

export function bandGroups<K>({
  keys,
  span,
  label,
  className,
  leading = 0,
  trailing = 0,
}: BandSpec<K>): DataGridGroup[] {
  const groups: DataGridGroup[] = [];
  for (let i = 0; i < leading; i++) groups.push({ label: '', span: 1 });
  for (const key of keys) {
    const width = span(key);
    if (width <= 0) continue; // a band with no columns is not a band
    groups.push({
      label: label ? label(key) : String(key),
      span: width,
      ...(className?.(key) ? { className: className(key) } : {}),
    });
  }
  for (let i = 0; i < trailing; i++) groups.push({ label: '', span: 1 });
  return groups;
}

/**
 * The invariant the comment used to state: the bands must cover every column,
 * exactly once. Throws in development, no-ops in production — a miscount is a
 * caller bug, not a reason to blank the grid for a user.
 */
export function assertBandGroups(groups: ReadonlyArray<DataGridGroup>, colCount: number): void {
  // Next inlines this literal at build time, so production ships `if (false)`
  // and the bundler drops the body. It was `import.meta.env.DEV`, which is a
  // Vite-ism: under Turbopack `import.meta.env` is undefined, and reading `.DEV`
  // off it throws rather than reading as false. See src/browser-env.d.ts.
  if (process.env.NODE_ENV === 'production') return;
  const total = groups.reduce((sum, g) => sum + g.span, 0);
  if (total !== colCount) {
    throw new Error(
      `DataGrid: group spans sum to ${total} but there are ${colCount} columns. ` +
        `Every column must sit under exactly one band — check the leading/trailing counts.`,
    );
  }
}
