// clientEstimate is one manual € total per project — it has no native
// per-quarter breakdown. Wherever the UI needs an Estimate figure "by quarter"
// (collapsed card, expanded stat-strip, funding split), it's prorated by each
// quarter's share of computed Actual cost (falling back to an even split when
// Actual is still 0, e.g. no estimate rows priced yet). Display-only — never
// feeds the cost engine or contract math.
export function proratedEstimateByQuarter(
  clientEstimate: number | null,
  quarterKeys: string[],
  actualByQuarter: Map<string, number> | undefined,
  actualTotal: number,
): Map<string, number> {
  const m = new Map<string, number>();
  if (clientEstimate == null || quarterKeys.length === 0) return m;
  for (const q of quarterKeys) {
    const weight = actualTotal > 0 ? (actualByQuarter?.get(q) ?? 0) / actualTotal : 1 / quarterKeys.length;
    m.set(q, clientEstimate * weight);
  }
  return m;
}
