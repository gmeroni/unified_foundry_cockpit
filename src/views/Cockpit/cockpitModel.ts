// The Cockpit's whole derivation, with no React in it.
//
// WHY A MODEL FILE EXISTS NOW. The headline on this screen is a SENTENCE
// COMPUTED FROM THE DATA — "September is short three skills." — and a sentence
// is the one kind of output that is worthless if it is wrong. A hardcoded
// claim above a live grid is the failure mode this direction is most exposed
// to, because it looks correct in every screenshot. So the claim is derived
// here, beside the figures it claims about, and it is tested.
//
// THE TOLERANCE IS ABSOLUTE AND THAT IS A CHANGE. The ramp used to be relative:
// `divergingTint(gap, maxAbsOnScreen)`, four buckets scaled to the worst cell
// visible. Two things were wrong with it.
//
//   1. The same gap changed colour when you changed quarter. A −0.4 cell was
//      pale beside a −5 and nearly full beside a −0.6, so the heatmap could not
//      be read without first reading its own maximum.
//   2. It had no way to say "no decision needed". Every non-zero gap got a
//      bucket, so a quarter that is fine still paints. ±0.5 FTE is not a
//      staffing decision — it is rounding on a monthly headcount — and the
//      screen should say so by drawing nothing at all.
//
// So the band is ±0.5 FTE, absolute, and it is the SAME number the Trend
// sparkline draws as a grey strip. That is what makes "this row left the band"
// a shape before it is a hue, which is the deuteranopia answer: red and teal
// are the worst pair there is for it, so nothing on this screen may depend on
// telling them apart.
//
// THREE SHORTFALL STEPS AND TWO SURPLUS STEPS, and the asymmetry is the same
// one tokens.css spells out for the 15/30/46 against 12/24/38 ramp: a shortfall
// is a decision and a surplus is not. Here it is structural rather than only
// tonal — the shortfall side can say "more than two" and the surplus side
// stops at "more than one", because nobody triages spare capacity by severity.

import type { MonthKey } from '@/domain/types';
import type { Estimate, EstimateRow, Project, SkillProfile } from '@/domain/types';
import type { GapCell } from '@/engine';
import { monthLabel } from '@/engine';

/**
 * The band, in FTE, inside which a gap is not a decision.
 *
 * ONE CONSTANT, READ BY FOUR THINGS: the cell tint, the Trend sparkline's grey
 * strip, the Cover meter's hue, and the headline's count of short skills. The
 * mockup drew the strip and the swatches from two hand-written copies of this
 * number and they had already drifted apart by the time it shipped.
 */
export const TOLERANCE = 0.5;

/**
 * Where a gap sits relative to the tolerance band.
 *
 * Negative is short, positive is spare, 0 is inside the band. The magnitude is
 * the ramp step, so `-3` is the deepest tint and `0` draws nothing.
 */
export type GapBand = -3 | -2 | -1 | 0 | 1 | 2;

export function gapBand(gap: number): GapBand {
  if (gap <= -2) return -3;
  if (gap <= -1) return -2;
  if (gap < -TOLERANCE) return -1;
  if (gap > 1) return 2;
  if (gap > TOLERANCE) return 1;
  return 0;
}

/** Inside the band — no decision needed. */
export const inTolerance = (gap: number): boolean => Math.abs(gap) <= TOLERANCE;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** '2026-09' -> 'September'. The heatmap's own labels stay abbreviated. */
export function monthName(month: MonthKey): string {
  const index = Number(month.slice(5, 7)) - 1;
  return MONTH_NAMES[index] ?? month;
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/**
 * A count, as a word up to ten and as a figure past it.
 *
 * In PROSE only. Every number that is a measurement stays a numeral in a
 * tabular face — this is for the headline and the lede, where "short three
 * skills" is a claim and "short 3 skills" is a readout.
 */
export function countWord(n: number): string {
  return WORDS[n] ?? String(n);
}

const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);

/** One month column of one skill row. */
export interface HeatMonth {
  monthKey: MonthKey;
  label: string;
  supply: number;
  demand: number;
  gap: number;
  band: GapBand;
}

/** One skill row of the heatmap. */
export interface HeatRow {
  skillId: string;
  skillName: string;
  /** Quarter-average demand. FTE is a rate: it averages over months. */
  need: number;
  /** Quarter-average staffed supply. */
  have: number;
  /** have / need, or null when nothing is needed and the ratio is undefined. */
  cover: number | null;
  months: HeatMonth[];
  qGap: number;
  qBand: GapBand;
  /** The row's worst single month, for the ranking and for the row's own copy. */
  worst: HeatMonth | null;
}

export interface MonthTotal {
  monthKey: MonthKey;
  label: string;
  supply: number;
  demand: number;
  gap: number;
  /** supply / demand, or null when there is no demand to cover. */
  cover: number | null;
  /** Skills short by more than the tolerance, this month. */
  shortSkills: number;
}

export interface RankedCell {
  skillId: string;
  skillName: string;
  monthKey: MonthKey;
  label: string;
  gap: number;
  supply: number;
  demand: number;
  /** This cell's share of the worst cell on screen, for the ranking meter. */
  share: number;
  /** True when the same skill is also short in the month before this one. */
  repeat: boolean;
}

export interface CockpitModel {
  quarterKey: string;
  months: MonthKey[];
  skillCount: number;
  cellCount: number;

  avgSupply: number;
  avgDemand: number;
  netGap: number;
  /** avgSupply / avgDemand, or null when nothing is demanded. */
  coverage: number | null;

  shortCells: number;
  slackCells: number;
  outsideBand: number;
  /** Distinct skills with at least one cell below the band. */
  shortSkillCount: number;
  /** Distinct skills short in two or more CONSECUTIVE months of the quarter. */
  repeatSkillCount: number;

  rows: HeatRow[];
  totals: MonthTotal[];
  ranking: RankedCell[];

  /** The month the headline is about: most short skills, then worst net gap. */
  focusMonth: MonthTotal | null;
  /** The month with the worst net gap, which is not always the focus month. */
  worstMonth: MonthTotal | null;

  /** Nobody is on the roster for this quarter. The gap is not computable. */
  unstaffed: boolean;
  /** No skill asks for anything in this quarter. */
  noDemand: boolean;

  headline: string;
  lede: string;
  bandClaim: string;
  bandNote: string;

  /** Shared y-domain for every row's sparkline, so the nine rows compare. */
  sparkTop: number;
  sparkBottom: number;

  rosterCount: number;
  projectCount: number;
}

const avg = (total: number, n: number): number => (n > 0 ? total / n : 0);
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A percentage, as a whole number, for prose. */
const pct = (ratio: number): number => Math.round(ratio * 100);

export interface CockpitModelInput {
  quarterKey: string;
  months: MonthKey[];
  skills: SkillProfile[];
  gapCells: GapCell[];
  rosterCount: number;
  projectCount: number;
}

/**
 * Everything the view renders, from the one roll-up the KPI figures also read.
 *
 * ROWS COME BACK SORTED WORST FIRST, and that is a redundant channel rather
 * than a preference. DESIGN.md's "colour is never the only channel" table gives
 * "below threshold" two carriers: the ramp step and RANK ORDER. Skill order is
 * the Data & Settings display order, which carries no information about this
 * quarter at all, so sorting by it spent the channel on nothing.
 */
export function buildCockpitModel(input: CockpitModelInput): CockpitModel {
  const { quarterKey, months, skills, gapCells, rosterCount, projectCount } = input;
  const monthCount = months.length;

  const byKey = new Map<string, GapCell>();
  for (const cell of gapCells) byKey.set(`${cell.skillProfileId}|${cell.monthKey}`, cell);

  const rows: HeatRow[] = skills.map((skill) => {
    let supplyTotal = 0;
    let demandTotal = 0;
    const monthCells: HeatMonth[] = months.map((monthKey) => {
      const cell = byKey.get(`${skill.id}|${monthKey}`);
      const supply = cell?.supplyFTE ?? 0;
      const demand = cell?.demandFTE ?? 0;
      const gap = cell?.gap ?? 0;
      supplyTotal += supply;
      demandTotal += demand;
      return { monthKey, label: monthLabel(monthKey), supply, demand, gap, band: gapBand(gap) };
    });
    const need = avg(demandTotal, monthCount);
    const have = avg(supplyTotal, monthCount);
    const qGap = have - need;
    let worst: HeatMonth | null = null;
    for (const m of monthCells) if (!worst || m.gap < worst.gap) worst = m;
    return {
      skillId: skill.id,
      skillName: skill.name,
      need,
      have,
      cover: need > 0 ? have / need : null,
      months: monthCells,
      qGap,
      qBand: gapBand(qGap),
      worst,
    };
  });

  // Worst quarter gap first; a tie falls back to the display order, which is
  // the order `skills` already arrived in, so `sort` being stable is enough.
  const sorted = [...rows].sort((a, b) => a.qGap - b.qGap);

  const totals: MonthTotal[] = months.map((monthKey) => {
    let supply = 0;
    let demand = 0;
    let shortSkills = 0;
    for (const row of rows) {
      const cell = row.months.find((m) => m.monthKey === monthKey);
      if (!cell) continue;
      supply += cell.supply;
      demand += cell.demand;
      if (cell.gap < -TOLERANCE) shortSkills += 1;
    }
    return {
      monthKey,
      label: monthLabel(monthKey),
      supply,
      demand,
      gap: supply - demand,
      cover: demand > 0 ? supply / demand : null,
      shortSkills,
    };
  });

  const avgSupply = avg(
    totals.reduce((s, t) => s + t.supply, 0),
    monthCount,
  );
  const avgDemand = avg(
    totals.reduce((s, t) => s + t.demand, 0),
    monthCount,
  );
  const netGap = avgSupply - avgDemand;

  let shortCells = 0;
  let slackCells = 0;
  let shortSkillCount = 0;
  // A ROLE SHORT IN TWO CONSECUTIVE MONTHS IS ONE SHORTAGE SEEN TWICE, which
  // is the difference between five hires and two and is the only thing on this
  // screen that turns a count of cells into a count of decisions.
  let repeatSkillCount = 0;
  for (const row of rows) {
    let rowIsShort = false;
    let repeats = false;
    for (let i = 0; i < row.months.length; i++) {
      const m = row.months[i];
      if (m.band < 0) {
        shortCells += 1;
        rowIsShort = true;
        if (i > 0 && row.months[i - 1].band < 0) repeats = true;
      } else if (m.band > 0) slackCells += 1;
    }
    if (rowIsShort) shortSkillCount += 1;
    if (repeats) repeatSkillCount += 1;
  }

  // The five worst single-month cells, worst first. `repeat` is what turns a
  // list of five cells into "two hires": the same skill short in two
  // consecutive months is one shortage, seen twice.
  const monthIndex = new Map(months.map((m, i) => [m, i]));
  const flat = rows.flatMap((row) =>
    row.months.filter((m) => m.gap < -TOLERANCE).map((m) => ({ row, m })),
  );
  flat.sort((a, b) => a.m.gap - b.m.gap);
  const worstCellGap = flat.length > 0 ? Math.abs(flat[0].m.gap) : 0;
  const ranking: RankedCell[] = flat.slice(0, 5).map(({ row, m }) => {
    const i = monthIndex.get(m.monthKey) ?? 0;
    const previous = i > 0 ? row.months[i - 1] : null;
    return {
      skillId: row.skillId,
      skillName: row.skillName,
      monthKey: m.monthKey,
      label: m.label,
      gap: m.gap,
      supply: m.supply,
      demand: m.demand,
      share: worstCellGap > 0 ? Math.abs(m.gap) / worstCellGap : 0,
      repeat: previous != null && previous.gap < -TOLERANCE,
    };
  });

  let worstMonth: MonthTotal | null = null;
  for (const t of totals) if (!worstMonth || t.gap < worstMonth.gap) worstMonth = t;

  // The focus month: most short SKILLS, then worst net gap. Count first,
  // because "September is short three skills" is a claim about how many
  // decisions the month contains, and one −5 cell is one decision.
  let focusMonth: MonthTotal | null = null;
  for (const t of totals) {
    if (t.shortSkills === 0) continue;
    if (
      !focusMonth ||
      t.shortSkills > focusMonth.shortSkills ||
      (t.shortSkills === focusMonth.shortSkills && t.gap < focusMonth.gap)
    ) {
      focusMonth = t;
    }
  }

  const unstaffed = rosterCount === 0;
  const noDemand = avgDemand <= 0;
  const coverage = avgDemand > 0 ? avgSupply / avgDemand : null;

  const first = totals[0];
  const last = totals[totals.length - 1];
  const demandTrend =
    first && last && first.demand > 0 ? (last.demand - first.demand) / first.demand : 0;
  const supplyTrend =
    first && last && first.supply > 0 ? (last.supply - first.supply) / first.supply : 0;

  const sparkTop = Math.max(TOLERANCE, ...rows.flatMap((r) => r.months.map((m) => m.gap)), 0);
  const sparkBottom = Math.min(-TOLERANCE, ...rows.flatMap((r) => r.months.map((m) => m.gap)), 0);

  return {
    quarterKey,
    months,
    skillCount: skills.length,
    cellCount: skills.length * monthCount,
    avgSupply,
    avgDemand,
    netGap,
    coverage,
    shortCells,
    slackCells,
    outsideBand: shortCells + slackCells,
    shortSkillCount,
    repeatSkillCount,
    rows: sorted,
    totals,
    ranking,
    focusMonth,
    worstMonth,
    unstaffed,
    noDemand,
    headline: headlineFor({ quarterKey, unstaffed, noDemand, focusMonth, slackCells }),
    lede: ledeFor({
      quarterKey,
      unstaffed,
      noDemand,
      coverage,
      focusMonth,
      shortCells,
      shortSkillCount,
      repeatSkillCount,
      skillCount: skills.length,
    }),
    bandClaim: bandClaimFor({ demandTrend, supplyTrend, unstaffed, noDemand }),
    bandNote: bandNoteFor({ totals, avgDemand, avgSupply, unstaffed, noDemand, projectCount }),
    sparkTop,
    sparkBottom,
    rosterCount,
    projectCount,
  };
}

// ---------------------------------------------------------------------------
// The sentences
// ---------------------------------------------------------------------------
//
// EVERY BRANCH IS A CLAIM, INCLUDING THE CLEAN ONE. The temptation on a quarter
// with nothing wrong is to fall back to a label — "Q3.26 Cockpit" — and that is
// the failure DESIGN.md's copy rule names: a headline that describes the slide
// instead of asserting something. "Q4.26 is covered in every skill and every
// month" is a claim, it is checkable, and it is the most useful thing the
// screen can say when it is true.

function headlineFor(args: {
  quarterKey: string;
  unstaffed: boolean;
  noDemand: boolean;
  focusMonth: MonthTotal | null;
  slackCells: number;
}): string {
  const { quarterKey, unstaffed, noDemand, focusMonth, slackCells } = args;
  // THREE EMPTY CASES AND NOT TWO, found by picking Q4.26 in the committed
  // seed. "Nobody is staffed in Q4.26" is true there and is the WRONG thing to
  // say, because nothing is planned for it either — the sentence sends the
  // reader to the roster to fix a quarter that has nothing to staff against.
  // A headline that is true and misdirecting is the failure a generated
  // headline is most likely to produce, and it only shows up by switching to
  // the quarter and reading it.
  if (unstaffed && noDemand) return `${quarterKey} has no roster and no demand yet.`;
  if (unstaffed) return `Nobody is staffed in ${quarterKey}.`;
  if (noDemand) return `Nothing is planned for ${quarterKey} yet.`;
  if (focusMonth) {
    const n = focusMonth.shortSkills;
    return `${monthName(focusMonth.monthKey)} is short ${countWord(n)} ${plural(n, 'skill')}.`;
  }
  if (slackCells > 0) {
    return `${quarterKey} is covered, with room in ${countWord(slackCells)} ${plural(slackCells, 'cell')}.`;
  }
  return `${quarterKey} is covered in every skill and every month.`;
}

function ledeFor(args: {
  quarterKey: string;
  unstaffed: boolean;
  noDemand: boolean;
  coverage: number | null;
  focusMonth: MonthTotal | null;
  shortCells: number;
  /** Distinct skills with at least one cell below the band. */
  shortSkillCount: number;
  repeatSkillCount: number;
  skillCount: number;
}): string {
  const { quarterKey, unstaffed, noDemand, coverage, focusMonth, shortCells } = args;

  if (unstaffed && noDemand) {
    return `Nothing has been planned for it and nobody has been put on it. There is no gap to state until one of the two exists.`;
  }
  if (unstaffed) {
    return `The demand is entered and the supply is not, so every skill would read as a full shortfall. The gap is not a number until somebody is on the roster.`;
  }
  if (noDemand) {
    return `No project asks for anything in ${quarterKey}, so there is nothing to staff against yet. The roster is here; the demand is not.`;
  }

  const covered = coverage == null ? null : pct(coverage);
  const head =
    covered == null
      ? `There is no demand to cover this quarter.`
      : `Staffed supply covers ${covered}% of what the portfolio demands`;

  if (!focusMonth) {
    return `${head}, and no skill in any month falls outside the ±${TOLERANCE} FTE tolerance. Nothing here needs a decision.`;
  }

  // NOT "and the miss is not spread evenly", which is what this said and which
  // is an assertion nothing checked — on a quarter where every skill is short
  // by a similar amount it would have been false, printed in 44px. The count
  // of skills carrying the shortfall is the same point and is a reading.
  const shortSkills = args.shortSkillCount;
  const spread =
    shortSkills > 0 && shortSkills < args.skillCount
      ? `, and ${countWord(shortSkills)} of ${countWord(args.skillCount)} ${plural(args.skillCount, 'skill')} ${plural(shortSkills, 'carries', 'carry')} all of it`
      : '';

  // THE REPEAT CLAUSE COUNTS THE WHOLE QUARTER AND NOT THE FOCUS MONTH, which
  // is a correction and not a refinement. It used to count repeats INTO the
  // focus month — so when the focus month was the quarter's FIRST month there
  // was nothing in scope to repeat from, the count came out zero, and the lede
  // printed "none of them repeats month to month" in 16px directly above a
  // rail saying "two roles carry four of the five worst cells". Both sentences
  // were generated from the same data and they contradicted each other.
  const repeats = args.repeatSkillCount;
  const tail =
    repeats > 0
      ? `, and ${countWord(repeats)} ${plural(repeats, 'role')} ${plural(repeats, 'is', 'are')} ` +
        `short in consecutive months — one hire each, not ${countWord(repeats * 2)} gaps`
      : `, and no role is short twice in a row, so each one is its own decision`;

  return (
    `${head}${spread}. ${countWord(shortCells).replace(/^\w/, (c) => c.toUpperCase())} ` +
    `${plural(shortCells, 'cell')} ${shortCells === 1 ? 'breaks' : 'break'} ` +
    `the ±${TOLERANCE} FTE tolerance${tail}.`
  );
}

function bandClaimFor(args: {
  demandTrend: number;
  supplyTrend: number;
  unstaffed: boolean;
  noDemand: boolean;
}): string {
  const { demandTrend, supplyTrend, unstaffed, noDemand } = args;
  if (unstaffed && noDemand) return 'This quarter is still a blank page.';
  if (unstaffed) return 'The demand is real. The roster is empty.';
  if (noDemand) return 'The roster is staffed and nothing is asking for it.';

  const d = pct(Math.abs(demandTrend));
  const s = pct(Math.abs(supplyTrend));
  const rosterMoves = s >= 2;

  if (d < 5) {
    // NOT "Demand holds flat. The roster does not." — which is what this said
    // until it rendered beside the other branch's "The roster does not MOVE"
    // and the two read as opposites of each other. A claim that needs the
    // sibling branch to disambiguate it is not a claim.
    return rosterMoves
      ? `Demand holds flat across the quarter. The roster ${supplyTrend > 0 ? 'grows' : 'shrinks'} ${s}%.`
      : `Demand holds flat across the quarter, and so does the roster.`;
  }
  const direction = demandTrend > 0 ? 'climbs' : 'eases';
  if (!rosterMoves) {
    return `Demand ${direction} ${d}% across the quarter. The roster does not move.`;
  }
  const rosterDirection = supplyTrend > 0 ? 'grows' : 'shrinks';
  return `Demand ${direction} ${d}% across the quarter. The roster ${rosterDirection} ${s}%.`;
}

function bandNoteFor(args: {
  totals: MonthTotal[];
  avgDemand: number;
  avgSupply: number;
  unstaffed: boolean;
  noDemand: boolean;
  projectCount: number;
}): string {
  const { totals, unstaffed, noDemand, projectCount } = args;
  const first = totals[0];
  const last = totals[totals.length - 1];
  const projects = `${countWord(projectCount)} ${plural(projectCount, 'project')}`;

  // `projectCount` OF ZERO MUST NOT REACH THE SENTENCE. `countWord(0)` is the
  // word "no", so the generic clause rendered "Demand is what no projects ask
  // for" on an empty quarter — grammatical, and the opposite of what the
  // sentence was built to say.
  if (projectCount === 0) {
    return `Supply is what the people on this quarter's roster can actually staff; demand is what the projects ask for. Neither has been entered here yet, so every figure below is a zero rather than a measurement.`;
  }
  if (unstaffed) {
    return `Demand is what ${projects} ask for. Supply is what the people on the quarter's roster can staff, and there are none — so the column below is empty rather than zero.`;
  }
  if (noDemand || !first || !last) {
    return `Supply is what the people on this quarter's roster can actually staff. Demand is what the projects ask for. Neither is a forecast.`;
  }
  // NO TRAILING "and nothing in between changes that", which is what the
  // mockup's copy ends on and what this said until it rendered against the
  // seed: July 15.65, August 14.65, September 15.65 — the middle month DOES
  // change it, by a whole FTE. A borrowed cadence that asserts something the
  // figures beside it contradict is the exact failure a generated sentence is
  // supposed to prevent. The middle month is named instead, when it is not on
  // the line between the two ends.
  const middle = totals.length === 3 ? totals[1] : null;
  const onTheLine =
    middle == null || Math.abs(middle.demand - (first.demand + last.demand) / 2) <= 0.25;
  const arc = onTheLine ? '' : ` ${middle.label} is the exception at ${round2(middle.demand)}.`;

  return (
    `Supply is what the people on this quarter's roster can actually staff. Demand is what ` +
    `${projects} ask for. ${first.label} wants ${round2(first.demand)} FTE against ` +
    `${round2(first.supply)} staffed; by ${last.label} it wants ${round2(last.demand)} against ` +
    `${round2(last.supply)}.${arc}`
  );
}

// ---------------------------------------------------------------------------
// Project count
// ---------------------------------------------------------------------------

/**
 * Projects with a priced estimate cell inside `months`, on the same exclusion
 * rule `demandBySkillMonth` uses — a descoped or archived project is not a
 * staffing need, so it must not be counted in the sentence that explains the
 * demand figure either. The two disagreeing is how a lede becomes a lie.
 */
export function projectsWithDemand(
  projects: ReadonlyArray<Project>,
  estimateRows: ReadonlyArray<EstimateRow>,
  estimates: ReadonlyArray<Estimate>,
  months: ReadonlyArray<MonthKey>,
): number {
  const monthSet = new Set(months);
  const live = new Map(
    projects.filter((p) => !p.descoped && !p.archived).map((p) => [p.id, true] as const),
  );
  const rowProject = new Map(estimateRows.map((r) => [r.id, r.projectId]));
  const seen = new Set<string>();
  for (const estimate of estimates) {
    if (estimate.fte <= 0) continue;
    if (!monthSet.has(estimate.monthKey)) continue;
    const projectId = rowProject.get(estimate.rowId);
    if (!projectId || !live.has(projectId)) continue;
    seen.add(projectId);
  }
  return seen.size;
}
