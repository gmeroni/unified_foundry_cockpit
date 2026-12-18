// The Burn view's pure derivations: the head claim, the ledger's sections, the
// stat strip's figures and the chart's geometry. Not in the .tsx files because
// react-refresh wants component files to export components only, and because
// every figure here is something a test should be able to pin.
//
// NOTHING IS RECOMPUTED THAT THE ENGINE ALREADY OWNS. Burned, backlog, rate,
// forecast, planned and actual all come from `row.totals` (src/engine/burn.ts).
// This file adds only the readings the engine does not give: how far behind the
// plan's curve a group is today, what pace its plan needs, and how a slip is
// worded.
//
// CHOICES THE SPEC LEAVES OPEN, made here:
//
//   * BEHIND PLAN TODAY = planned cumulative at asOf - BURNED MD. Burned is the
//     effort of DONE stories, not the last point of `totals.actual`: with no
//     Closed Date column `actual` is empty although stories are done, and
//     reading it as 0 would call a group that has delivered half its backlog
//     "behind by half". Planned weeks are Monday buckets holding the whole
//     week's share, so the value at asOf is interpolated across the week by
//     calendar days (inclusive), as the curve itself spreads them. Positive =
//     behind, negative = ahead. Null when the group has no plan curve.
//   * PLAN NEEDS = remaining / WEEKS LEFT, weeks counted as whole weeks rounded
//     UP (a plan ending in 3 days has one week left, not zero: dividing by 0
//     would be a lie and rounding down to 0 weeks is the same one). Remaining 0
//     needs 0. A plan end already past is `past`: there is no pace that gets
//     there, and a number would pretend there is.
//   * A SLIP is whole weeks (the engine rounds); 0 reads "on plan".

import type { BurnRate, GroupTotals, IsoDate } from '@/domain/plan';
import { formatDate, formatMD } from '@/lib/format';
import type { PlanGroupRow, PlansModel } from './plansModel';
import type { ViewHead } from './plansView';

// ---------------------------------------------------------------------------
// Dates (UTC day numbers, as the engine does: never local time)
// ---------------------------------------------------------------------------

const DAY = 86_400_000;

export function dayNum(iso: IsoDate): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
}

export function isoOf(day: number): IsoDate {
  return new Date(day * DAY).toISOString().slice(0, 10);
}

const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;

// ---------------------------------------------------------------------------
// Head
// ---------------------------------------------------------------------------

/** Quoted groups with something to read: the same set the portfolio counts. */
export function readRows(model: PlansModel): PlanGroupRow[] {
  return model.groups.filter((r) => r.quoted && !r.quiet);
}

export function burnHead(model: PlansModel): ViewHead {
  if (model.devopsImport === null) {
    return {
      title: 'The burn needs a DevOps extract',
      note: 'Plans give the dates and quotations give the budget. A DevOps extract gives the effort, and fills in burned, remaining and forecast for every group.',
    };
  }
  const rows = readRows(model);
  if (rows.length === 0) {
    return {
      title: 'No delivery group has work to read yet',
      note: 'Link a quotation to a plan, or tag DevOps stories with a project name, and the group appears here.',
    };
  }
  const behind = rows.filter((r) => (r.totals.forecast.slipWeeks ?? 0) > 0).length;
  const over = rows.filter((r) => (r.totals.headroomMD ?? 0) < 0).length;
  const unknown = rows.filter((r) => r.totals.forecast.slipWeeks === null).length;
  const n = rows.length;

  let title: string;
  if (behind > 0) {
    title =
      behind === 1
        ? `1 of ${n} groups is behind the pace its plan needs`
        : `${behind} of ${n} groups are behind the pace their plans need`;
  } else if (unknown === n) {
    title = 'No group has a forecast yet';
  } else if (unknown > 0) {
    title = 'No group with a forecast is behind its plan';
  } else if (over > 0) {
    title = `Every group is on its plan's pace, but ${over === 1 ? '1 carries' : `${over} carry`} more backlog than quote`;
  } else {
    title = "Every group is on its plan's pace";
  }

  const bits = [
    `Burned man-days against the backlog DevOps has sized, as of ${formatDate(model.asOf)}.`,
  ];
  if (unknown > 0 && unknown < n) {
    bits.push(`${unknown} ${unknown === 1 ? 'group has' : 'groups have'} no forecast.`);
  }
  bits.push('Select a group to chart it.');
  return { title, note: bits.join(' ') };
}

// ---------------------------------------------------------------------------
// Ledger sections
// ---------------------------------------------------------------------------

export interface LedgerSections {
  /** Quoted groups to show as rows, in the model's order (worst first). */
  rows: PlanGroupRow[];
  /** Quoted groups with no plan and no DevOps work, folded into one line. */
  quiet: PlanGroupRow[];
  /** Plans nobody linked: schedule only. */
  notLinked: PlanGroupRow[];
}

/**
 * Quiet groups fold only when there IS a DevOps extract to be quiet against.
 * Without one every unlinked quotation is trivially "no DevOps work", and
 * folding them would hide the quotes the page promises to keep listing.
 */
export function ledgerSections(model: PlansModel): LedgerSections {
  const folds = model.devopsImport !== null;
  const rows: PlanGroupRow[] = [];
  const quiet: PlanGroupRow[] = [];
  const notLinked: PlanGroupRow[] = [];
  for (const r of model.groups) {
    if (!r.quoted) notLinked.push(r);
    else if (r.quiet && folds) quiet.push(r);
    else rows.push(r);
  }
  return { rows, quiet, notLinked };
}

/** "4 quotations with no plan and no DevOps work: A, B, C, D". */
export function quietLine(quiet: PlanGroupRow[]): { count: number; names: string } {
  const count = quiet.reduce((n, r) => n + r.projects.length, 0);
  return { count, names: quiet.map((r) => r.label).join(', ') };
}

// ---------------------------------------------------------------------------
// Row figures
// ---------------------------------------------------------------------------

/** "+3 wk", "on plan", "2 wk early", or "—" when there is no forecast or no plan. */
export function slipLabel(slipWeeks: number | null): string {
  if (slipWeeks === null) return '—';
  if (slipWeeks === 0) return 'on plan';
  return slipWeeks > 0 ? `+${slipWeeks} wk` : `${-slipWeeks} wk early`;
}

export type SlipTone = 'late' | 'early' | 'even' | 'none';
export function slipTone(slipWeeks: number | null): SlipTone {
  if (slipWeeks === null) return 'none';
  return slipWeeks > 0 ? 'late' : slipWeeks < 0 ? 'early' : 'even';
}

/** "25 of 88 sized". */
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

export interface ForecastRead {
  text: string;
  tone: SlipTone;
  sub: string;
}

/**
 * The forecast as the ledger and the chart's summary say it, or null for "—".
 *
 * A backlog with nothing left is finished only if every story is sized. When
 * stories still carry no Effort, "remaining 0" means the sized work is done and
 * the rest is unknown: "6 wk early" there was a claim the data cannot make, on
 * the same row that is hundreds of man-days over its quote.
 */
export function forecastRead(totals: GroupTotals): ForecastRead | null {
  const { finish, slipWeeks, remainingMD } = totals.forecast;
  if (finish === null) return null;
  const unsized = totals.effort.stories - totals.effort.sized;
  if (remainingMD <= 0 && unsized > 0) {
    return { text: 'sized work done', tone: 'none', sub: `${unsized} unsized` };
  }
  // No-break spaces: the forecast cell wraps its words, never a date.
  const date = formatDate(finish).replace(/ /g, '\u00a0');
  if (slipWeeks === null) return { text: date, tone: 'none', sub: 'no plan end' };
  const prov = isProvisional(totals.effort.stories, totals.effort.sized);
  return {
    text: slipLabel(slipWeeks),
    tone: slipTone(slipWeeks),
    sub: prov ? `${date} · provisional` : date,
  };
}

export interface DoneTotal {
  done: number;
  total: number;
  pct: number;
}

/** A plan's leaf tasks, done of total. `pct` is whole-number, 0 for no leaves. */
export function leafProgress(plan: PlanGroupRow['plans'][number]): DoneTotal {
  const leaves = plan.tasks.filter((t) => t.leaf);
  const done = leaves.filter((t) => t.status === 'done').length;
  return {
    done,
    total: leaves.length,
    pct: leaves.length === 0 ? 0 : Math.round((done / leaves.length) * 100),
  };
}

/** The latest end among a plan's leaves, or null. */
export function planEndOf(plan: PlanGroupRow['plans'][number]): IsoDate | null {
  let end: IsoDate | null = null;
  for (const t of plan.tasks)
    if (t.leaf && t.end !== null && (end === null || t.end > end)) end = t.end;
  return end;
}

/**
 * The footer's "All groups". Backlog, burned, stories and sized are the
 * portfolio's own; the quote and in-flight totals are summed over the same set
 * of groups (quoted, not quiet) because the portfolio does not carry them.
 */
export function portfolioFigures(model: PlansModel) {
  const rows = readRows(model);
  const p = model.portfolio;
  const quotedMD = r4(rows.reduce((s, r) => s + (r.totals.quotedMD ?? 0), 0));
  return {
    groups: p.groups,
    atRisk: p.atRisk,
    stories: p.stories,
    sized: p.sized,
    quotedMD,
    backlogMD: p.backlogMD,
    burnedMD: p.burnedMD,
    inFlightMD: r4(rows.reduce((s, r) => s + r.totals.effort.inFlightMD, 0)),
    headroomMD: r4(quotedMD - p.backlogMD),
  };
}

/** Whether a row's effort columns have anything to say: an extract, and a sized story. */
export function hasEffort(model: PlansModel, row: PlanGroupRow): boolean {
  return model.devopsImport !== null && row.totals.effort.sized > 0;
}

// ---------------------------------------------------------------------------
// The stat strip
// ---------------------------------------------------------------------------

export type NeedState = 'ok' | 'done' | 'no-plan' | 'past';

export interface PaceNeed {
  state: NeedState;
  perWeek: number | null;
  /** Whole weeks from asOf to the plan's end; 0 when there is no end or it is past. */
  weeks: number;
}

export function paceNeeded(remainingMD: number, asOf: IsoDate, planEnd: IsoDate | null): PaceNeed {
  if (remainingMD <= 0) return { state: 'done', perWeek: 0, weeks: 0 };
  if (planEnd === null) return { state: 'no-plan', perWeek: null, weeks: 0 };
  const days = dayNum(planEnd) - dayNum(asOf);
  if (days <= 0) return { state: 'past', perWeek: null, weeks: 0 };
  const weeks = Math.ceil(days / 7);
  return { state: 'ok', perWeek: r4(remainingMD / weeks), weeks };
}

/** The basis in words, as the strip prints it under the Delivering figure. */
export function rateBasisText(rate: BurnRate): string {
  if (rate.basis === 'closed-dates') return `from Closed Dates, last ${rate.windowWeeks} weeks`;
  if (rate.basis === 'import-history') return 'from successive extracts';
  return 'no rate yet: needs a Closed Date column or two extracts a week apart';
}

export interface StatStrip {
  burnedMD: number;
  inFlightMD: number;
  remainingMD: number;
  headroomMD: number | null;
  /** Planned cumulative at asOf minus burned; positive = behind, negative = ahead. */
  behindMD: number | null;
  need: PaceNeed;
  /** Delivering, MD per week; null with no rate. */
  deliveringPerWeek: number | null;
  basis: string;
}

export function statStrip(row: PlanGroupRow, asOf: IsoDate): StatStrip {
  const { totals } = row;
  const planned = totals.plannedToDateMD;
  const remainingMD = Math.max(0, r4(totals.effort.backlogMD - totals.effort.burnedMD));
  return {
    burnedMD: totals.effort.burnedMD,
    inFlightMD: totals.effort.inFlightMD,
    remainingMD,
    headroomMD: totals.headroomMD,
    behindMD: planned === null ? null : r4(planned - totals.effort.burnedMD),
    need: paceNeeded(remainingMD, asOf, totals.forecast.planEnd),
    deliveringPerWeek: totals.rate.mdPerWeek,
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
  /** Planned cumulative, piecewise linear: a start at 0 then each week's end. */
  planned: XY[];
  /** Actual cumulative, stepped: the path points, corners included. */
  actual: XY[];
  /** The last actual point, the forecast's start; null with no actual. */
  actualEnd: XY | null;
  /** Dashed line from the last actual point to (finish, backlog); null when none. */
  forecast: [XY, XY] | null;
  late: boolean;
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
    // the chart should show, and the forecast starts where today's rule is.
    if (actual[actual.length - 1].x < today) actual.push({ x: today, y: prev });
    actualEnd = actual[actual.length - 1];
  }

  const backlogMD = totals.effort.backlogMD;
  const quotedMD = totals.quotedMD;
  const { finish, planEnd, slipWeeks } = totals.forecast;
  let fc: [XY, XY] | null = null;
  const sized = totals.effort.sized > 0;
  if (sized && finish !== null) {
    const from = actualEnd ?? { x: today, y: totals.effort.burnedMD };
    const to = { x: dayNum(finish), y: backlogMD };
    if (to.x > from.x) fc = [from, to];
  }

  // No sized story is nothing to burn against: a plan's curve spreads the
  // backlog, so without one it is a flat zero, not a plan to draw.
  const empty = !sized;

  const xs = [
    today,
    ...planned.map((p) => p.x),
    ...actual.map((p) => p.x),
    ...(fc ? [fc[1].x] : []),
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
    forecast: fc,
    late: (slipWeeks ?? 0) > 0,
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
  const { finish, planEnd, slipWeeks } = totals.forecast;
  if (planEnd !== null) bits.push(`Plan ends ${formatDate(planEnd)}.`);
  const read = forecastRead(totals);
  if (finish === null || read === null) bits.push('No forecast finish.');
  else if (read.text === 'sized work done') bits.push(`Sized work done; ${read.sub}.`);
  else {
    bits.push(
      `Forecast finish ${formatDate(finish)}${slipWeeks === null ? '' : `, ${slipLabel(slipWeeks)}`}.`,
    );
  }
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
