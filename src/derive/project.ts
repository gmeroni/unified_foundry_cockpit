// Project-shaped derivations used by more than one view.

import type { CostBreakdown } from '@/engine';
import { orderedQuarters, resolveCreditWo } from '@/engine';
import type { FundingSource, ID, MonthKey, Project, Sow } from '@/domain/types';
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

/** Where a project's ADR came from. */
export type EffortRateBasis = 'project' | 'baseline';

export interface ProjectEffortSplit {
  /** The quarters the project spans. */
  quarters: string[];
  /** Planned man-days (Σ FTE × business days) — the engine's `projectMD`. */
  actualMD: number;
  /** Planned man-days per quarter, over `quarters`. */
  actualMDByQuarter: Map<string, number>;
  /**
   * The man-days the client Estimate pays for. Null when there is no Estimate,
   * or no ADR to convert it at (descoped, archived, or no baseline rate).
   */
  estimateMD: number | null;
  /** `estimateMD` per quarter, over `quarters`; empty when `estimateMD` is null. */
  estimateMDByQuarter: Map<string, number>;
  /** estimateMD − actualMD; null with `estimateMD`. */
  varianceMD: number | null;
  /**
   * The ADR — average daily rate, € per planned man-day — and the rate the
   * Estimate is converted at. Null for a descoped or archived project: it bills
   * nothing, so it has no rate, and none is invented for it.
   */
  rate: number | null;
  /** 'project' = Actual € ÷ planned MD; 'baseline' = no priced effort yet. */
  rateBasis: EffortRateBasis | null;
}

/**
 * A project's ADR, and its Estimate expressed in man-days beside the planned ones.
 *
 * THE ADR IS THE PROJECT'S OWN: Actual € ÷ planned man-days, over the quarters
 * that carry priced effort. It is a blend — rows pinned at different flat rates
 * and auto rows all average into it — which is what makes it the honest rate to
 * read a € figure back into days at.
 *
 * THE ESTIMATE IS CONVERTED QUARTER BY QUARTER: each quarter's prorated Estimate
 * € divided by that quarter's own average €/day. Because `projectEstimateSplit`
 * prorates the Estimate by Actual-cost share, this reduces to
 * `actualMD_q × Estimate / Actual`, and the total equals Estimate ÷ ADR exactly.
 * So the MD variance always has the € variance's sign — a project is never
 * "over" in euros and "under" in days. A single list rate would break that for
 * every row pinned below it, which is most of the live data.
 *
 * A PROJECT WITH NO PRICED EFFORT YET (Actual € is 0) has no rate of its own, so
 * its ADR is the baseline €/day and its Estimate converts at that over the even
 * split `proratedEstimateByQuarter` falls back to — and `rateBasis` says so,
 * because the screen must. Descoped and archived projects bill nothing by
 * design; they get no ADR and no Estimate MD rather than figures at an invented
 * rate.
 *
 * Display-only, like the € proration it builds on: nothing here feeds the engine.
 */
export function projectEffortSplit(
  project: Pick<Project, 'id' | 'estimateMonths' | 'clientEstimate' | 'descoped' | 'archived'>,
  cost: Pick<
    CostBreakdown,
    'projectCost' | 'projectCostByQuarter' | 'projectMD' | 'projectMDByQuarter'
  >,
  baselineRate: number,
): ProjectEffortSplit {
  const { quarters, actual, actualByQuarter, estimateByQuarter } = projectEstimateSplit(
    project,
    cost,
  );
  const mdByQuarter = cost.projectMDByQuarter.get(project.id);
  const actualMDByQuarter = new Map(quarters.map((q) => [q, mdByQuarter?.get(q) ?? 0]));
  const actualMD = cost.projectMD.get(project.id) ?? 0;

  const none: ProjectEffortSplit = {
    quarters,
    actualMD,
    actualMDByQuarter,
    estimateMD: null,
    estimateMDByQuarter: new Map(),
    varianceMD: null,
    rate: null,
    rateBasis: null,
  };
  if (project.descoped || project.archived) return none;

  // ---- The ADR --------------------------------------------------------------
  let rate: number | null = null;
  let rateBasis: EffortRateBasis | null = null;
  if (actual > 0) {
    let pricedCost = 0;
    let pricedMD = 0;
    for (const q of quarters) {
      const quarterCost = actualByQuarter?.get(q) ?? 0;
      const quarterMD = actualMDByQuarter.get(q) ?? 0;
      if (quarterCost > 0 && quarterMD > 0) {
        pricedCost += quarterCost;
        pricedMD += quarterMD;
      }
    }
    // Σ over priced quarters, so Estimate € ÷ this rate is exactly estimateMD.
    if (pricedMD > 0) rate = pricedCost / pricedMD;
    else if (actualMD > 0) rate = actual / actualMD;
    rateBasis = rate == null ? null : 'project';
  } else if (baselineRate > 0) {
    rate = baselineRate;
    rateBasis = 'baseline';
  }
  if (rate == null) return none;
  if (project.clientEstimate == null) return { ...none, rate, rateBasis };

  // ---- The Estimate, in man-days ---------------------------------------------
  const estimateMDByQuarter = new Map<string, number>();
  for (const q of quarters) {
    const quarterEstimate = estimateByQuarter.get(q) ?? 0;
    if (rateBasis === 'baseline') {
      estimateMDByQuarter.set(q, quarterEstimate / rate);
      continue;
    }
    const quarterCost = actualByQuarter?.get(q) ?? 0;
    const quarterMD = actualMDByQuarter.get(q) ?? 0;
    estimateMDByQuarter.set(
      q,
      quarterCost > 0 && quarterMD > 0 ? (quarterEstimate * quarterMD) / quarterCost : 0,
    );
  }

  let estimateMD = 0;
  for (const md of estimateMDByQuarter.values()) estimateMD += md;

  return {
    quarters,
    actualMD,
    actualMDByQuarter,
    estimateMD,
    estimateMDByQuarter,
    varianceMD: estimateMD - actualMD,
    rate,
    rateBasis,
  };
}

/**
 * What each project is QUOTED at, in man-days: its client Estimate converted at
 * its own ADR (`projectEffortSplit().estimateMD`) -- the "Estimate (… MD)" the
 * project card shows.
 *
 * NOT `projectMD`. That is the planned man-days behind the Actual (Σ FTE ×
 * business days of the staffing grid): what we plan to spend, not what the
 * client was quoted. The Delivery Monitor and the Timelines commercial panel
 * read it as the quote until 2026-12-21, so a project staffed below its
 * Estimate showed as over its quote.
 *
 * A PROJECT WITH NO QUOTE IS ABSENT, never 0: no Estimate, descoped, archived,
 * or no rate to convert at. 0 would read as "quoted at nothing" and every story
 * against it as over quote.
 */
export function quotedMDByProject(
  projects: ReadonlyArray<
    Pick<Project, 'id' | 'estimateMonths' | 'clientEstimate' | 'descoped' | 'archived'>
  >,
  cost: Pick<
    CostBreakdown,
    'projectCost' | 'projectCostByQuarter' | 'projectMD' | 'projectMDByQuarter'
  >,
  baselineRate: number,
): Map<ID, number> {
  const out = new Map<ID, number>();
  for (const p of projects) {
    const { estimateMD } = projectEffortSplit(p, cost, baselineRate);
    if (estimateMD !== null) out.set(p.id, estimateMD);
  }
  return out;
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
