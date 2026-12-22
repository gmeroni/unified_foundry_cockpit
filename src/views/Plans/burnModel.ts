// The Burn view's pure derivations: the head claim, the ledger's sections, the
// stat strip's figures, the stories behind a row and the chart's geometry. Not
// in the .tsx files because react-refresh wants component files to export
// components only, and because every figure here is something a test should be
// able to pin.
//
// NOTHING IS RECOMPUTED THAT THE ENGINE ALREADY OWNS. Burned, backlog, rate and
// actual come from `row.totals` (src/engine/burn.ts). Every MD figure in the
// model is already man-days (plansModel.ts applies the SP factor once) and the
// story points sit beside them in `row.sp`.
//
// NO FORECAST. The engine still computes one (a future planner will read it);
// this view does not show it. "Over quote" -- the DevOps backlog is bigger than
// the quote -- is the one risk the burn view claims, because it needs no
// schedule.
//
// THE STORIES LIST IS THE CHECK ON THE NUMBERS. `storyRows` returns the stories
// behind one row with REMOVED ones left out, exactly as the engine leaves them
// out of the backlog, and `storyTotals` sums the SIZED ones, so the footer equals
// the row's backlog in SP and in MD. A story with no Effort is listed and counted
// in the header but is in neither sum.
//
// BURN PER ESTIMATE. `estimateLines` words the engine's fill-first split
// (`row.estimates`, src/engine/burn.ts `burnByEstimate`) as the sub-rows of
// the ledger's "Estimates (n)" disclosure: period (months and quarters), size
// in MD or "no Estimate" / "descoped", MD used of it, remaining or "over by X",
// and the engine's status. "Remaining" is quote minus burn, not the row's
// Headroom (quote minus backlog): the words differ on purpose. It computes no
// figure of its own. `hasEstimates` says which rows get the disclosure: two or
// more quotations and an extract (one quotation would only repeat the row).
//
// THE CONVERSION NOTE is built here with createElement because the head's `note`
// is a ReactNode and the link to the setting belongs next to the sentence.

import { createElement, Fragment } from 'react';
import Link from 'next/link';
import type { BurnRate, EstimateStatus, IsoDate, MatchRule } from '@/domain/plan';
import { storyProgress } from '@/engine/burn';
import { quarterKeyOf } from '@/engine/time';
import { formatDate, formatMD } from '@/lib/format';
import { monthsSpan } from './mappingModel';
import type { PlanGroupRow, PlansModel, StoryLine } from './plansModel';
import type { ViewHead } from './plansView';

// ---------------------------------------------------------------------------
// Dates (UTC day numbers, as the engine does: never local time)
// ---------------------------------------------------------------------------

const DAY = 86_400_000;

export function dayNum(iso: IsoDate): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
}

const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Where the page's conversion factor is set: Delivery Monitor's settings page. */
export const CONVERSION_HREF = '/plans/settings#devops-conversion';

/** A figure to one decimal, no trailing .0 and no unit: the rounding formatMD uses. */
export function formatNum(n: number): string {
  return String(Number(n.toFixed(1)));
}

/** Story points: "115.5 SP". */
export function formatSP(n: number): string {
  return `${formatNum(n)} SP`;
}

/** The factor as a person writes it: 1.5, 0.75, never 1.50. */
const factorText = (n: number): string => String(Number(n.toFixed(2)));

// ---------------------------------------------------------------------------
// Head
// ---------------------------------------------------------------------------

/** Quoted rows with something to read: the same set the portfolio counts. */
export function readRows(model: PlansModel): PlanGroupRow[] {
  return model.groups.filter((r) => r.quoted && !r.quiet);
}

/** "DevOps effort is story points, counted at 1 SP = 1.5 MD. change" */
export function conversionNote(mdPerSp: number) {
  return createElement(
    Fragment,
    null,
    `DevOps effort is story points, counted at 1 SP = ${factorText(mdPerSp)} MD. `,
    createElement(Link, { href: CONVERSION_HREF }, 'change'),
  );
}

export function burnHead(model: PlansModel): ViewHead {
  if (model.devopsImport === null) {
    return {
      title: 'The burn needs a DevOps extract',
      note: 'Quotations give the budget. A DevOps extract gives the effort, and fills in burned and remaining for every project.',
    };
  }
  const rows = readRows(model);
  if (rows.length === 0) {
    return {
      title: 'No project has work to read yet',
      note: 'Tag DevOps stories with a project name, or map a tag to one, and the project appears here.',
    };
  }
  const over = rows.filter((r) => r.overQuote).length;
  const n = rows.length;
  const title =
    over === 0
      ? 'Every project fits its quote'
      : over === 1
        ? `1 of ${n} projects is over its quote`
        : `${over} of ${n} projects are over their quotes`;

  return {
    title,
    note: createElement(
      Fragment,
      null,
      `Burned man-days against the backlog DevOps has sized, as of ${formatDate(model.asOf)}. Select a project to chart it. `,
      conversionNote(model.mdPerSp),
    ),
  };
}

// ---------------------------------------------------------------------------
// Ledger sections
// ---------------------------------------------------------------------------

export interface LedgerSections {
  /** Quoted rows to show, in the model's order (smallest headroom first). */
  rows: PlanGroupRow[];
  /** Quoted rows with no DevOps work (and no plan), folded into one line. */
  quiet: PlanGroupRow[];
  /** Plans nobody linked: schedule only. Always empty with planning off. */
  notLinked: PlanGroupRow[];
}

/**
 * Quiet rows fold only when there IS a DevOps extract to be quiet against.
 * Without one every quotation is trivially "no DevOps work", and folding them
 * would hide the quotes the page promises to keep listing.
 */
export function ledgerSections(model: PlansModel): LedgerSections {
  const folds = model.devopsImport !== null;
  const rows: PlanGroupRow[] = [];
  const quiet: PlanGroupRow[] = [];
  const notLinked: PlanGroupRow[] = [];
  for (const r of model.groups) {
    if (!r.quoted) {
      if (model.planning) notLinked.push(r);
    } else if (r.quiet && folds) quiet.push(r);
    else rows.push(r);
  }
  return { rows, quiet, notLinked };
}

/** "4 quotations with no DevOps work: A, B, C, D". */
export function quietLine(quiet: PlanGroupRow[]): { count: number; names: string } {
  const count = quiet.reduce((n, r) => n + r.projects.length, 0);
  return { count, names: quiet.map((r) => r.label).join(', ') };
}

// ---------------------------------------------------------------------------
// Row figures
// ---------------------------------------------------------------------------

/** "25 of 88". */
export function coverageLabel(stories: number, sized: number): string {
  return `${sized} of ${stories}`;
}

/**
 * Under half the stories carry an Effort: the backlog and so the headroom are a
 * floor, not a figure to defend. The ledger says so in words beside it.
 */
export function isProvisional(stories: number, sized: number): boolean {
  return stories > 0 && sized / stories < 0.5;
}

export interface DoneTotal {
  done: number;
  total: number;
  pct: number;
}

/** A plan's leaf tasks, done of total. `pct` is whole-number, 0 for no leaves. Planning only. */
export function leafProgress(plan: PlanGroupRow['plans'][number]): DoneTotal {
  const leaves = plan.tasks.filter((t) => t.leaf);
  const done = leaves.filter((t) => t.status === 'done').length;
  return {
    done,
    total: leaves.length,
    pct: leaves.length === 0 ? 0 : Math.round((done / leaves.length) * 100),
  };
}

/** The latest end among a plan's leaves, or null. Planning only. */
export function planEndOf(plan: PlanGroupRow['plans'][number]): IsoDate | null {
  let end: IsoDate | null = null;
  for (const t of plan.tasks)
    if (t.leaf && t.end !== null && (end === null || t.end > end)) end = t.end;
  return end;
}

/**
 * The footer's "All projects". Backlog, burned, stories, sized and the over-quote
 * count are the portfolio's own; the quote and in-flight totals are summed over
 * the same set of rows (quoted, not quiet) because the portfolio does not carry
 * them. Headroom sums the rows' own headroom, so a row with no Estimate (no
 * quote, null headroom) does not count its backlog against nothing.
 */
export function portfolioFigures(model: PlansModel) {
  const rows = readRows(model);
  const p = model.portfolio;
  const quotedMD = r4(rows.reduce((s, r) => s + (r.totals.quotedMD ?? 0), 0));
  return {
    groups: p.groups,
    overQuote: p.overQuote,
    stories: p.stories,
    sized: p.sized,
    quotedMD,
    backlogMD: p.backlogMD,
    burnedMD: p.burnedMD,
    inFlightMD: r4(rows.reduce((s, r) => s + r.totals.effort.inFlightMD, 0)),
    headroomMD: r4(rows.reduce((s, r) => s + (r.totals.headroomMD ?? 0), 0)),
  };
}

/** Whether a row's effort columns have anything to say: an extract, and a sized story. */
export function hasEffort(model: PlansModel, row: PlanGroupRow): boolean {
  return model.devopsImport !== null && row.totals.effort.sized > 0;
}

// ---------------------------------------------------------------------------
// Burn per estimate (the ledger's "Estimates (n)" disclosure)
// ---------------------------------------------------------------------------

export type { EstimateStatus };

/** One quotation of a row, as its sub-row reads. */
export interface EstimateLine {
  projectId: string;
  /** "Oct–Dec 2026 · Q4.26", "Nov 2026–Feb 2027 · Q4.26–Q1.27", "no months". */
  period: string;
  /** The Quoted cell: its size in MD, "no Estimate" or "descoped". */
  size: string;
  /** "used 60 of 100 MD · 60%"; "takes no burn" when it takes none. */
  used: string;
  /** "40 MD remaining" or "over by 50 MD"; null when it takes no burn. */
  left: string | null;
  status: EstimateStatus;
}

export interface EstimateLines {
  lines: EstimateLine[];
  /** The row's whole Burned when no quotation can take it; else 0 (no line). */
  unallocatedMD: number;
}

/** Whether a row gets the disclosure: an extract, and two or more quotations. */
export function hasEstimates(model: PlansModel, row: PlanGroupRow): boolean {
  return model.devopsImport !== null && row.projects.length >= 2;
}

/** The months and quarters a period covers: "Jan–Jun 2027 · Q1.27–Q2.27". */
export function periodText(months: readonly string[]): string {
  const span = monthsSpan(months);
  const quarters = [
    ...new Set(
      months
        .filter((m) => /^\d{4}-\d{2}$/.test(m))
        .sort()
        .map(quarterKeyOf),
    ),
  ];
  if (quarters.length === 0) return span;
  const q = quarters.length === 1 ? quarters[0] : `${quarters[0]}–${quarters[quarters.length - 1]}`;
  return `${span} · ${q}`;
}

/** The row's estimates as display lines, in the engine's estimate date order. */
export function estimateLines(row: PlanGroupRow): EstimateLines {
  const { estimates, unallocatedMD } = row.estimates;
  const lines = estimates.map((e): EstimateLine => {
    const quoted = e.quotedMD;
    const base = { projectId: e.projectId, period: periodText(e.months), status: e.status };
    if (quoted === null || e.remainingMD === null) {
      return {
        ...base,
        size: e.descoped ? 'descoped' : 'no Estimate',
        used: 'takes no burn',
        left: null,
      };
    }
    const pct = e.pct === null ? '' : ` · ${Math.round(e.pct)}%`;
    return {
      ...base,
      size: formatMD(quoted),
      used: `used ${formatNum(e.usedMD)} of ${formatMD(quoted)}${pct}`,
      left: e.overMD > 0 ? `over by ${formatMD(e.overMD)}` : `${formatMD(e.remainingMD)} remaining`,
    };
  });
  return { lines, unallocatedMD };
}

// ---------------------------------------------------------------------------
// The stories behind a row
// ---------------------------------------------------------------------------

/** The match rule in the words a reader would use. */
export function matchedByText(rule: MatchRule, via: string | null): string {
  switch (rule) {
    case 'own-tag':
      return 'name tag';
    case 'prefix':
      return via ? `prefix: ${via}` : 'prefix';
    case 'mapped':
      return via ? `your rule: ${via}` : 'your rule';
    case 'inherited':
      return via ? `parent ${via}` : 'parent';
    case 'own-tags-parent':
      return 'set by parent among several tags';
    default:
      return rule;
  }
}

/** The row's stories, the ones the backlog counts: removed stories are not. */
export function storyRows(row: PlanGroupRow): StoryLine[] {
  return row.stories.filter((s) => storyProgress(s.state) !== 'removed');
}

export interface StoryTotals {
  /** Stories listed, sized or not. */
  count: number;
  sized: number;
  /** Sum of the sized stories, in SP and in MD. */
  sp: number;
  md: number;
}

export function storyTotals(stories: StoryLine[]): StoryTotals {
  const sized = stories.filter((s) => s.sp !== null);
  return {
    count: stories.length,
    sized: sized.length,
    sp: r4(sized.reduce((t, s) => t + (s.sp ?? 0), 0)),
    md: r4(sized.reduce((t, s) => t + (s.md ?? 0), 0)),
  };
}

// ---------------------------------------------------------------------------
// The stat strip
// ---------------------------------------------------------------------------

/** The basis in words, as the strip prints it under the Burn rate figure. */
export function rateBasisText(rate: BurnRate): string {
  if (rate.basis === 'closed-dates') return `from Closed Dates, last ${rate.windowWeeks} weeks`;
  if (rate.basis === 'import-history') return 'from successive extracts';
  return 'no rate yet: needs a Closed Date column or two extracts a week apart';
}

export interface StatStrip {
  burnedMD: number;
  inFlightMD: number;
  remainingMD: number;
  backlogMD: number;
  headroomMD: number | null;
  quotedMD: number | null;
  /** The same in story points, as DevOps holds them. */
  spBurned: number;
  spRemaining: number;
  stories: number;
  sized: number;
  /** Under half the stories are sized: headroom is a floor. */
  provisional: boolean;
  /** Burn rate, MD per week; null with no rate. */
  ratePerWeek: number | null;
  basis: string;
}

export function statStrip(row: PlanGroupRow): StatStrip {
  const { totals } = row;
  const e = totals.effort;
  return {
    burnedMD: e.burnedMD,
    inFlightMD: e.inFlightMD,
    remainingMD: Math.max(0, r4(e.backlogMD - e.burnedMD)),
    backlogMD: e.backlogMD,
    headroomMD: totals.headroomMD,
    quotedMD: totals.quotedMD,
    spBurned: row.sp.burned,
    spRemaining: Math.max(0, r4(row.sp.backlog - row.sp.burned)),
    stories: e.stories,
    sized: e.sized,
    provisional: isProvisional(e.stories, e.sized),
    ratePerWeek: totals.rate.mdPerWeek,
    basis: rateBasisText(totals.rate),
  };
}

// ---------------------------------------------------------------------------
// The chart
// ---------------------------------------------------------------------------

export interface XY {
  /** Day number (UTC). */
  x: number;
  y: number;
}

export interface BurnSeries {
  /** Planned cumulative, piecewise linear. Empty with planning off (no plan, no curve). */
  planned: XY[];
  /** Actual cumulative, stepped: the path points, corners included. */
  actual: XY[];
  /** The last actual point; null with no actual. */
  actualEnd: XY | null;
  backlogMD: number;
  quotedMD: number | null;
  today: number;
  planEnd: number | null;
  /** Domain, in days and MD. */
  x0: number;
  x1: number;
  y1: number;
  /** One row per weekly point, for the text alternative. */
  table: { week: IsoDate; planned: number | null; actual: number | null }[];
  /** True when there is nothing to draw: no sized story in the group. */
  empty: boolean;
}

export function burnSeries(row: PlanGroupRow, asOf: IsoDate): BurnSeries {
  const { totals } = row;
  const today = dayNum(asOf);
  const planned: XY[] = [];
  if (totals.planned.length > 0) {
    planned.push({ x: dayNum(totals.planned[0].week), y: 0 });
    for (const p of totals.planned) planned.push({ x: dayNum(p.week) + 7, y: p.cumulative });
  }

  const actual: XY[] = [];
  let actualEnd: XY | null = null;
  if (totals.actual.length > 0) {
    let prev = 0;
    actual.push({ x: dayNum(totals.actual[0].week), y: 0 });
    for (const p of totals.actual) {
      const x = Math.min(dayNum(p.week) + 7, Math.max(today, dayNum(p.week)));
      actual.push({ x, y: prev }, { x, y: p.cumulative });
      prev = p.cumulative;
    }
    // The line runs flat to today: nothing closing since the last week is a fact
    // the chart should show.
    if (actual[actual.length - 1].x < today) actual.push({ x: today, y: prev });
    actualEnd = actual[actual.length - 1];
  }

  const backlogMD = totals.effort.backlogMD;
  const quotedMD = totals.quotedMD;
  const { planEnd } = totals.forecast;

  // No sized story is nothing to burn against: without one the chart would be
  // two rules at zero, not a burn to draw.
  const empty = totals.effort.sized === 0;

  const xs = [
    today,
    ...planned.map((p) => p.x),
    ...actual.map((p) => p.x),
    ...(planEnd !== null ? [dayNum(planEnd)] : []),
  ];
  const ys = [backlogMD, quotedMD ?? 0, ...planned.map((p) => p.y), ...actual.map((p) => p.y)];
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);

  const weeks = new Map<IsoDate, { planned: number | null; actual: number | null }>();
  for (const p of totals.planned) weeks.set(p.week, { planned: p.cumulative, actual: null });
  for (const p of totals.actual) {
    const cur = weeks.get(p.week);
    if (cur) cur.actual = p.cumulative;
    else weeks.set(p.week, { planned: null, actual: p.cumulative });
  }
  const table = [...weeks.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, v]) => ({ week, ...v }));

  return {
    planned,
    actual,
    actualEnd,
    backlogMD,
    quotedMD,
    today,
    planEnd: planEnd === null ? null : dayNum(planEnd),
    x0,
    x1: x1 === x0 ? x0 + 7 : x1,
    y1: Math.max(...ys, 1),
    table,
    empty,
  };
}

/** The chart's text alternative: what a sighted reader takes from it, in a sentence. */
export function chartSummary(row: PlanGroupRow, asOf: IsoDate): string {
  const { totals } = row;
  const e = totals.effort;
  const bits = [`Burn-up for ${row.label}, as of ${formatDate(asOf)}.`];
  bits.push(`Burned ${formatMD(e.burnedMD)} of a ${formatMD(e.backlogMD)} DevOps backlog.`);
  if (totals.quotedMD !== null) bits.push(`Quoted ${formatMD(totals.quotedMD)}.`);
  if (row.overQuote) bits.push('The backlog is over the quote.');
  const { planEnd } = totals.forecast;
  if (planEnd !== null) bits.push(`Plan ends ${formatDate(planEnd)}.`);
  return bits.join(' ');
}

/** Round ticks: about `count` of them, steps of 1, 2 or 5 times a power of ten. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  const out: number[] = [];
  for (let v = 0; v <= max + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface MonthTick {
  x: number;
  label: string;
}

/** First-of-month ticks inside [x0, x1], thinned so labels never touch. */
export function monthTicks(x0: number, x1: number): MonthTick[] {
  const start = new Date(x0 * DAY);
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  const all: { x: number; m: number; y: number }[] = [];
  for (;;) {
    const x = Date.UTC(y, m, 1) / DAY;
    if (x > x1) break;
    if (x >= x0) all.push({ x, m, y });
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  const stride = all.length <= 9 ? 1 : all.length <= 18 ? 2 : 3;
  return all
    .filter((_, i) => i % stride === 0)
    .map((t, i) => ({
      x: t.x,
      label: i === 0 || t.m === 0 ? `${MONTHS[t.m]} ${String(t.y).slice(2)}` : MONTHS[t.m],
    }));
}
