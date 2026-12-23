// The Contract view's whole derivation, with no React in it.
//
// WHY A MODEL FILE EXISTS. Same reason cockpitModel.ts has one, and a sharper
// one here: this is the LEDGER screen, so every figure it prints is an
// assertion that some other figure on the same page adds up to it. The portfolio
// table, the Work Order table, the funding band and the rail each foot, and each
// carries its identity in a SENTENCE directly beneath it — naming the figures
// and the one they make. (There were four tables; the cost table went when the
// banner took over drawing the two bases against each other.) A sentence is the one kind of
// output that is worthless if it is wrong, and "€A + €B = €C" written by hand
// over a live table is the most dangerous thing this direction could ship,
// because it looks correct in every screenshot. So the identities are computed
// here, from the same roll-up the tables read, and they are pinned in
// contractModel.test.ts.
//
// ---------------------------------------------------------------------------
// THE TWO BASES, WHICH ARE THE REAL SUBJECT OF THIS SCREEN
// ---------------------------------------------------------------------------
//
// This app holds two different euro figures for the same work and the old
// Contract view printed both, 500px apart, with nothing saying so:
//
//   OFFICIAL  — what the client is on the hook for. Σ client ESTIMATE, phased
//               by Work Order. `derive/contractOfficial.ts` computes it.
//   COST      — what the work costs to deliver. Σ FTE × rate. `engine/cost.ts`
//               computes it, and it is what the funding breakdown has always
//               split four ways.
//
// On db/seed.sql every project's `clientEstimate` is null, so the OFFICIAL
// total is €0 while the COST total is €618,480. The old view rendered a 56px
// "€0" as the portfolio and a €618,480 funding table underneath it on the same
// scroll, and a reader had no way to know they were measuring different things.
// That is not a rendering bug — both figures are right — it is a LEDGER that
// does not foot and does not say why, which is the one failure this screen
// exists to prevent.
//
// So the basis is named everywhere a figure appears, both bases are footed
// separately, and `divergence` below is computed rather than left for the
// reader. `bannerTitle` fires on it.
//
// ---------------------------------------------------------------------------
// A DEFENDED ZERO IS NOT A MISSING FIGURE
// ---------------------------------------------------------------------------
//
// design/mockups/05-contract-stripi.html makes this distinction in its own
// page-local CSS and it is the whole argument of the screen: €0 contracted in a
// quarter the Work Orders genuinely do not reach is a DECISION somebody has to
// take; a project nobody has priced is an ABSENCE. Both would be "empty" in a
// naive table.
//
// `unpricedProjects` below is what tells them apart, and on the committed seed
// it is every project — which means the mockup's rare case is this dataset's
// normal one. Nothing here renders an em dash in place of a figure the official
// roll-up actually returned (that would move a pinned euro string in
// e2e/money.spec.ts for a cosmetic gain); the absence is carried by the banner,
// the captions and the `priced` flag instead. The em dash is used only where
// there is genuinely no value at all to print — a Work Order with no override.

import { FUNDING_SOURCES } from '@/domain/period';
import type { FundingSource, Project, Sow } from '@/domain/types';
import { FUND_MOD, type FundMod } from '@/domain/funding';
import type { CostBreakdown } from '@/engine';
import { fiscalYearLabel, fiscalYearOf, orderedFiscalYears } from '@/engine';
import { isIsoDate } from '@/domain/sowFields';
import { formatMoney } from '@/lib/format';
import { countWord, countWordCap, plural } from '@/lib/words';
import type { OfficialContract } from '@/derive/contractOfficial';
import { fundingShares, projectQuarters, woFor } from '@/derive/project';
import { formatTerm, isClosed } from '@/derive/workOrderTerm';

// ---------------------------------------------------------------------------
// Words — THE EXTRACTION THIS FILE ASKED FOR, LANDED
// ---------------------------------------------------------------------------
//
// This block used to hold cockpitModel.ts's helpers re-declared, under a note
// saying "they belong in `src/lib/words.ts`; this view does not own
// `src/lib`". It does now and they are there. The shared copy takes the TWELVE
// word list Capacity and Data were using, which is reachable from this file:
// the hatch sentence counts quarters, and a twelve-quarter horizon now reads
// "twelve of twelve" rather than "12 of 12".
//
// Imported at the top of this file. Nothing else here changed.

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

/** The two-letter code a funding source wears everywhere it is NOT alone. */
export const FUND_CODE: Record<FundMod, string> = {
  core: 'CO',
  growth: 'GR',
  value: 'VA',
  da: 'DA',
};

/** One quarter column of the portfolio ledger. */
export interface QuarterLine {
  quarterKey: string;
  fiscalYear: number;
  /** Official: Work Order effective, phased by estimate share. */
  contracted: number;
  /** Official: gross pipeline less descoped. */
  pipeline: number;
  /** contracted + pipeline. */
  total: number;
  /** Live project-quarters with work in this quarter. */
  parts: number;
  /** Of those, the ones carrying a Work Order code. */
  covered: number;
  /** parts − covered. Drives the hatch on the quarter chip. */
  unsigned: number;
}

/**
 * A Work Order whose value no quarter can hold: it has no project-quarter
 * carrying an estimate, so `deriveOfficialContract` has no share to phase it by
 * (the lump-sum WOs written before the horizon opened). Its value is in
 * `contracted` and in no quarter column.
 */
export interface LumpSum {
  code: string;
  amount: number;
  /** The term placed it in at least one year. False = it sits in No year. */
  placed: boolean;
}

/**
 * One row of the year ledger. A year is the CALENDAR year (engine/time.ts:
 * the app has no separate fiscal calendar), so it is the sum of its quarters
 * plus whatever lump sums its Work Orders' terms place in it.
 */
export interface YearLine {
  fiscalYear: number;
  /** 'FY26'. */
  label: string;
  contracted: number;
  /** Net, as the quarter ledger's pipeline row is. */
  pipeline: number;
  /** contracted + pipeline. */
  total: number;
  /** The horizon's quarters that fall in this year. */
  quarterKeys: string[];
  /** Lump-sum Work Orders whose term put some of their value in this year. */
  lumpSumCodes: string[];
}

/** What no year could hold. A residual, so the years always foot to the portfolio. */
export interface NoYearLine {
  contracted: number;
  pipeline: number;
  total: number;
  /** Lump-sum Work Orders with no usable term: the reason, when there is one. */
  codes: string[];
}

/** One Work Order row of the contract ledger. */
export interface SowLine {
  code: string;
  label?: string;
  projectCount: number;
  projectNames: string[];
  /** Official: Σ client estimate of the WO's contracted project-quarters. */
  estimate: number;
  /** Descoped client estimate credited against this WO. Reduces the computed. */
  credit: number;
  override: number | null;
  /** override ?? (estimate − credit). */
  effective: number;
  /** The override is set AND differs from what it replaced. */
  overridden: boolean;
  /** Who answers for the WO. Null when nobody has said. */
  owner: string | null;
  /** The term as words ("Jan 2026 – Mar 2027"). Null when neither date is set. */
  term: string | null;
  /** The term's raw ISO dates, for the Gantt. Null when unset or unreadable. */
  startDate: string | null;
  endDate: string | null;
  /** The end date has passed. No end date is open. See derive/workOrderTerm.ts. */
  closed: boolean;
}

/** One funding source row. */
export interface FundingLine {
  source: FundingSource;
  mod: FundMod;
  code: string;
  amount: number;
  /**
   * Share of the portfolio as a percentage to one decimal, apportioned by
   * LARGEST REMAINDER so the column foots to exactly 100.0 — which is what the
   * caption under the table claims, and naive rounding cannot promise.
   */
  share: number;
  projectCount: number;
}

/** One line of the rail's ask: a project-quarter nothing has signed for. */
export interface AskLine {
  key: string;
  projectName: string;
  quarterKey: string;
  /** Cost basis when nothing is priced, official estimate when something is. */
  amount: number;
  /** amount / exposure, 0..1. Both bars on the rail are a share of the total. */
  share: number;
  basis: Basis;
}

/** A WO code a project references that is not in the Work Order registry. */
export interface OrphanWo {
  code: string;
  amount: number;
}

export type Basis = 'official' | 'cost';

export interface ContractModel {
  // ---- scope -------------------------------------------------------------
  quarterKeys: string[];
  fiscalYears: number[];
  /** Live (not archived, not descoped) projects with work inside the horizon. */
  projectCount: number;
  /** Of those, the ones carrying no client estimate at all. */
  unpricedCount: number;
  woCount: number;
  /** Live project-quarters in the horizon, and the two halves of them. */
  partCount: number;
  coveredParts: number;
  unsignedParts: number;
  /** At least one live project carries a positive client estimate. */
  priced: boolean;

  // ---- the official ledger ----------------------------------------------
  contracted: number;
  grossPipeline: number;
  descoped: number;
  netPipeline: number;
  /** contracted + netPipeline. The headline figure. */
  portfolio: number;
  /** Contracted value no quarter could be given — lump-sum or off-horizon WOs. */
  contractedUnphased: number;

  // ---- the cost basis ----------------------------------------------------
  //
  // THE TWO HALVES SURVIVE THE TABLE THAT PRINTED THEM. The banner draws one
  // cost figure and the funding band splits it, but the sentences still say how
  // much of the cost sits inside a Work Order and how much outside one, and the
  // rail measures at cost when nothing is priced.
  costContracted: number;
  costPipeline: number;
  costTotal: number;
  /** costTotal − portfolio. The gap between what it costs and what it sells for. */
  divergence: number;

  // ---- the tables --------------------------------------------------------
  quarters: QuarterLine[];
  /**
   * contracted − Σ quarter cells: the contract no quarter column holds. The
   * quarter ledger prints it as its own column, so its Contracted row foots.
   */
  contractedNoQuarter: number;
  /** netPipeline − Σ quarter cells. Zero on every store met so far; drawn if not. */
  pipelineNoQuarter: number;
  /** Work Orders with value and no quarter to phase it into, in registry order. */
  lumpSums: LumpSum[];
  /** Ascending. Every year the horizon touches, and any a lump sum's term adds. */
  years: YearLine[];
  /** Null when every euro has a year (to within half a euro). */
  noYear: NoYearLine | null;
  /** EVERY Work Order, open and closed, in registry order. The footer foots all of them. */
  sows: SowLine[];
  sowEstimateTotal: number;
  sowCreditTotal: number;
  /** Σ of the overrides that are SET. The Override column's own total. */
  sowOverrideTotal: number;
  sowEffectiveTotal: number;
  overrideCount: number;
  /** Σ effective − Σ (estimate − credit). What the overrides are worth. */
  overrideDelta: number;
  /** Work Orders whose end date has passed. The Archive row's count. */
  closedCount: number;
  /** DISTINCT live projects on at least one Work Order. The Projects footer. */
  woProjectCount: number;
  funding: FundingLine[];
  fundingTotal: number;
  /** Σ of the per-source project counts. A split-funded project is in two. */
  fundingRowCount: number;
  orphanWos: OrphanWo[];

  // ---- the ask -----------------------------------------------------------
  /** The worst five unsigned project-quarters. A rail is a ranking, not a list. */
  asks: AskLine[];
  /** Σ `asks`. NOT `exposure` once more than five lines carry value. */
  asksTotal: number;
  /** Unsigned project-quarters carrying value that `asks` does not show. */
  asksRestCount: number;
  asksRest: number;
  /** Unsigned project-quarters carrying no value at all. Signing conjures nothing. */
  emptyParts: number;
  /** Σ of every unsigned project-quarter, in `exposureBasis`. */
  exposure: number;
  exposureBasis: Basis;
  /** Distinct projects behind `exposure`. */
  exposureProjects: number;

  // ---- the sentences -----------------------------------------------------
  eyebrow: string;
  headline: string;
  lede: string;
  ctaLabel: string;
  /** Null when there is nothing to warn about. */
  bannerTitle: string | null;
  bannerDetail: string;
  splitClaim: string;
  splitNote: string;
  quarterCap: string;
  yearClaim: string;
  yearNote: string;
  yearCap: string;
  woClaim: string;
  woCap: string;
  fundClaim: string;
  fundCap: string;
  railTitle: string;
  railP: string;
  railNote: string;
  /** Which other figure on the page this rail's total equals, when one does. */
  railFoot: string;
}

// ---------------------------------------------------------------------------
// The derivation
// ---------------------------------------------------------------------------

/** A ratio as a whole percentage, for prose. */
const pct = (ratio: number): number => Math.round(ratio * 100);

/**
 * A euro amount in thousands, with no symbol, for a grid whose column header
 * carries the unit.
 *
 * THE MOCKUP'S OWN TREATMENT, and it is a typographic decision with a
 * correctness benefit: five quarter columns of `€1,501,600` do not fit, and
 * `1,501.6` under a "Thousands of euro" header both fits and keeps the decimal
 * point as a fixed optical anchor down the column. `formatMoneyK` is the wrong
 * tool here — it re-states the `€` and the `k` in every cell, which is exactly
 * what the header exists to stop.
 *
 * IT LIVES IN THE MODEL AND NOT BESIDE THE TABLE, because a component file
 * that also exports a function breaks fast refresh (`react-refresh/
 * only-export-components`) — and because a formatter nothing can import is a
 * formatter nothing can test.
 */
export function thousands(n: number): string {
  const v = Math.round(n) / 1000;
  return v.toLocaleString('en-IE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/**
 * Shares to one decimal that sum to exactly 100.0.
 *
 * LARGEST REMAINDER, because the caption under the funding band CLAIMS the
 * four shares foot to 100% and naive per-row rounding cannot keep that promise:
 * four values ending .x5 round up together and the column reads 100.2. The
 * identity is the point of the table, so it is produced rather than hoped for.
 */
export function footingShares(amounts: number[], total: number): number[] {
  if (total <= 0) return amounts.map(() => 0);
  const exact = amounts.map((a) => (a / total) * 1000);
  const floored = exact.map((e) => Math.floor(e));
  let short = 1000 - floored.reduce((s, f) => s + f, 0);
  const order = exact
    .map((e, i) => ({ i, rem: e - Math.floor(e) }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  const out = [...floored];
  for (const { i } of order) {
    if (short <= 0) break;
    out[i] += 1;
    short -= 1;
  }
  return out.map((tenths) => tenths / 10);
}

/**
 * A lump sum spread over the calendar years of its Work Order's term.
 *
 * THE TERM IS THE ONLY DATE A LUMP SUM HAS. Every other euro on this page is
 * phased by the estimate of the project-quarters it was signed for; a Work
 * Order with no project behind it has none, so before this it sat in no
 * quarter and no year, and the quarter ledger's Contracted row was short by
 * exactly its value. The term is the delivery period the order was signed for,
 * which is the same thing the estimate phasing measures, at month precision.
 *
 *   both dates   split by months covered, inclusive ('2026-11' to '2027-02'
 *                is four months: two in each year)
 *   one date     the whole of it in that date's year
 *   neither      null: the caller puts it in No year and names it
 *
 * An unreadable date counts as absent, as it does in `formatTerm`. Display
 * only: the cost engine reads no term, and this function is not in it.
 */
export function placeByTerm(
  amount: number,
  term: { startDate?: string | null; endDate?: string | null },
): Map<number, number> | null {
  const start = isIsoDate(term.startDate) ? term.startDate : null;
  const end = isIsoDate(term.endDate) ? term.endDate : null;
  const one = start ?? end;
  if (one === null) return null;
  const yearOf = (iso: string): number => Number(iso.slice(0, 4));
  const monthOf = (iso: string): number => Number(iso.slice(5, 7));
  if (start === null || end === null) return new Map([[yearOf(one), amount]]);

  const sy = yearOf(start);
  const ey = yearOf(end);
  const months = (ey - sy) * 12 + (monthOf(end) - monthOf(start)) + 1;
  // src/domain/sowFields.ts refuses an end before the start, so this is a
  // store that predates the rule. Its start is the one date it is sure of.
  if (months <= 0) return new Map([[sy, amount]]);
  const out = new Map<number, number>();
  for (let y = sy; y <= ey; y++) {
    const from = y === sy ? monthOf(start) : 1;
    const to = y === ey ? monthOf(end) : 12;
    out.set(y, (amount * (to - from + 1)) / months);
  }
  return out;
}

export interface ContractModelInput {
  projects: ReadonlyArray<Project>;
  official: OfficialContract;
  cost: Pick<
    CostBreakdown,
    'projectCost' | 'projectCostByQuarter' | 'sowComputed' | 'contractedValue' | 'pipelineValue'
  >;
  /** The WO codes in the registry, for the orphan check. */
  knownWoCodes: ReadonlySet<string>;
  /**
   * The registry rows, for the owner and the term. The roll-up (`official`)
   * carries the money and deliberately nothing else: a term is an annotation and
   * derive/contractOfficial.ts is display-only money.
   */
  sows: ReadonlyArray<Pick<Sow, 'code' | 'owner' | 'startDate' | 'endDate'>>;
  /**
   * TODAY, INJECTED, as 'YYYY-MM-DD'. The model stays a pure function of its
   * inputs: reading the clock in here would make which Work Orders are archived
   * depend on when a test happened to run. The page passes `todayIso()`.
   */
  today: string;
}

export function buildContractModel(input: ContractModelInput): ContractModel {
  const { projects, official, cost, knownWoCodes, sows: registry, today } = input;
  const quarterKeys = official.quarterKeys;
  const inHorizon = new Set(quarterKeys);

  // ---- one pass over the live projects ------------------------------------
  //
  // THE SAME EXCLUSION RULE THE ROLL-UP USES. An archived or descoped project
  // is not portfolio value, and counting it here while `deriveOfficialContract`
  // skips it is how a caption stops matching the table above it.
  const live = projects.filter((p) => !p.archived && !p.descoped);

  interface Part {
    project: Project;
    quarterKey: string;
    wo: string | null;
    cost: number;
    estimate: number;
  }
  const parts: Part[] = [];
  const liveWithWork = new Set<string>();
  const onAnyWoIds = new Set<string>();
  const projectCountByWo = new Map<string, Set<string>>();

  for (const p of live) {
    const byQuarter = cost.projectCostByQuarter.get(p.id);
    const pipeEst = official.pipelineEstByProject.get(p.id);
    let hasWork = false;
    for (const q of projectQuarters(p)) {
      if (!inHorizon.has(q)) continue;
      const wo = woFor(p, q);
      const qCost = byQuarter?.get(q) ?? 0;
      const estimate = wo === null ? (pipeEst?.get(q) ?? 0) : 0;
      // A project-quarter with neither cost nor estimate is not a line of this
      // ledger. It is a month range somebody typed and never priced, and
      // counting it would make "six of eight project-quarters" a count of rows
      // rather than a count of work.
      if (qCost === 0 && estimate === 0 && wo === null) continue;
      hasWork = true;
      if (wo !== null) {
        onAnyWoIds.add(p.id);
        const set = projectCountByWo.get(wo) ?? new Set<string>();
        projectCountByWo.set(wo, set);
        set.add(p.id);
      }
      parts.push({ project: p, quarterKey: q, wo, cost: qCost, estimate });
    }
    if (hasWork) liveWithWork.add(p.id);
  }

  const projectCount = liveWithWork.size;
  const pricedProjects = live.filter(
    (p) => liveWithWork.has(p.id) && (p.clientEstimate ?? 0) > 0,
  ).length;
  const unpricedCount = projectCount - pricedProjects;
  const priced = pricedProjects > 0;

  const coveredParts = parts.filter((p) => p.wo !== null).length;
  const unsignedParts = parts.length - coveredParts;

  // ---- the quarter ledger --------------------------------------------------
  const quarters: QuarterLine[] = quarterKeys.map((q) => {
    const mine = parts.filter((p) => p.quarterKey === q);
    const covered = mine.filter((p) => p.wo !== null).length;
    const contracted = official.contractedByQuarter.get(q) ?? 0;
    const pipeline = official.netPipelineByQuarter.get(q) ?? 0;
    return {
      quarterKey: q,
      fiscalYear: fiscalYearOf(q),
      contracted,
      pipeline,
      total: contracted + pipeline,
      parts: mine.length,
      covered,
      unsigned: mine.length - covered,
    };
  });

  const contracted = official.contractedTotal;
  const grossPipeline = official.grossPipelineTotal;
  const descoped = official.descopedTotal;
  const netPipeline = official.netPipelineTotal;
  const portfolio = contracted + netPipeline;
  const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
  const termOf = new Map(registry.map((r) => [r.code, r] as const));

  // ---- the year ledger -----------------------------------------------------
  //
  // A YEAR IS ITS QUARTERS PLUS ITS LUMP SUMS, AND NO YEAR IS A RESIDUAL. The
  // quarters are the table below it, so a year cannot disagree with the
  // quarters it claims to sum. A lump sum is a Work Order the roll-up could not
  // phase (no estimate in any quarter: the same test `deriveOfficialContract`
  // applies), placed by its term. Whatever is left is computed as
  // `total − Σ years`, not collected from known causes, so the rows foot to the
  // banner's portfolio on any store, including one whose shape nobody here has
  // met yet.
  const EURO = 0.5;
  const contractedNoQuarter = contracted - sum(quarters.map((q) => q.contracted));
  const pipelineNoQuarter = netPipeline - sum(quarters.map((q) => q.pipeline));
  const lumpSums: LumpSum[] = [];
  const lumpByYear = new Map<number, number>();
  const lumpCodesByYear = new Map<number, string[]>();
  for (const s of official.sows) {
    let estTotal = 0;
    s.estByQuarter.forEach((v) => (estTotal += v));
    if (estTotal > 0 || Math.abs(s.effective) < EURO) continue;
    const row = termOf.get(s.code);
    const placed = row ? placeByTerm(s.effective, row) : null;
    lumpSums.push({ code: s.code, amount: s.effective, placed: placed !== null });
    placed?.forEach((amount, year) => {
      lumpByYear.set(year, (lumpByYear.get(year) ?? 0) + amount);
      const codes = lumpCodesByYear.get(year) ?? [];
      lumpCodesByYear.set(year, codes);
      codes.push(s.code);
    });
  }
  const yearKeys = [...new Set([...orderedFiscalYears(quarterKeys), ...lumpByYear.keys()])].sort(
    (a, b) => a - b,
  );
  const years: YearLine[] = yearKeys.map((fy) => {
    const mine = quarters.filter((q) => q.fiscalYear === fy);
    const yContracted = sum(mine.map((q) => q.contracted)) + (lumpByYear.get(fy) ?? 0);
    const yPipeline = sum(mine.map((q) => q.pipeline));
    return {
      fiscalYear: fy,
      label: fiscalYearLabel(fy),
      contracted: yContracted,
      pipeline: yPipeline,
      total: yContracted + yPipeline,
      quarterKeys: mine.map((q) => q.quarterKey),
      lumpSumCodes: lumpCodesByYear.get(fy) ?? [],
    };
  });
  const noYearContracted = contracted - sum(years.map((y) => y.contracted));
  const noYearPipeline = netPipeline - sum(years.map((y) => y.pipeline));
  const noYear: NoYearLine | null =
    Math.abs(noYearContracted) < EURO && Math.abs(noYearPipeline) < EURO
      ? null
      : {
          contracted: noYearContracted,
          pipeline: noYearPipeline,
          total: noYearContracted + noYearPipeline,
          codes: lumpSums.filter((l) => !l.placed).map((l) => l.code),
        };

  // COST CONTRACTED IS SUMMED FROM THE PARTS, NOT READ OFF `cost.contractedValue`,
  // and the two can differ legitimately: the engine attributes a cell to a WO
  // code whether or not that code is in the registry, so an ORPHAN WO is inside
  // `contractedValue` and outside the Work Order ledger below. Summing the
  // parts is what makes the ledger's own total equal to the rows above it;
  // `orphanWos` is where the difference is declared instead of being lost.
  let costContracted = 0;
  let costPipeline = 0;
  for (const part of parts) {
    if (part.wo !== null) costContracted += part.cost;
    else costPipeline += part.cost;
  }
  const costTotal = costContracted + costPipeline;

  // ---- the Work Order ledger ----------------------------------------------
  const nameOf = new Map(live.map((p) => [p.id, p.name] as const));
  const sows: SowLine[] = official.sows.map((s) => {
    const ids = projectCountByWo.get(s.code) ?? new Set<string>();
    const names = [...ids].map((id) => nameOf.get(id) ?? id).sort((a, b) => a.localeCompare(b));
    const row = termOf.get(s.code);
    return {
      code: s.code,
      label: s.label,
      projectCount: ids.size,
      projectNames: names,
      estimate: s.estimateComputed,
      credit: s.credit,
      override: s.override,
      effective: s.effective,
      overridden: s.override !== null && s.override !== s.estimateComputed - s.credit,
      owner: row?.owner ? row.owner : null,
      term: row ? formatTerm(row) : null,
      startDate: row && isIsoDate(row.startDate) ? row.startDate : null,
      endDate: row && isIsoDate(row.endDate) ? row.endDate : null,
      closed: row ? isClosed(row, today) : false,
    };
  });
  const woProjectCount = onAnyWoIds.size;
  const sowEstimateTotal = sum(sows.map((s) => s.estimate));
  const sowCreditTotal = sum(sows.map((s) => s.credit));
  const sowOverrideTotal = sum(sows.map((s) => s.override ?? 0));
  const sowEffectiveTotal = sum(sows.map((s) => s.effective));
  const overrideCount = sows.filter((s) => s.override !== null).length;
  const overrideDelta = sowEffectiveTotal - (sowEstimateTotal - sowCreditTotal);

  const orphanWos: OrphanWo[] = [];
  for (const [code, amount] of cost.sowComputed) {
    if (!knownWoCodes.has(code) && amount !== 0) orphanWos.push({ code, amount });
  }
  orphanWos.sort((a, b) => b.amount - a.amount);

  // ---- the funding ledger --------------------------------------------------
  //
  // COST BASIS, ALWAYS, and the table says so in its own caption. A funding
  // source pays for WORK; the client estimate is what the work is sold for, and
  // splitting that by source would answer a question nobody asks.
  const fundAmount = new Map<FundingSource, number>(FUNDING_SOURCES.map((s) => [s, 0]));
  const fundProjects = new Map<FundingSource, Set<string>>(
    FUNDING_SOURCES.map((s) => [s, new Set<string>()]),
  );
  for (const p of live) {
    const total = cost.projectCost.get(p.id) ?? 0;
    if (total <= 0) continue;
    for (const { source, share } of fundingShares(p)) {
      fundAmount.set(source, (fundAmount.get(source) ?? 0) + total * share);
      fundProjects.get(source)?.add(p.id);
    }
  }
  const fundingTotal = sum(FUNDING_SOURCES.map((s) => fundAmount.get(s) ?? 0));
  const shares = footingShares(
    FUNDING_SOURCES.map((s) => fundAmount.get(s) ?? 0),
    fundingTotal,
  );
  const funding: FundingLine[] = FUNDING_SOURCES.map((source, i) => ({
    source,
    mod: FUND_MOD[source],
    code: FUND_CODE[FUND_MOD[source]],
    amount: fundAmount.get(source) ?? 0,
    share: shares[i],
    projectCount: fundProjects.get(source)?.size ?? 0,
  }));

  // ---- the ask -------------------------------------------------------------
  //
  // THE UNSIGNED PROJECT-QUARTERS, WORST FIRST, AND NOT THE UNSIGNED QUARTERS.
  // The mockup ranks quarters because its contract ends on a date and every
  // project stops with it; that is one dataset's shape, not the rule. A Work
  // Order is raised against PROJECTS, so the unit that survives both shapes is
  // the project-quarter — and when several of them share a quarter the quarter
  // chip strip above already says so.
  const exposureBasis: Basis = priced ? 'official' : 'cost';
  const unsigned = parts
    .filter((p) => p.wo === null)
    .map((p) => ({ ...p, amount: exposureBasis === 'official' ? p.estimate : p.cost }))
    .filter((p) => p.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.project.name.localeCompare(b.project.name));
  const exposure = sum(unsigned.map((u) => u.amount));
  const asks: AskLine[] = unsigned.slice(0, 5).map((u) => ({
    key: `${u.project.id}|${u.quarterKey}`,
    projectName: u.project.name,
    quarterKey: u.quarterKey,
    amount: u.amount,
    share: exposure > 0 ? u.amount / exposure : 0,
    basis: exposureBasis,
  }));
  // THE RAIL CLAIMS ITS OWN LINES FOOT, SO THE REMAINDER HAS TO BE A FIGURE.
  // `asks` is the worst five; on a portfolio with six unsigned project-quarters
  // "the lines above foot to the exposure" is false by one row, and that is the
  // exact shape of the four sentences the Cockpit shipped that were true of the
  // code and wrong on the page. The leftovers are counted instead.
  const asksTotal = sum(asks.map((a) => a.amount));
  const asksRest = exposure - asksTotal;
  const asksRestCount = unsigned.length - asks.length;
  const emptyParts = unsignedParts - unsigned.length;
  const exposureProjects = new Set(unsigned.map((u) => u.project.id)).size;

  const divergence = costTotal - portfolio;

  const facts: Facts = {
    quarterKeys,
    projectCount,
    unpricedCount,
    woCount: official.sows.length,
    partCount: parts.length,
    coveredParts,
    unsignedParts,
    priced,
    contracted,
    grossPipeline,
    descoped,
    netPipeline,
    portfolio,
    costContracted,
    costPipeline,
    costTotal,
    divergence,
    quarters,
    contractedNoQuarter,
    pipelineNoQuarter,
    lumpSums,
    years,
    noYear,
    sows,
    sowEstimateTotal,
    sowCreditTotal,
    sowOverrideTotal,
    sowEffectiveTotal,
    overrideCount,
    overrideDelta,
    closedCount: sows.filter((s) => s.closed).length,
    woProjectCount,
    funding,
    fundingTotal,
    fundingRowCount: sum(funding.map((x) => x.projectCount)),
    orphanWos,
    asks,
    asksTotal,
    asksRestCount,
    asksRest,
    emptyParts,
    exposure,
    exposureBasis,
    exposureProjects,
  };

  return {
    ...facts,
    fiscalYears: orderedFiscalYears(quarterKeys),
    contractedUnphased: official.contractedUnphased,
    eyebrow: eyebrowFor(facts),
    headline: headlineFor(facts),
    lede: ledeFor(facts),
    ctaLabel: ctaLabelFor(facts),
    bannerTitle: bannerTitleFor(facts),
    bannerDetail: bannerDetailFor(facts),
    splitClaim: splitClaimFor(facts),
    splitNote: splitNoteFor(facts),
    quarterCap: quarterCapFor(facts),
    yearClaim: yearClaimFor(facts),
    yearNote: yearNoteFor(facts),
    yearCap: yearCapFor(facts),
    woClaim: woClaimFor(facts),
    woCap: woCapFor(facts),
    fundClaim: fundClaimFor(facts),
    fundCap: fundCapFor(facts),
    railTitle: railTitleFor(facts),
    railP: railPFor(facts),
    railNote: railNoteFor(facts),
    railFoot: railFootFor(facts),
  };
}

/** Everything a sentence is allowed to read. No sentence reads another. */
type Facts = Omit<
  ContractModel,
  | 'fiscalYears'
  | 'contractedUnphased'
  | 'eyebrow'
  | 'headline'
  | 'lede'
  | 'ctaLabel'
  | 'bannerTitle'
  | 'bannerDetail'
  | 'splitClaim'
  | 'splitNote'
  | 'quarterCap'
  | 'yearClaim'
  | 'yearNote'
  | 'yearCap'
  | 'woClaim'
  | 'woCap'
  | 'fundClaim'
  | 'fundCap'
  | 'railTitle'
  | 'railP'
  | 'railNote'
  | 'railFoot'
>;

// ---------------------------------------------------------------------------
// The sentences
// ---------------------------------------------------------------------------
//
// EVERY BRANCH IS A CLAIM, INCLUDING THE CLEAN ONE. "Contract & SOW" is a label
// and DESIGN.md's copy rule forbids it: a headline asserts the value, it does
// not describe the screen. The branch for a fully-signed, fully-priced
// portfolio says so out loud, because that is the most useful thing this screen
// can report when it is true.
//
// AND EVERY BRANCH IS A READING. The failure the Cockpit shipped four times was
// a sentence that was TRUE and WRONG — a superlative over a set of zeroes, a
// delta against an empty quarter. The equivalent here is any sentence that
// quotes a euro figure without naming which of the two bases produced it. None
// of them do.

const money = (n: number): string => formatMoney(Math.round(n));

function eyebrowFor(f: Facts): string {
  const first = f.quarterKeys[0];
  const last = f.quarterKeys[f.quarterKeys.length - 1];
  const span = !first ? 'no horizon' : first === last ? first : `${first} to ${last}`;
  return [
    span,
    `${f.woCount} ${plural(f.woCount, 'work order')}`,
    `${f.projectCount} ${plural(f.projectCount, 'project')}`,
  ].join(' · ');
}

function headlineFor(f: Facts): string {
  if (f.projectCount === 0) return 'Nothing has been planned into the horizon yet.';
  if (f.woCount === 0) {
    return `${countWordCap(f.projectCount)} ${plural(f.projectCount, 'project')} ${plural(f.projectCount, 'is', 'are')} running on no Work Order at all.`;
  }
  // THE SEED'S CASE, AND IT IS NOT AN EDGE ONE. Every clientEstimate in
  // db/seed.sql is null, so the official ledger is zero end to end. A headline
  // that printed "€0 is priced and nobody has signed it" would be arithmetic
  // rather than a claim — and the useful claim is the absence itself.
  if (!f.priced) {
    return `Not one of ${countWord(f.projectCount)} ${plural(f.projectCount, 'project')} carries a price the client has agreed.`;
  }
  if (f.netPipeline > 0) return `${money(f.netPipeline)} is priced and nobody has signed it.`;
  if (f.unsignedParts > 0) {
    return `Every priced euro is on a Work Order, and ${countWord(f.unsignedParts)} ${plural(f.unsignedParts, 'project-quarter')} ${plural(f.unsignedParts, 'is', 'are')} not.`;
  }
  return 'Every euro in the portfolio is on a Work Order.';
}

function ledeFor(f: Facts): string {
  const head =
    'Contracted is what a Work Order signs for. Net pipeline is everything else that has ' +
    'been priced. The two foot to the portfolio total.';
  if (f.projectCount === 0) {
    return `${head} Nothing has been entered against this horizon yet, so there is no ledger to foot.`;
  }
  if (!f.priced) {
    return (
      `${head} Both are read from each project’s client estimate and no project has one, so ` +
      `every official figure below is €0 by construction — a missing price, not a worthless ` +
      `portfolio. The work itself is costed at ${money(f.costTotal)}.`
    );
  }
  const signed =
    f.unsignedParts === 0
      ? 'Every project-quarter in the horizon sits on one.'
      : `${countWordCap(f.unsignedParts)} of ${countWord(f.partCount)} project-quarters sit on no Work Order, which is where the pipeline comes from.`;
  return `${head} ${signed}`;
}

function ctaLabelFor(f: Facts): string {
  if (!f.priced) return 'Price the portfolio';
  if (f.asks.length > 0) return `Raise a Work Order for ${f.asks[0].quarterKey}`;
  return 'Open the Work Orders';
}

// ---- the banner -----------------------------------------------------------
//
// ONE BANNER AT MOST, AND IT IS RANKED. Three things can be wrong with this
// screen at once and a column of three cautions is a column nobody reads. The
// order is by how badly the figure below it misleads: a ledger that is zero for
// a reason nobody can see beats value sitting outside the contract, which beats
// a Work Order code the registry has never heard of.

function bannerTitleFor(f: Facts): string | null {
  if (f.projectCount === 0) return null;
  if (!f.priced && f.costTotal > 0) {
    return 'Every official figure on this page is zero. The work is not.';
  }
  if (f.unsignedParts > 0 && f.exposure > 0) {
    return `${money(f.exposure)} of value sits on no Work Order`;
  }
  if (f.orphanWos.length > 0) {
    return `${countWordCap(f.orphanWos.length)} Work Order ${plural(f.orphanWos.length, 'code')} ${plural(f.orphanWos.length, 'is', 'are')} not in the registry`;
  }
  return null;
}

function bannerDetailFor(f: Facts): string {
  if (f.projectCount === 0) return '';
  if (!f.priced && f.costTotal > 0) {
    return (
      `Contracted and pipeline are read from each project’s client estimate. ` +
      `${countWordCap(f.unpricedCount)} of ${countWord(f.projectCount)} ${plural(f.projectCount, 'project')} ${plural(f.unpricedCount, 'has', 'have')} none, ` +
      `so the ledger foots to €0. The same work costs ${money(f.costTotal)} to deliver — ` +
      `${money(f.costContracted)} of it inside a Work Order and ${money(f.costPipeline)} outside one — ` +
      `and that is the figure the funding band splits.`
    );
  }
  if (f.unsignedParts > 0 && f.exposure > 0) {
    const where =
      f.exposureProjects === 1
        ? `${f.asks[0]?.projectName ?? 'One project'} is the whole of it`
        : `${countWordCap(f.exposureProjects)} projects carry it`;
    return (
      `${countWordCap(f.unsignedParts)} of ${countWord(f.partCount)} project-quarters carry work ` +
      `with no Work Order against them. ${where}, and the exposure is ${money(f.exposure)}.`
    );
  }
  if (f.orphanWos.length > 0) {
    return (
      `${f.orphanWos.map((o) => o.code).join(', ')} — referenced by a project but absent from the ` +
      `Work Order list, so ${money(sumOf(f.orphanWos))} of cost is attributed to a Work Order the ` +
      `ledger below cannot show.`
    );
  }
  return '';
}

const sumOf = (xs: OrphanWo[]): number => xs.reduce((s, x) => s + x.amount, 0);

// ---- the split band -------------------------------------------------------

function splitClaimFor(f: Facts): string {
  if (f.partCount === 0) return 'Nothing has been planned into the horizon yet.';
  if (f.unsignedParts === 0) {
    return `Every project-quarter in the horizon sits on a Work Order.`;
  }
  if (f.coveredParts === 0) {
    return `Not one of ${countWord(f.partCount)} project-quarters sits on a Work Order.`;
  }
  return (
    `${countWordCap(f.coveredParts)} of ${countWord(f.partCount)} project-quarters sit on a ` +
    `Work Order; ${countWord(f.unsignedParts)} ${plural(f.unsignedParts, 'sits', 'sit')} on nothing.`
  );
}

function splitNoteFor(f: Facts): string {
  const head =
    'Solid is covered by a Work Order. The hatch is priced and unsigned, and it takes no ' +
    'colour at all — the pattern is the whole signal.';
  if (f.quarterKeys.length === 0) return head;
  const hatched = f.quarters.filter((q) => q.unsigned > 0);
  if (hatched.length === 0) {
    return `${head} Nothing in this horizon is hatched: every quarter is fully covered.`;
  }
  if (hatched.length === f.quarters.length) {
    return `${head} Every quarter in the horizon carries at least one unsigned project.`;
  }
  return `${head} ${countWordCap(hatched.length)} of ${countWord(f.quarters.length)} quarters ${plural(hatched.length, 'carries', 'carry')} an unsigned project: ${hatched.map((q) => q.quarterKey).join(', ')}.`;
}

function quarterCapFor(f: Facts): string {
  const identity = `Contracted ${money(f.contracted)} plus pipeline ${money(f.netPipeline)} is the ${money(f.portfolio)} portfolio, and every quarter column foots the same way.`;
  // ONLY WHEN IT IS TRUE. A lump-sum override is contract with no project
  // estimate behind it, so an unpriced portfolio can still carry one.
  if (!f.priced && Math.abs(f.portfolio) < 0.5) {
    return (
      `${identity} All three are €0 because every figure in this table is the client estimate ` +
      `and no project carries one — a missing price, not a defended zero.`
    );
  }
  const netNote =
    f.descoped > 0
      ? ` Pipeline is net: ${money(f.grossPipeline)} priced less ${money(f.descoped)} descoped.`
      : '';
  return `${identity}${netNote}${noQuarterNote(f)}`;
}

/**
 * The No quarter column, explained. Empty when the column is not drawn.
 *
 * IT NAMES THE WORK ORDERS ONLY WHEN THEY ARE THE WHOLE OF IT. The column is a
 * residual (contracted − Σ quarter cells) and the lump sums are one known cause
 * of it; a sentence that pinned the whole residual on them while some of it
 * came from elsewhere would be the true-and-wrong sentence this file exists to
 * prevent.
 */
function noQuarterNote(f: Facts): string {
  if (!hasNoQuarter(f)) return '';
  const lumpTotal = f.lumpSums.reduce((s, l) => s + l.amount, 0);
  const n = f.lumpSums.length;
  if (
    n > 0 &&
    Math.abs(lumpTotal - f.contractedNoQuarter) < 0.5 &&
    Math.abs(f.pipelineNoQuarter) < 0.5
  ) {
    // WHERE THE YEAR TABLE PUTS THEM, SAID PER CODE. "Places them by term" over
    // a set where one has no term is the sentence that is true of most rows.
    const placed = f.lumpSums.filter((l) => l.placed).map((l) => l.code);
    const held = f.lumpSums.filter((l) => !l.placed).map((l) => l.code);
    const where =
      held.length === 0
        ? `places ${plural(n, 'it', 'them')} by term`
        : placed.length === 0
          ? `holds ${plural(n, 'it', 'them')} in No year until ${plural(n, 'it has', 'they have')} a term`
          : `places ${listOf(placed)} by term and holds ${listOf(held)} in No year`;
    return (
      ` No quarter is ${money(f.contractedNoQuarter)} on ${listOf(f.lumpSums.map((l) => l.code))}, ` +
      `${plural(n, 'a Work Order', 'Work Orders')} with no project behind ${plural(n, 'it', 'them')} to phase by; ` +
      `the year table above ${where}.`
    );
  }
  return ` No quarter is ${money(f.contractedNoQuarter + f.pipelineNoQuarter)} of the portfolio the horizon’s quarters do not hold.`;
}

/** The quarter ledger draws a No quarter column. One test, shared by the view. */
export function hasNoQuarter(
  m: Pick<ContractModel, 'contractedNoQuarter' | 'pipelineNoQuarter'>,
): boolean {
  return Math.abs(m.contractedNoQuarter) >= 0.5 || Math.abs(m.pipelineNoQuarter) >= 0.5;
}

/** 'A', 'A and B', 'A, B and C'. */
function listOf(xs: string[]): string {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

// ---- the year band --------------------------------------------------------

/**
 * A year's contracted share as words, and never a rounding that lies.
 *
 * "100% signed" while a euro of pipeline is open, or "0% signed" over a year
 * that carries contract, is the superlative-over-a-rounding failure the
 * Cockpit shipped: the figure rounds, the claim does not. So the ends are
 * words that are only said when they are exact, and everything between them
 * is held to 1..99.
 */
function signedShare(y: YearLine): string {
  const p = signedPct(y.contracted, y.pipeline);
  if (p === 100) return `${y.label} is fully signed`;
  if (p === 0) return `${y.label} has nothing signed`;
  return `${y.label} is ${p}% signed`;
}

/**
 * Contracted as a whole percent of contracted + pipeline, where 100 and 0 are
 * only ever EXACT: anything with half a euro on both sides is held to 1..99.
 * Null when there is nothing to split. Exported because the year table prints
 * it beside each bar, and the claim above it must print the same number.
 */
export function signedPct(contracted: number, pipeline: number): number | null {
  const c = Math.max(0, contracted);
  const p = Math.max(0, pipeline);
  if (c < 0.5 && p < 0.5) return null;
  if (p < 0.5) return 100;
  if (c < 0.5) return 0;
  return Math.min(99, Math.max(1, Math.round((c / (c + p)) * 100)));
}

function yearClaimFor(f: Facts): string {
  const carrying = f.years.filter((y) => y.total >= 0.5);
  if (carrying.length === 0) {
    if (f.portfolio >= 0.5) return 'None of the portfolio has a year yet.';
    return f.priced
      ? 'No year carries any contract value yet.'
      : 'No year carries a price the client has agreed.';
  }
  if (carrying.length === 1) {
    const y = carrying[0];
    if (y.pipeline < 0.5) return `${signedShare(y)}: ${money(y.contracted)} on Work Orders.`;
    return `${signedShare(y)}: ${money(y.pipeline)} of it is still pipeline.`;
  }
  return `${carrying.map(signedShare).join('; ')}.`;
}

function yearNoteFor(f: Facts): string {
  const head =
    'A year is the calendar year: the sum of its quarters in the table below, at client estimate.';
  const placed = f.lumpSums.filter((l) => l.placed).map((l) => l.code);
  const lumps =
    placed.length === 0
      ? ''
      : ` ${listOf(placed)} ${plural(placed.length, 'has', 'have')} no project and so no quarter; ` +
        `${plural(placed.length, 'it is', 'they are')} placed by ${plural(placed.length, 'its', 'their')} term.`;
  if (!f.noYear) return `${head}${lumps}`;
  const codes = f.noYear.codes;
  const n = codes.length;
  const rest =
    n > 0
      ? ` ${listOf(codes)} ${plural(n, 'has', 'have')} neither a quarter nor a term, so ` +
        `${money(f.noYear.total)} sits in No year. Give ${plural(n, 'it', 'them')} a term under ` +
        `Financials settings → Work Order registry and ${plural(n, 'it moves', 'they move')} into ${plural(n, 'its', 'their')} year.`
      : ` ${money(f.noYear.total)} of the portfolio falls in no quarter of the horizon, so it sits in No year.`;
  return `${head}${lumps}${rest}`;
}

function yearCapFor(f: Facts): string {
  const terms = f.years.map((y) => `${y.label} ${money(y.total)}`);
  if (f.noYear) terms.push(`no year ${money(f.noYear.total)}`);
  const identity =
    `${terms.join(' + ')} = the ${money(f.portfolio)} portfolio: ` +
    `${money(f.contracted)} contracted and ${money(f.netPipeline)} pipeline, and every row foots the same way.`;
  if (!f.priced && f.portfolio < 0.5) {
    return `${identity} All of it is €0 because no project carries a client estimate.`;
  }
  return identity;
}

// ---- the Work Order ledger ------------------------------------------------

function woClaimFor(f: Facts): string {
  if (f.woCount === 0) return 'No Work Order exists yet.';
  if (f.overrideCount > 0 && f.overrideDelta !== 0) {
    const dir = f.overrideDelta > 0 ? 'above' : 'below';
    const delta = money(Math.abs(f.overrideDelta));
    // ONE OVERRIDE NAMES ITS ROW; SEVERAL CANNOT, because `overrideDelta` is the
    // SUM of every override's difference and a sentence that put that sum next to
    // one Work Order's code would attribute the other eight's money to it.
    if (f.overrideCount === 1) {
      const s = f.sows.find((x) => x.override !== null);
      if (s) return `${s.code} is signed ${delta} ${dir} its own estimate.`;
    }
    return `${countWordCap(f.overrideCount)} overrides put the contract ${delta} ${dir} the estimates.`;
  }
  if (!f.priced) return 'No Work Order has an estimate behind it.';
  return 'Every Work Order is worth its estimate, and no override replaces one.';
}

function woCapFor(f: Facts): string {
  if (f.woCount === 0) return 'There is no Work Order to foot.';

  // THE PROJECTS FOOTER IS DISTINCT PROJECTS AND THE ROWS ARE NOT. A project
  // whose quarters sit on two Work Orders is a row under each, so the column
  // adds to more than the footer prints — the same situation the funding band
  // reconciles for split-funded projects, and a footer that does not foot has to
  // say why.
  const rowSum = f.sows.reduce((s, x) => s + x.projectCount, 0);
  const shared =
    rowSum === f.woProjectCount
      ? ''
      : ` ${countWordCap(rowSum - f.woProjectCount)} ${plural(rowSum - f.woProjectCount, 'project sits', 'projects sit')} on more than one Work Order, which is why the rows add to ${rowSum} and the footer prints ${f.woProjectCount}.`;
  // A CLOSED ORDER IS STILL CONTRACTED MONEY. The archive hides its row and
  // nothing else, so the sentence says the footer did not follow it.
  const archived =
    f.closedCount === 0
      ? ''
      : ` ${countWordCap(f.closedCount)} closed ${plural(f.closedCount, 'order is', 'orders are')} in the archive and the footer ${plural(f.closedCount, 'includes it', 'includes them')}.`;

  if (!f.priced) {
    return (
      `Every estimate is €0, so every value is €0: the Work Orders exist and nothing has ` +
      `been priced into them. That is the whole of why the banner reads zero.${shared}${archived}`
    );
  }
  const base = `${money(f.sowEstimateTotal)} of estimate${f.sowCreditTotal > 0 ? ` less ${money(f.sowCreditTotal)} of descoped credit` : ''} is ${money(f.sowEstimateTotal - f.sowCreditTotal)}.`;
  if (f.overrideCount === 0) {
    return `${base} No override is set, so the contracted total is the same ${money(f.sowEffectiveTotal)}, and it is the Contracted figure in the banner.${shared}${archived}`;
  }
  return (
    `${base} ${countWordCap(f.overrideCount)} ${plural(f.overrideCount, 'override')} ${plural(f.overrideCount, 'replaces', 'replace')} ` +
    `${plural(f.overrideCount, 'its row', 'their rows')}, and the contracted total is ${money(f.sowEffectiveTotal)} — the ${money(Math.abs(f.overrideDelta))} ` +
    `difference is the whole of it, and it is the Contracted figure in the banner.${shared}${archived}`
  );
}

// ---- the funding ledger ---------------------------------------------------

/**
 * The funding head's claim.
 *
 * NO STOCK PHRASES, AND THE FIRST DRAFT HAD THREE. "Funds two euros in every
 * five" fires anywhere from 40% to 50%, which on the seed's 48.5% is closer to
 * one in two than to two in five — a figure of speech standing in for a
 * reading, which is the whole failure mode this file exists to prevent. The
 * second draft replaced it with "more than the other three together", and
 * that was worse: it is FALSE on the seed (300,080 against 318,400) and it
 * reads as arithmetic, so nobody would check it. Both are gone. What is left
 * is a comparison the model actually performs.
 */
function fundClaimFor(f: Facts): string {
  if (f.fundingTotal <= 0) return 'No funding source carries any cost yet.';
  const ranked = [...f.funding].sort((a, b) => b.amount - a.amount);
  const top = ranked[0];
  const rest = f.fundingTotal - top.amount;
  const others = ranked.filter((x) => x.amount > 0).length - 1;
  // EXACTLY HALF IS NEITHER OF THE SENTENCES BELOW, AND IT USED TO GET THE
  // WRONG ONE. At 50% the first guard is false -- it claims MORE than half --
  // and the second is too, because `top.amount > rest` cannot hold when they
  // are equal. So it fell through to a sentence ending "no single source funds
  // half", contradicting the 50% printed in its own first clause. A 50/50
  // funding split across every project reaches it.
  //
  // HALF A EURO OF TOLERANCE, because these amounts are `total * share` in
  // floating point: a mathematically exact half does not reliably compare
  // equal, and half a euro is below the resolution `money()` renders at, so
  // the branch taken and the figure printed beside it cannot disagree.
  const EURO = 0.5;
  const half = f.fundingTotal / 2;
  if (top.amount > half + EURO) {
    return `${top.source} funds more than half the portfolio.`;
  }
  if (Math.abs(top.amount - half) <= EURO) {
    return `${top.source} funds exactly half the portfolio.`;
  }
  if (top.amount > rest && others > 0) {
    return `${top.source} funds more of the portfolio than the other ${countWord(others)} ${plural(others, 'source')} together.`;
  }
  return `${top.source} is the largest source at ${top.share}%, and no single source funds half.`;
}

function fundCapFor(f: Facts): string {
  if (f.fundingTotal <= 0) return 'No live project carries any cost to split.';
  const carriers = f.funding.filter((x) => x.amount > 0);
  const terms = carriers.map((x) => money(x.amount)).join(' + ');
  // THE PROJECT COLUMN DOES NOT FOOT TO THE PROJECT COUNT WHEN A PROJECT IS
  // SPLIT-FUNDED, and the table prints both figures, so the caption has to be
  // the one that reconciles them rather than leaving the reader to notice.
  const split =
    f.fundingRowCount === f.projectCount
      ? ''
      : ` ${countWordCap(f.fundingRowCount - f.projectCount)} ${plural(f.fundingRowCount - f.projectCount, 'project is', 'projects are')} split across two sources, which is why the project column comes to ${f.fundingRowCount} and not ${f.projectCount}.`;
  // THE EQUALITY IS CLAIMED ONLY WHEN IT HOLDS. The banner's cost is summed over
  // the horizon's project-quarters and this band over each project's whole
  // cost; they are the same money on every store this has met, and a caption
  // that said so unconditionally would be the one sentence on the page that is
  // right on the seed and wrong on a deployment that proves otherwise.
  const same = Math.abs(f.fundingTotal - f.costTotal) < 0.5;
  const tie = same
    ? `, the internal cost in the banner`
    : `. The banner measures ${money(f.costTotal)} in the horizon, so the two differ by ${money(Math.abs(f.fundingTotal - f.costTotal))}`;
  return (
    `${terms} = ${money(f.fundingTotal)}${tie}, cut ` +
    `${carriers.length === 4 ? 'four' : countWord(carriers.length)} ways. The shares are ` +
    `apportioned by largest remainder, so they foot to exactly 100%.${split}`
  );
}

// ---- the rail -------------------------------------------------------------

function railTitleFor(f: Facts): string {
  if (f.exposure <= 0 || f.asks.length === 0) return 'Nothing is running outside the contract';
  if (f.asks.length === 1) {
    return `One signature closes the whole of it`;
  }
  const first = f.asks[0];
  const share = pct(first.share);
  if (share >= 50) return `One signature closes ${share}% of the exposure`;
  return `${countWordCap(f.exposureProjects)} ${plural(f.exposureProjects, 'project')} ${plural(f.exposureProjects, 'is', 'are')} running outside the contract`;
}

function railPFor(f: Facts): string {
  if (f.exposure <= 0 || f.asks.length === 0) {
    return 'Every project-quarter carrying work in this horizon sits on a Work Order, so there is nothing here to sign.';
  }
  const basis =
    f.exposureBasis === 'cost'
      ? 'at internal cost, because nothing here is priced to the client'
      : 'at client estimate';
  const first = f.asks[0];
  return (
    `${money(f.exposure)} of work ${basis}, across ${countWord(f.asks.length)} ` +
    `${plural(f.asks.length, 'project-quarter')}. ${first.projectName} in ${first.quarterKey} is the ` +
    `largest at ${money(first.amount)} — ${pct(first.share)}% of everything unsigned.`
  );
}

function railNoteFor(f: Facts): string {
  if (f.exposure <= 0) {
    return f.partCount === 0
      ? 'There is nothing in the horizon to cover.'
      : `All ${countWord(f.partCount)} project-quarters in the horizon are covered.`;
  }
  const shown = f.asks.length;
  const base =
    f.asksRestCount > 0
      ? `The ${countWord(shown)} lines above come to ${money(f.asksTotal)} of the ${money(f.exposure)} unsigned; ${countWord(f.asksRestCount)} further ${plural(f.asksRestCount, 'project-quarter')} ${plural(f.asksRestCount, 'carries', 'carry')} the remaining ${money(f.asksRest)}.`
      : `${countWordCap(shown)} ${plural(shown, 'line')} above ${plural(shown, 'foots', 'foot')} to ${money(f.exposure)}, which is the unsigned column of the ledger.`;
  if (f.emptyParts > 0) {
    return `${base} ${countWordCap(f.emptyParts)} further ${plural(f.emptyParts, 'project-quarter')} ${plural(f.emptyParts, 'carries', 'carry')} no value at all, so ${plural(f.emptyParts, 'it is', 'they are')} in none of these figures and signing will not conjure ${plural(f.emptyParts, 'it', 'them')}.`;
  }
  return base;
}

/**
 * The rail's cross-check against another table on the same page — stated only
 * when one actually holds.
 *
 * THE EASY VERSION OF THIS SENTENCE IS WRONG HALF THE TIME. "The same figure
 * is the internal cost outside a Work Order" is true when the exposure is
 * measured at COST, because that sum is `costPipeline` by construction; it is
 * false the moment anything is priced, because the exposure then switches to
 * the client estimate and `costPipeline` does not. Two figures that happen to
 * be equal on one dataset is exactly the claim this screen must not make. (It
 * used to name the Unassigned row of the Work Order table; that row went with
 * the cost ledger and the sentence moved to the figure that remains.)
 */
function railFootFor(f: Facts): string {
  if (f.exposure <= 0) return 'There is nothing outside a Work Order to measure.';
  if (f.exposureBasis === 'cost') {
    return `The same ${money(f.exposure)} is the part of the internal cost that sits outside a Work Order.`;
  }
  // GROSS, NOT NET. The exposure is the sum of the unsigned project-quarters'
  // own estimates; the banner's pipeline figure is that same sum LESS descoped
  // scope. They are equal only while nothing has been descoped, and claiming
  // the banner figure unconditionally would be a sentence that is right on the
  // seed and wrong on the deployment.
  if (f.descoped > 0) {
    return `The same ${money(f.exposure)} is the gross pipeline; the banner shows ${money(f.netPipeline)} net, after ${money(f.descoped)} of descoped scope.`;
  }
  return `The same ${money(f.exposure)} is the net pipeline in the banner.`;
}
