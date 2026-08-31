import { quarterMonths } from '../../engine/index';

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

export interface UncontractedBreakdown {
  /**
   * Signed € not yet contracted, accumulated through the selected quarter:
   *  - a live project is a DEBIT (positive) — pipeline still to be secured;
   *  - a DESCOPED project is a CREDIT (negative) — removed opportunity that
   *    offsets the pipeline.
   */
  total: number;
  /** The part of `total` that comes from quarters BEFORE the selected one
   * (carried-forward, still-uncontracted "past things"); same sign as `total`. */
  earlier: number;
  /** The earlier quarters that contributed to `earlier` (chronological), e.g.
   * ['Q3.26'] — used to label the carry-over note. */
  earlierQuarters: string[];
  type: 'debit' | 'credit';
}

/**
 * The project's uncontracted estimate, accumulated from the start of the project
 * up to AND INCLUDING the selected quarter, as a signed debit/credit.
 *
 * Quarters after the selected one (a future tail not reached yet) are always
 * excluded. For a LIVE project a quarter counts only when it has no Work Order
 * (pipeline) → a DEBIT. A DESCOPED project counts ALL its quarters through the
 * selected one (its estimate is removed scope regardless of any WO) → a CREDIT,
 * returned negative so it offsets the debits in a net total.
 *
 * `estimateByQuarter` is the prorated per-quarter Estimate (client-Estimate
 * basis, matching the Contract view's "official" pipeline), not the Actual.
 */
export function uncontractedBreakdown(
  estimateByQuarter: Map<string, number>,
  woByQuarter: Record<string, string>,
  selectedQuarter: string,
  descoped: boolean,
): UncontractedBreakdown {
  const cutoff = quarterMonths(selectedQuarter)[0]; // 'YYYY-MM' — lexically sortable
  let total = 0;
  let earlier = 0;
  const earlierSet = new Map<string, string>(); // start -> quarterKey, for chronological sort
  for (const [q, amount] of estimateByQuarter) {
    const start = quarterMonths(q)[0];
    if (start > cutoff) continue; // future tail — not reached yet
    if (!descoped) {
      const wo = woByQuarter[q];
      if (typeof wo === 'string' && wo.length > 0) continue; // contracted — not a debit
    }
    total += amount;
    if (start < cutoff && amount !== 0) {
      earlier += amount;
      earlierSet.set(start, q);
    }
  }
  const sign = descoped ? -1 : 1;
  const earlierQuarters = [...earlierSet.keys()].sort().map((k) => earlierSet.get(k)!);
  return {
    total: total * sign,
    earlier: earlier * sign,
    earlierQuarters,
    type: descoped ? 'credit' : 'debit',
  };
}

/** Which amounts a summary shows: uncontracted pipeline, or the value contracted
 * to one specific Work Order. */
export type AmountLens = { kind: 'pipeline' } | { kind: 'wo'; code: string };

/**
 * Per-project breakdown for a chosen {@link AmountLens}, accumulated through the
 * selected quarter (earlier quarters carried, later ones excluded).
 *  - `pipeline` → delegates to {@link uncontractedBreakdown} (no-WO quarters;
 *    descoped projects become negative credits).
 *  - `wo` → the estimate on quarters assigned to that WO code (always a positive
 *    DEBIT; descoped projects contribute nothing).
 */
export function lensBreakdown(
  estimateByQuarter: Map<string, number>,
  woByQuarter: Record<string, string>,
  selectedQuarter: string,
  descoped: boolean,
  lens: AmountLens,
): UncontractedBreakdown {
  if (lens.kind === 'pipeline') {
    return uncontractedBreakdown(estimateByQuarter, woByQuarter, selectedQuarter, descoped);
  }
  const cutoff = quarterMonths(selectedQuarter)[0];
  let total = 0;
  let earlier = 0;
  const earlierSet = new Map<string, string>();
  if (!descoped) {
    for (const [q, amount] of estimateByQuarter) {
      const start = quarterMonths(q)[0];
      if (start > cutoff) continue; // future tail
      if (woByQuarter[q] !== lens.code) continue; // only this WO's quarters
      total += amount;
      if (start < cutoff && amount !== 0) {
        earlier += amount;
        earlierSet.set(start, q);
      }
    }
  }
  const earlierQuarters = [...earlierSet.keys()].sort().map((k) => earlierSet.get(k)!);
  return { total, earlier, earlierQuarters, type: 'debit' };
}

/** Signed € not yet contracted through the selected quarter (see
 * {@link uncontractedBreakdown}). A live project is positive; a descoped one is
 * negative. */
export function uncontractedThroughQuarter(
  estimateByQuarter: Map<string, number>,
  woByQuarter: Record<string, string>,
  selectedQuarter: string,
  descoped = false,
): number {
  return uncontractedBreakdown(estimateByQuarter, woByQuarter, selectedQuarter, descoped).total;
}
