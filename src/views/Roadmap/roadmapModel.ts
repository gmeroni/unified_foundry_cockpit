// roadmapModel — every pure decision the Roadmap view makes, with no React in it.
//
// The page is one CSS grid: a label gutter, then one column per month. A project
// is one grid item spanning from its first month to its last, and the colour
// inside that item changes at each quarter boundary. So the only arithmetic the
// view needs is "which column does this month sit in", and that is this file.
//
// THE AXIS IS A RANGE, NOT A UNION. `AppState.estimateMonths` is a sorted SET of
// the months some project is staffed in (`unionEstimateMonths`,
// src/state/slices/shared.ts) — it has a hole wherever nothing is planned. A
// column index taken from that array is right up to the first hole and wrong
// after it, silently, for every bar below. `axisMonths` fills min..max densely
// and every index in here is measured against THAT.
//
// AND IT IS BUILT FROM THE VISIBLE PROJECTS, not from `data.estimateMonths`,
// which excludes archived ones by design (see `Project.archived`). Turning
// "show archived" on therefore WIDENS the axis rather than pushing those bars
// off the end of it.
//
// NOTHING HERE READS OR WRITES `Project.order`. It is what the cost engine walks
// to decide the baseline cutoff (src/engine/cost.ts), so a display sort
// persisted there would move money. A roadmap sorts by when things start.
//
// Lowercase .ts and not a helper inside index.tsx on purpose: vitest.config.ts
// counts `src/views/**/*.ts` for coverage and not `.tsx`, so logic that lives in
// a component is logic nothing makes you test.

import {
  fiscalYearLabel,
  fiscalYearOf,
  monthsBetween,
  orderedQuarters,
  quarterKeyOf,
  quarterMonths,
  shiftMonth,
} from '@/engine';
import type { FundingSource, ID, MonthKey, Project } from '@/domain/types';
import { isContractedIn, projectMonths, projectQuarters, woFor } from '@/derive/project';

/**
 * Grid rows above the first project: the fiscal-year band, the quarter band and
 * the month labels. Exported so the row index is never spelled twice — the view
 * places EVERY item on both axes explicitly, and this is half of that.
 */
export const HEADER_ROWS = 3;

/** One cell of a header band: a label over a contiguous run of month columns. */
export interface Band {
  key: string;
  label: string;
  /** 0-based column of the band's first month on the axis. */
  startIndex: number;
  /** Columns. A band clipped by either end of the axis is shorter than its full width. */
  span: number;
}

/**
 * What one quarter of a bar says about that quarter.
 *
 * Ranked, because a quarter can be more than one of these at once and the
 * stronger fact wins: a Work Order exists (`contracted`) outranks "priced, but
 * nobody has signed" (`pipeline`), which outranks "inside the horizon and
 * carrying no effort at all" (`unpriced`). Descoped and archived are not here —
 * they are properties of the whole project, see {@link BarState}.
 */
export type SegmentKind = 'contracted' | 'pipeline' | 'unpriced';

export interface RoadmapSegment {
  quarterKey: string;
  kind: SegmentKind;
  /** Axis columns this segment covers. A bar's segment spans sum to its span. */
  span: number;
  /** The Work Order code, when `kind` is 'contracted'. */
  wo: string | null;
}

/**
 * The whole-project state, in precedence order.
 *
 * ARCHIVED WINS. `Project.archived`'s own docblock says so, and the engine
 * enforces it — `computeCost` checks `archived` BEFORE the descoped branch, so a
 * project that is both subtracts nothing. A new page is exactly where a decided
 * precedence gets re-decided wrongly, so it is a function with a test.
 */
export type BarState = 'archived' | 'descoped' | 'live';

/**
 * Whether a bar's label should be light text or dark.
 *
 * A bar is several fills at once — indigo, teal, a pale hatch — so there is no
 * single colour the label can take from it, and a shadow alone is not enough:
 * measured, white-on-hatch was illegible. The label starts at the bar's left
 * edge, so the FIRST segment is the fill it actually sits on, and a crisp halo
 * in the opposite tone carries it across any boundary it runs past.
 *
 * `descoped` and `archived` are drawn on a pale neutral whatever their
 * segments say, so they are light regardless.
 */
export function labelTone(row: Pick<RoadmapRow, 'state' | 'segments'>): 'light' | 'dark' {
  if (row.state !== 'live') return 'light';
  return row.segments[0]?.kind === 'unpriced' ? 'light' : 'dark';
}

export function barState(project: Pick<Project, 'archived' | 'descoped'>): BarState {
  if (project.archived) return 'archived';
  if (project.descoped) return 'descoped';
  return 'live';
}

export interface RoadmapRow {
  projectId: ID;
  name: string;
  fundingSource: FundingSource;
  /** The € shared with the client. Null is an em dash, never a zero. */
  clientEstimate: number | null;
  state: BarState;
  /** 0-based column of the project's first month. */
  startIndex: number;
  /** Columns from the first month to the last, inclusive. */
  span: number;
  /** Chronological, tiling the bar exactly. */
  segments: RoadmapSegment[];
  /** Distinct Work Order codes across the whole bar, first appearance order. */
  wos: string[];
  firstMonth: MonthKey;
  lastMonth: MonthKey;
  /**
   * The quarter to select before navigating to Project Estimates — see
   * {@link firstEstimatedQuarter}.
   */
  targetQuarter: string;
  /** The initiative this belongs to — see {@link nameStem}. */
  stem: string;
  /** 0-based lane. Several projects share one when their months do not. */
  lane: number;
}

/**
 * The dotted run between two bars of the same initiative on one lane: "this
 * picks up where that left off". Without it a shared lane is ambiguous — you
 * cannot tell a continuation from two unrelated projects that happened to fit.
 */
export interface Continuation {
  lane: number;
  /** First empty column after the earlier bar. */
  startIndex: number;
  span: number;
  stem: string;
}

export interface RoadmapModel {
  /** Contiguous, chronological. One grid column each. */
  months: MonthKey[];
  fyBands: Band[];
  quarterBands: Band[];
  rows: RoadmapRow[];
  /** How many lanes the packing needed. */
  laneCount: number;
  continuations: Continuation[];
}

/**
 * A dense month axis covering every visible project.
 *
 * Order and duplicates in the input do not matter; gaps BETWEEN projects are
 * filled, because a column the axis skips is a column every later bar is
 * misplaced by. Empty in, empty out — the view renders its empty state rather
 * than a header band over no rows.
 */
export function axisMonths(
  projects: ReadonlyArray<Pick<Project, 'estimateMonths'>>,
  fallback: readonly MonthKey[] = [],
): MonthKey[] {
  const seen = new Set<MonthKey>();
  for (const p of projects) for (const m of p.estimateMonths) seen.add(m);
  const source = seen.size > 0 ? [...seen] : [...fallback];
  if (source.length === 0) return [];
  const sorted = source.sort();
  const first = sorted[0];
  const span = monthsBetween(first, sorted[sorted.length - 1]) + 1;
  const filled: MonthKey[] = [];
  for (let i = 0; i < span; i += 1) filled.push(shiftMonth(first, i));
  return filled;
}

/**
 * The quarter band. Spans are NOT always 3: the live axis starts in 2026-05, so
 * Q2.26 contributes two columns, and the last quarter is clipped the same way.
 */
export function quarterBands(months: readonly MonthKey[]): Band[] {
  const bands = runsOf(months, quarterKeyOf, (key) => key);
  assertBandsCover(bands, months.length, 'quarter');
  return bands;
}

/** The fiscal-year band. FY == calendar year here; `fiscalYearOf` says so. */
export function fyBands(months: readonly MonthKey[]): Band[] {
  const bands = runsOf(
    months,
    (m) => String(fiscalYearOf(quarterKeyOf(m))),
    (key) => fiscalYearLabel(Number(key)),
  );
  assertBandsCover(bands, months.length, 'fiscal year');
  return bands;
}

/** Contiguous runs of months sharing a key, as bands. */
function runsOf(
  months: readonly MonthKey[],
  keyOf: (m: MonthKey) => string,
  labelOf: (key: string) => string,
): Band[] {
  const bands: Band[] = [];
  months.forEach((month, index) => {
    const key = keyOf(month);
    const last = bands[bands.length - 1];
    if (last && last.key === key) {
      last.span += 1;
      return;
    }
    bands.push({ key, label: labelOf(key), startIndex: index, span: 1 });
  });
  return bands;
}

/**
 * Bands must cover every column exactly once. Throws in development, no-ops in
 * production — the same bargain `assertBandGroups` strikes in
 * src/components/bandGroups.ts, for the same reason: a one-off band shifts every
 * header after it, which reads as a rendering glitch rather than as a bug.
 *
 * `process.env.NODE_ENV` and NOT `import.meta.env.DEV`, which is a Vite-ism that
 * throws under Turbopack. See src/browser-env.d.ts.
 */
function assertBandsCover(bands: readonly Band[], colCount: number, what: string): void {
  if (process.env.NODE_ENV === 'production') return;
  const total = bands.reduce((sum, b) => sum + b.span, 0);
  if (total !== colCount) {
    throw new Error(`Roadmap: ${what} bands sum to ${total} but the axis has ${colCount} months.`);
  }
}

/**
 * One project's bar, cut into per-quarter segments.
 *
 * A segment's span is the number of AXIS months of that quarter inside the bar,
 * not the number of the project's own months, so the segments tile the bar
 * exactly. A project that has had a middle month removed still draws unbroken,
 * which is the honest picture: its horizon runs from its first month to its last.
 *
 * `estimatedQuarters` undefined means the caller did not supply the priced-quarter
 * index at all — which is NOT the same as "this project prices nothing", so it
 * must not paint the whole bar unpriced.
 */
export function segmentsFor(
  project: Pick<Project, 'woByQuarter'>,
  barMonths: readonly MonthKey[],
  estimatedQuarters?: ReadonlySet<string>,
): RoadmapSegment[] {
  const segments: RoadmapSegment[] = [];
  for (const month of barMonths) {
    const quarterKey = quarterKeyOf(month);
    const last = segments[segments.length - 1];
    if (last && last.quarterKey === quarterKey) {
      last.span += 1;
      continue;
    }
    const contracted = isContractedIn(project, quarterKey);
    const kind: SegmentKind = contracted
      ? 'contracted'
      : estimatedQuarters && !estimatedQuarters.has(quarterKey)
        ? 'unpriced'
        : 'pipeline';
    segments.push({ quarterKey, kind, span: 1, wo: woFor(project, quarterKey) });
  }
  return segments;
}

/**
 * Where today sits on the axis.
 *
 * `before` and `after` draw NO rule. A full-height red line clamped to column 1
 * that does not mean "now" is a lie, and the seed spans one quarter while a
 * fixture can span any, so off-the-axis is ordinary rather than exotic.
 *
 * `fraction` is 0..1 through the month, so the marker lands on the day rather
 * than on the 1st. UTC throughout, matching `currentQuarterKey`.
 */
export interface TodayMarker {
  /** 0-based column, or null when today is off the axis. */
  index: number | null;
  /** 0..1 through `monthKey`. 0 on the 1st. */
  fraction: number;
  position: 'before' | 'inside' | 'after';
  monthKey: MonthKey;
}

export function todayMarker(months: readonly MonthKey[], now: Date): TodayMarker {
  const monthKey = monthKeyOf(now);
  const daysInMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const fraction = (now.getUTCDate() - 1) / daysInMonth;
  if (months.length === 0) return { index: null, fraction, position: 'before', monthKey };
  const index = monthsBetween(months[0], monthKey);
  if (index < 0) return { index: null, fraction, position: 'before', monthKey };
  if (index >= months.length) return { index: null, fraction, position: 'after', monthKey };
  return { index, fraction, position: 'inside', monthKey };
}

function monthKeyOf(date: Date): MonthKey {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * The quarter to put the picker on before navigating to Project Estimates.
 *
 * Without this the deep link is dead for exactly the projects a roadmap makes
 * you want to click: Project Estimates renders a full `ProjectCard` — the thing
 * that carries `id="project-card-…"` — only for projects with effort in the
 * SELECTED quarter. Everything else is not on that page at all, so the hash
 * matches nothing and the click appears to do nothing.
 *
 * THIS CARRIES MORE WEIGHT THAN IT USED TO. Project Estimates once listed the
 * out-of-quarter projects in a section at the foot of the page, so a dead hash
 * at least landed somewhere the project was named. That section is gone, and
 * this function is now the only thing standing between a roadmap click and a
 * page that scrolled nowhere.
 *
 * Quarter keys do NOT sort lexically ('Q1.27' < 'Q4.26'). Compare on the
 * quarter's first month, the way src/views/Demand/index.tsx already does.
 */
export function firstEstimatedQuarter(
  project: Pick<Project, 'estimateMonths'>,
  estimatedQuarters?: ReadonlySet<string>,
): string {
  const priced = [...(estimatedQuarters ?? [])].sort(compareQuarterKeys);
  return priced[0] ?? projectQuarters(project)[0];
}

/** Chronological, not lexical. The trap 16a005f fixed, in a function. */
export function compareQuarterKeys(a: string, b: string): number {
  return quarterMonths(a)[0].localeCompare(quarterMonths(b)[0]);
}

/**
 * Earliest first, longest first on a tie, then by name.
 *
 * This is the PACKING order, not a display preference, which is why there is no
 * sort control any more: first-fit lane packing is only tight if it places bars
 * left to right, and longest-first on a tie fills a lane before opening one.
 *
 * Month keys are 'YYYY-MM' and so lexically safe; only quarter keys are not.
 */
export function compareRows(a: RoadmapRow, b: RoadmapRow): number {
  if (a.startIndex !== b.startIndex) return a.startIndex - b.startIndex;
  if (a.span !== b.span) return b.span - a.span;
  return a.name.localeCompare(b.name);
}

export interface RoadmapOptions {
  showArchived: boolean;
  /** Prefer to continue an initiative on the lane it already occupies. */
  groupContinuations: boolean;
}

/**
 * The initiative a project name belongs to: everything before the first " - ",
 * lower-cased, whitespace collapsed.
 *
 * "Upload Hub", "Upload HUB - Aug + Sept Ops" and "Upload HUB - Q4.26" are one
 * thing split three ways, and a roadmap that gives each its own lane says they
 * are three. The suffix is where this model puts the split — a quarter, a
 * phase, a scope note — so the text before it is the thing itself.
 *
 * A HEURISTIC ON CLIENT NAMES, AND THAT IS ONLY SAFE BECAUSE IT CANNOT BE
 * LOAD-BEARING. Grouping is a PREFERENCE inside the packer, never a constraint:
 * two projects that share a stem AND overlap in time still cannot share a lane,
 * so an over-eager stem costs nothing but a lane assignment, and an under-eager
 * one costs a bar sitting one lane lower than it might have. No figure, no
 * colour and no total is computed from it. If it ever starts deciding anything,
 * it needs to become a stored field instead.
 *
 * Both dash characters, because a name typed by a person uses either.
 */
export function nameStem(name: string): string {
  const flat = name.trim().replace(/\s+/g, ' ');
  const cut = flat.search(/ [-–—] /);
  return (cut === -1 ? flat : flat.slice(0, cut)).toLowerCase();
}

/**
 * Greedy first-fit lane packing, preferring the lane an initiative already has.
 *
 * `rows` must be sorted by `startIndex` — first-fit is only tight left to right.
 * Mutates each row's `lane` and returns the lane count and the continuation
 * runs. Two bars may touch: the 2px gutter between them is CSS, not a column,
 * because spending a whole month column on a gap is what makes a packed chart
 * as tall as an unpacked one.
 */
export function packLanes(
  rows: RoadmapRow[],
  groupContinuations: boolean,
): { laneCount: number; continuations: Continuation[] } {
  /** Last column each lane occupies, and what has been on it. */
  const lastColumn: number[] = [];
  const stems: Set<string>[] = [];
  const previous: (RoadmapRow | undefined)[] = [];
  const continuations: Continuation[] = [];

  const fits = (lane: number, row: RoadmapRow) => lastColumn[lane] < row.startIndex;

  for (const row of rows) {
    let lane = -1;
    if (groupContinuations) {
      for (let i = 0; i < lastColumn.length; i += 1) {
        if (stems[i].has(row.stem) && fits(i, row)) {
          lane = i;
          break;
        }
      }
    }
    if (lane === -1) {
      for (let i = 0; i < lastColumn.length; i += 1) {
        if (fits(i, row)) {
          lane = i;
          break;
        }
      }
    }
    if (lane === -1) {
      lane = lastColumn.length;
      lastColumn.push(-1);
      stems.push(new Set());
      previous.push(undefined);
    }

    const before = previous[lane];
    if (before && before.stem === row.stem) {
      const gapStart = before.startIndex + before.span;
      if (row.startIndex > gapStart) {
        continuations.push({
          lane,
          startIndex: gapStart,
          span: row.startIndex - gapStart,
          stem: row.stem,
        });
      }
    }

    row.lane = lane;
    lastColumn[lane] = row.startIndex + row.span - 1;
    stems[lane].add(row.stem);
    previous[lane] = row;
  }

  return { laneCount: lastColumn.length, continuations };
}

/**
 * The whole page.
 *
 * `projects` is copied before it is sorted. `useData()` hands back the live
 * `AppState`, and `computeCost` keys a WeakMap on that exact snapshot identity —
 * sorting `data.projects` in place would poison the cost cache for every other
 * view. This is a bug class, not a style note.
 */
export function buildRoadmap(
  projects: readonly Project[],
  estimatedQuartersByProjectId: ReadonlyMap<ID, Set<string>>,
  fallbackMonths: readonly MonthKey[],
  options: RoadmapOptions,
): RoadmapModel {
  const visible = projects.filter((p) => options.showArchived || !p.archived);
  const months = axisMonths(visible, fallbackMonths);
  if (months.length === 0) {
    return {
      months,
      fyBands: [],
      quarterBands: [],
      rows: [],
      laneCount: 0,
      continuations: [],
    };
  }

  const rows: RoadmapRow[] = [];
  for (const project of visible) {
    const own = projectMonths(project);
    if (own.length === 0) continue;
    const firstMonth = own[0];
    const lastMonth = own[own.length - 1];
    const startIndex = monthsBetween(months[0], firstMonth);
    const endIndex = monthsBetween(months[0], lastMonth);
    // Unreachable while the axis is built from these same projects, but the
    // caller could pass a narrower one, and a bar at a negative column silently
    // lands in the gutter rather than failing.
    if (endIndex < 0 || startIndex > months.length - 1) continue;
    const from = Math.max(0, startIndex);
    const to = Math.min(months.length - 1, endIndex);

    const estimated = estimatedQuartersByProjectId.get(project.id);
    const segments = segmentsFor(project, months.slice(from, to + 1), estimated);
    const wos: string[] = [];
    for (const s of segments) if (s.wo && !wos.includes(s.wo)) wos.push(s.wo);

    rows.push({
      projectId: project.id,
      name: project.name,
      fundingSource: project.fundingSource,
      clientEstimate: project.clientEstimate,
      state: barState(project),
      startIndex: from,
      span: to - from + 1,
      segments,
      wos,
      firstMonth,
      lastMonth,
      targetQuarter: firstEstimatedQuarter(project, estimated),
      stem: nameStem(project.name),
      lane: 0,
    });
  }

  // Sort BEFORE packing: first-fit is only tight when it walks left to right.
  rows.sort(compareRows);
  const { laneCount, continuations } = packLanes(rows, options.groupContinuations);
  return {
    months,
    fyBands: fyBands(months),
    quarterBands: quarterBands(months),
    rows,
    laneCount,
    continuations,
  };
}

/**
 * The last quarter anything is contracted in — the headline fact of the live
 * dataset, and the number the page's sub-line asserts rather than hardcodes.
 */
export function lastContractedQuarter(projects: readonly Project[]): string | null {
  let best: string | null = null;
  for (const project of projects) {
    if (project.archived) continue;
    for (const quarterKey of Object.keys(project.woByQuarter)) {
      if (!woFor(project, quarterKey)) continue;
      if (best === null || compareQuarterKeys(quarterKey, best) > 0) best = quarterKey;
    }
  }
  return best;
}

/** Quarters on the axis that no visible project is contracted in, chronological. */
export function uncontractedTail(model: RoadmapModel, lastContracted: string | null): string[] {
  const quarters = orderedQuarters([...model.months]);
  if (lastContracted === null) return quarters;
  return quarters.filter((q) => compareQuarterKeys(q, lastContracted) > 0);
}

/** A run of caption text, emphasised or not. */
export interface CaptionPart {
  text: string;
  strong?: boolean;
}

/**
 * The line under the heading, as parts rather than as JSX.
 *
 * Parts because the PNG export needs the same words and a canvas cannot render
 * a `<strong>`: building the sentence twice is how the page and the slide come
 * to disagree about what the portfolio says.
 *
 * FOUR CASES, and the third is the one a first draft gets wrong. `tail` is
 * "quarters with no contract ANYWHERE", which is not the same as "everything is
 * contracted" — the seed has a last contracted quarter of Q3.26 and two
 * projects in it with no Work Order at all, so a caption keyed only on `tail`
 * claims full coverage over a page showing two pipeline bars.
 */
export function captionParts(
  model: RoadmapModel,
  lastContracted: string | null,
  tail: readonly string[],
): CaptionPart[] {
  if (lastContracted === null) {
    return [{ text: 'Nothing is on a Work Order yet. Every bar below is pipeline.' }];
  }
  if (tail.length > 0) {
    return [
      { text: 'Contracted through ' },
      { text: lastContracted, strong: true },
      { text: '. The ' },
      { text: `${tail.length} ${tail.length === 1 ? 'quarter' : 'quarters'}`, strong: true },
      { text: ` after it — ${tail.join(', ')} — are on no Work Order at all.` },
    ];
  }
  const loose = model.rows.filter(
    (row) => row.state === 'live' && row.segments.some((s) => s.kind !== 'contracted'),
  ).length;
  if (loose > 0) {
    return [
      { text: 'Contracted through ' },
      { text: lastContracted, strong: true },
      { text: ', but not completely: ' },
      { text: `${loose} of ${model.rows.length}`, strong: true },
      { text: ' projects have quarters with no Work Order behind them.' },
    ];
  }
  return [
    { text: 'Every project is on a Work Order, through ' },
    { text: lastContracted, strong: true },
    { text: '.' },
  ];
}

/** The same sentence as one string, for the canvas. */
export function captionText(parts: readonly CaptionPart[]): string {
  return parts.map((p) => p.text).join('');
}
