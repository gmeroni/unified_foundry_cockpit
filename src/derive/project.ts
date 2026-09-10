// Project-shaped derivations used by more than one view.

import type { CostBreakdown } from '@/engine';
import { orderedQuarters, resolveCreditWo } from '@/engine';
import type { FundingSource, MonthKey, Project, Sow } from '@/domain/types';
import { proratedEstimateByQuarter } from './estimateSplit';

/**
 * The calendar quarters a project's own horizon spans, chronological.
 * Ten call sites wrote `orderedQuarters(project.estimateMonths)` by hand.
 */
export function projectQuarters(project: Pick<Project, 'estimateMonths'>): string[] {
  return orderedQuarters(project.estimateMonths);
}

/** A project's months, chronological. Five call sites spelled out the spread-and-sort. */
export function projectMonths(project: Pick<Project, 'estimateMonths'>): MonthKey[] {
  return [...project.estimateMonths].sort();
}

/** True when the project is on a Work Order for that quarter (absent = pipeline). */
export function isContractedIn(project: Pick<Project, 'woByQuarter'>, quarterKey: string): boolean {
  const code = project.woByQuarter[quarterKey];
  return typeof code === 'string' && code.length > 0;
}

/** `SOW-B2 — Q3.26`, or just the code when the WO has no label. */
export function woLabel(code: string, label?: string | null): string {
  return label ? `${code} — ${label}` : code;
}

/** A code -> label lookup over the SOW registry, for the option maps. */
export function woLabeller(sows: ReadonlyArray<Sow>): (code: string) => string {
  const byCode = new Map(sows.map((s) => [s.code, s.label]));
  return (code) => woLabel(code, byCode.get(code));
}

export interface ProjectEstimateSplit {
  /** The quarters the project spans. */
  quarters: string[];
  /** Computed cost, total across those quarters. */
  actual: number;
  /** Computed cost per quarter, or undefined for a project with no cells. */
  actualByQuarter: Map<string, number> | undefined;
  /** The client estimate prorated over the quarters by cost share. */
  estimateByQuarter: Map<string, number>;
}

/**
 * The estimate-vs-actual split for one project.
 *
 * Five call sites repeated the same three-line preamble before calling
 * `proratedEstimateByQuarter` — and one of them (contractOfficial) re-summed the
 * per-quarter costs by hand instead of reading the total the engine already had,
 * which is the kind of divergence this collapses.
 */
export function projectEstimateSplit(
  project: Pick<Project, 'id' | 'estimateMonths' | 'clientEstimate'>,
  // `projectCost` is optional because the contract roll-up passes a narrower
  // slice of the breakdown and always uses `actualOverQuartersOnly`.
  cost: Pick<CostBreakdown, 'projectCostByQuarter'> & Partial<Pick<CostBreakdown, 'projectCost'>>,
  options: {
    /**
     * Sum the per-quarter costs over the project's OWN quarters instead of
     * taking the engine's project total. The two agree unless a cell sits in a
     * month outside its project's horizon — the contract roll-up has always
     * used the quarter-scoped sum, so it keeps it rather than silently moving a
     * client-facing figure.
     */
    actualOverQuartersOnly?: boolean;
  } = {},
): ProjectEstimateSplit {
  const quarters = projectQuarters(project);
  const actualByQuarter = cost.projectCostByQuarter.get(project.id);
  let actual: number;
  if (options.actualOverQuartersOnly) {
    actual = 0;
    for (const q of quarters) actual += actualByQuarter?.get(q) ?? 0;
  } else {
    actual = cost.projectCost?.get(project.id) ?? 0;
  }
  return {
    quarters,
    actual,
    actualByQuarter,
    estimateByQuarter: proratedEstimateByQuarter(
      project.clientEstimate,
      quarters,
      actualByQuarter,
      actual,
    ),
  };
}

/** One funding source's share of a project's cost. */
export interface FundingShare {
  source: FundingSource;
  /** 0..100, as the user types it. */
  pct: number;
  /** 0..1, for multiplying an amount. */
  share: number;
}

/**
 * How a project's cost divides across its funding source(s).
 *
 * Five views did this arithmetic inline — `secondaryPct / 100`, `1 - secShare`,
 * `100 - secondaryPct` — and one of them printed the raw `74.78%` beside
 * another's `74.8%`. Single source, primary first.
 */
export function fundingShares(
  project: Pick<Project, 'fundingSource' | 'fundingSplit'>,
): FundingShare[] {
  const split = project.fundingSplit;
  if (!split) return [{ source: project.fundingSource, pct: 100, share: 1 }];
  const secondary = split.secondaryPct / 100;
  return [
    { source: project.fundingSource, pct: 100 - split.secondaryPct, share: 1 - secondary },
    { source: split.secondarySource, pct: split.secondaryPct, share: secondary },
  ];
}

/**
 * True when a DESCOPED project still reduces net pipeline — i.e. it has a
 * positive estimate that has NOT been credited to a real Work Order.
 *
 * Four views carried this three-part guard (`descoped && !resolveCreditWo(...)
 * && (clientEstimate ?? 0) > 0`), and getting any part of it wrong
 * double-counts removed scope. It is the same rule `computeCost` applies when
 * it decides between `descopedEstimateByQuarter` and a WO credit.
 */
export function reducesNetPipeline(
  project: Pick<Project, 'descoped' | 'creditWo' | 'clientEstimate'>,
  knownWoCodes: ReadonlySet<string>,
): boolean {
  if (!project.descoped) return false;
  if ((project.clientEstimate ?? 0) <= 0) return false;
  return resolveCreditWo(project, knownWoCodes) === null;
}

/** The WO code contracted for that quarter, or null when the quarter is pipeline. */
export function woFor(project: Pick<Project, 'woByQuarter'>, quarterKey: string): string | null {
  const code = project.woByQuarter[quarterKey];
  return typeof code === 'string' && code.length > 0 ? code : null;
}
