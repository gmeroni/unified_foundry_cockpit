// roadmapModel — every pure decision the Roadmap view makes, with no React in it.
//
// The page is one CSS grid: a label gutter, then one column per month. A project
// is one grid item spanning from its first month to its last, and the colour
// inside that item changes at each quarter boundary. So the only arithmetic the
// view needs is "which column does this month sit in", and that is this file.
//
// ONE ROW PER BAR ON THE PAGE, PACKED LANES ONLY IN THE PNG. The page orders
// rows with `pageOrder` and never shares a row. `packLanes` still runs and still
// fills `lane`, `laneCount` and `continuations`, because roadmapImage.ts draws a
// 1280x720 slide that cannot afford a row per bar. Those three are the PNG's
// inputs, not dead weight.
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
 *
 * The grid's first COLUMN is the name gutter and month `i` sits in column
 * `i + 2`; that half of the map is `rowMap(...).col` in roadmapRead.ts.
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
 * What one stretch of a bar says about the months under it.
 *
 * THREE OF THESE ARE RANKED, because a quarter can be more than one at once and
 * the stronger fact wins: a Work Order exists (`contracted`) outranks "priced,
 * but nobody has signed" (`pipeline`), which outranks "inside the horizon and
 * carrying no effort at all" (`unpriced`). See {@link KIND_RANK}, which is where
 * that order lives now that a merged bar has to resolve disagreements.
 *
 * `gap` IS NOT RANKED, and must not be added to `KIND_RANK`. It means "no member
 * of this initiative covers this month at all", which arises only where nothing
 * competes — so it can never win or lose a comparison. It exists because a
 * merged bar spans the UNION of its members' months and something has to be
 * drawn in the hole between two of them: segments tile the bar exactly (the
 * canvas divides by `row.span`), so leaving the hole out would desynchronise the
 * PNG from the DOM silently.
 *
 * It is deliberately NOT `unpriced`. That means "inside a horizon, carrying no
 * effort"; a gap is outside every member's horizon, and calling it unpriced
 * would also trip `.rm-bar--has-unpriced` and stroke a solid outline across the
 * pause.
 *
 * Descoped and archived are not here — they are properties of a whole project,
 * see {@link BarState}.
 */
export type SegmentKind = 'contracted' | 'pipeline' | 'unpriced' | 'gap';

/** Strength order for the three ranked kinds. `gap` is absent on purpose. */
const KIND_RANK: Record<Exclude<SegmentKind, 'gap'>, number> = {
  contracted: 2,
  pipeline: 1,
  unpriced: 0,
};

/**
 * The strongest claim any covering member makes about a month.
 *
 * "Someone on this initiative has a Work Order for this quarter" is true if any
 * member does, which is why `contracted` wins. Empty in means nothing covered
 * the month, which is a `gap`.
 */
export function strongestKind(kinds: Iterable<SegmentKind>): SegmentKind {
  let best: SegmentKind = 'gap';
  for (const kind of kinds) {
    if (kind === 'gap') continue;
    if (best === 'gap' || KIND_RANK[kind] > KIND_RANK[best as Exclude<SegmentKind, 'gap'>]) {
      best = kind;
    }
  }
  return best;
}

export interface RoadmapSegment {
  quarterKey: string;
  kind: SegmentKind;
  /** Axis columns this segment covers. A bar's segment spans sum to its span. */
  span: number;
  /** The primary Work Order code, when `kind` is 'contracted'. `wos[0] ?? null`. */
  wo: string | null;
  /**
   * Every distinct WO covering this stretch, in member order.
   *
   * One quarter of a merged bar can be contracted to two different Work Orders
   * by two different members — Upload HUB's Q3.26 is WO06 for one project and
   * WO07 for another. `wo` keeps naming one so `data-wo` and the canvas are
   * unchanged; this is how the tooltip tells the whole truth instead of a
   * silently chosen half of it.
   */
  wos: string[];
  /**
   * 0-based axis column of this segment's first month.
   *
   * NOT redundant with the segment order, and not decoration: once bars can
   * merge, `quarterKey` is no longer unique within a bar — a quarter that is
   * covered, then gapped, then covered again yields three segments all keyed
   * `Q3.26`. React needs a distinct key and the canvas wants an exact column
   * rather than an accumulated float.
   */
  startIndex: number;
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
  // `gap` is here defensively rather than because it happens: a merged bar's
  // union starts at some member's first month, so its first segment can never
  // be a pause. If that ever stops being true, a pale hole is a pale fill and
  // wants the same treatment `unpriced` gets.
  const first = row.segments[0]?.kind;
  return first === 'unpriced' || first === 'gap' ? 'light' : 'dark';
}

export function barState(project: Pick<Project, 'archived' | 'descoped'>): BarState {
  if (project.archived) return 'archived';
  if (project.descoped) return 'descoped';
  return 'live';
}

/**
 * One state for a merged bar: the WEAKEST, i.e. the most alive.
 *
 * `live` if any member is live, else `descoped` if any is, else `archived`.
 *
 * THIS IS THE OPPOSITE PRECEDENCE FROM {@link barState}, AND IT IS NOT A
 * CONTRADICTION. That function ranks two facts about ONE project, and the cost
 * engine enforces the same order; this one aggregates across several. The reason
 * to invert it is what a state does to the drawing: `roadmapImage.ts` greys
 * every segment of a row whose state is not `live`, and `.rm-bar--archived`
 * drops it to 55% opacity with a line-through label. Taking the strongest state
 * would visually delete two live, contracted projects because a third part of
 * the initiative was descoped.
 *
 * It also cannot hide much. `showArchived: false` filters members out before any
 * row is built, so in the default view an archived member is simply absent; an
 * all-archived initiative only appears with the toggle on, and then `archived`
 * is the right answer. What the single state does flatten is surfaced instead as
 * `mixedState`, the per-member tooltip and each hit zone's own label.
 *
 * If either precedence is ever "fixed" to match the other, this paragraph and
 * `barState`'s are the two places that say why they differ.
 */
export function mergedBarState(members: readonly Pick<RoadmapMember, 'state'>[]): BarState {
  if (members.some((m) => m.state === 'live')) return 'live';
  if (members.some((m) => m.state === 'descoped')) return 'descoped';
  return 'archived';
}

/**
 * One PROJECT's bar, or one project's contribution to an initiative's bar.
 *
 * Extracted from `RoadmapRow`, which already was exactly this shape, so that a
 * merged row can carry its members without either a union type or a hand-written
 * second field list. `roadmapImage.ts` reads only these fields and therefore
 * needed no type change at all when initiatives arrived.
 */
export interface RoadmapMember {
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
}

/**
 * One BAR: either a single project, or an initiative's members merged into one.
 * The page draws one row per bar; {@link RoadmapRow.lane} is the PNG exporter's
 * packing and nothing on the page reads it.
 *
 * `members` IS NEVER EMPTY, and a per-project row is the length-1 case rather
 * than a separate thing. That is what lets `RoadmapRow.tsx` have one render path
 * — a lone member spanning the whole bar produces one full-width hit zone — with
 * no `?.` guards and no "undefined vs empty" ambiguity.
 */
export interface RoadmapRow extends RoadmapMember {
  /** `initiative` only when `members.length > 1`; see {@link foldInitiatives}. */
  kind: 'project' | 'initiative';
  /** The initiative this belongs to — see {@link nameStem}. */
  stem: string;
  /** Chronological, by {@link compareMembers}. The first is the anchor. */
  members: RoadmapMember[];
  /** True when members disagree about funding source, so the cap is a lie. */
  mixedFunding: boolean;
  /** True when members disagree about state — see {@link mergedBarState}. */
  mixedState: boolean;
  /**
   * 0-based lane from {@link packLanes}: bars whose months do not collide share
   * one. READ ONLY BY roadmapImage.ts. A 1280x720 slide cannot hold one row per
   * bar, so the PNG keeps the packed picture; the page gives every bar its own
   * row and never looks at this. Do not delete it as dead — the slide breaks.
   */
  lane: number;
}

/**
 * The dotted run between two bars of the same initiative on one PNG lane: "this
 * picks up where that left off". Without it a shared lane is ambiguous — you
 * cannot tell a continuation from two unrelated projects that happened to fit.
 * The page has no shared lanes and so draws none; only the PNG exporter reads
 * this.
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
  /** How many lanes the packing needed — the PNG's height; the page ignores it. */
  laneCount: number;
  /** The PNG's dotted runs; always empty in `initiative` mode. */
  continuations: Continuation[];
  /**
   * How many PROJECTS are drawn, which in initiative mode is not `rows.length`.
   *
   * Counted before the fold, because {@link captionParts} says "N of M
   * projects" and that sentence goes into the PNG as well as the page.
   */
  projectCount: number;
  /** Of those, how many live projects have a quarter with no Work Order. */
  looseProjects: number;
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
  return segmentsOver(barMonths, 0, (quarterKey) => {
    const contracted = isContractedIn(project, quarterKey);
    const kind: SegmentKind = contracted
      ? 'contracted'
      : estimatedQuarters && !estimatedQuarters.has(quarterKey)
        ? 'unpriced'
        : 'pipeline';
    const wo = woFor(project, quarterKey);
    return { kind, wos: wo === null ? [] : [wo] };
  });
}

/** What one month resolves to, before adjacent months are coalesced. */
interface MonthFacts {
  kind: SegmentKind;
  wos: string[];
}

/**
 * Cut a run of months into segments, coalescing only where nothing differs.
 *
 * THE COALESCING KEY IS NOT JUST THE QUARTER, and that is the change merging
 * forced. A single project's bar has one answer per quarter, so grouping by
 * `quarterKey` alone was right. A merged bar does not: member A can end in July
 * and member B start in September, which makes Q3.26 covered / gapped / covered
 * — three segments inside one quarter. So a new segment starts whenever the
 * quarter, the kind, or the Work Order set changes.
 *
 * `offset` is the axis column of `barMonths[0]`, so each segment can record
 * where it actually starts.
 */
function segmentsOver(
  barMonths: readonly MonthKey[],
  offset: number,
  resolve: (quarterKey: string, column: number) => MonthFacts,
): RoadmapSegment[] {
  const segments: RoadmapSegment[] = [];
  barMonths.forEach((month, i) => {
    const quarterKey = quarterKeyOf(month);
    const { kind, wos } = resolve(quarterKey, offset + i);
    const last = segments[segments.length - 1];
    if (
      last &&
      last.quarterKey === quarterKey &&
      last.kind === kind &&
      last.wos.length === wos.length &&
      last.wos.every((code, j) => code === wos[j])
    ) {
      last.span += 1;
      return;
    }
    segments.push({
      quarterKey,
      kind,
      span: 1,
      wo: wos[0] ?? null,
      wos,
      startIndex: offset + i,
    });
  });
  return segments;
}

/**
 * The segments of a merged bar, resolved from its members.
 *
 * THE COVERAGE GATE COMES FIRST, and it is the rule a first draft omits: only a
 * member whose own columns contain this one may vote on it. Without that, a
 * member that ended in Q3 decides the colour of Q4 — the merged bar would claim
 * a Work Order for months that project was never in.
 *
 * Each member's kind is read off its OWN already-computed segments rather than
 * recomputed, which is what makes `segmentsFor`'s "`estimatedQuarters`
 * undefined is not the same as prices nothing" rule survive for free: such a
 * member resolves `pipeline`, `pipeline` outranks `unpriced`, and the merged
 * quarter is pipeline. No new rule, and nothing to keep in sync.
 */
export function mergedSegmentsFor(
  members: readonly RoadmapMember[],
  startIndex: number,
  barMonths: readonly MonthKey[],
): RoadmapSegment[] {
  return segmentsOver(barMonths, startIndex, (_quarterKey, column) => {
    const kinds: SegmentKind[] = [];
    const wos: string[] = [];
    for (const member of members) {
      // The coverage gate.
      if (column < member.startIndex || column >= member.startIndex + member.span) continue;
      const segment = member.segments.find(
        (s) => column >= s.startIndex && column < s.startIndex + s.span,
      );
      if (!segment) continue;
      kinds.push(segment.kind);
      if (segment.kind === 'contracted') {
        for (const code of segment.wos) if (!wos.includes(code)) wos.push(code);
      }
    }
    const kind = strongestKind(kinds);
    // A WO only means anything on a contracted stretch; carrying one onto a
    // pipeline segment would put a code on a bar nobody has signed.
    return { kind, wos: kind === 'contracted' ? wos : [] };
  });
}

/**
 * Where today sits on the axis.
 *
 * `before` and `after` draw NO rule. A full-height red line clamped to column 1
 * that does not mean "now" is a lie, and the seed spans one quarter while a
 * fixture can span any, so off-the-axis is ordinary rather than exotic.
 *
 * `fraction` is 0..1 through the month, so the marker lands on the day rather
 * than on the 1st. LOCAL date parts: "today" is the reader's calendar day, and
 * UTC put the marker on the previous month for the first hours of the 1st in
 * any timezone east of UTC.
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
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const fraction = (now.getDate() - 1) / daysInMonth;
  if (months.length === 0) return { index: null, fraction, position: 'before', monthKey };
  const index = monthsBetween(months[0], monthKey);
  if (index < 0) return { index: null, fraction, position: 'before', monthKey };
  if (index >= months.length) return { index: null, fraction, position: 'after', monthKey };
  return { index, fraction, position: 'inside', monthKey };
}

function monthKeyOf(date: Date): MonthKey {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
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
 * Only the PNG exporter packs now; the page draws {@link pageOrder}.
 *
 * Month keys are 'YYYY-MM' and so lexically safe; only quarter keys are not.
 */
export function compareRows(a: RoadmapRow, b: RoadmapRow): number {
  if (a.startIndex !== b.startIndex) return a.startIndex - b.startIndex;
  if (a.span !== b.span) return b.span - a.span;
  return a.name.localeCompare(b.name);
}

/**
 * The order the PAGE draws rows in: one row per bar, top to bottom.
 *
 * `model.rows` stays in packing order because the PNG exporter still packs — a
 * 1280x720 slide cannot hold one row per bar — and `lane` is what it reads. The
 * page does not pack at all, so this is the only ordering decision the screen
 * has, and it is made here for the same reason everything else is: nothing
 * derived in a component.
 *
 * EARLIEST START FIRST, which is the reading a roadmap is for, with one rule
 * on top: PROJECTS OF ONE INITIATIVE STAY TOGETHER. In `initiative` mode every
 * row has its own stem and this is plain start order. In `project` mode the
 * parts of one initiative used to be joined by a dotted run across a shared
 * lane; with a row each there is no run to draw, so adjacency is the only cue
 * left that "Upload Hub" and "Upload Hub - Q4.26" are one thing. A group sorts
 * by its earliest member, then its longest extent (a longer group above a
 * shorter one starting on the same month, as `compareRows` does for bars), and
 * within a group chronologically.
 */
export function pageOrder(rows: readonly RoadmapRow[]): RoadmapRow[] {
  const group = new Map<string, { start: number; end: number }>();
  for (const row of rows) {
    const end = row.startIndex + row.span;
    const seen = group.get(row.stem);
    if (!seen) group.set(row.stem, { start: row.startIndex, end });
    else
      group.set(row.stem, {
        start: Math.min(seen.start, row.startIndex),
        end: Math.max(seen.end, end),
      });
  }
  const extent = (stem: string) => {
    const g = group.get(stem)!;
    return g.end - g.start;
  };
  return [...rows].sort((a, b) => {
    const ga = group.get(a.stem)!;
    const gb = group.get(b.stem)!;
    if (ga.start !== gb.start) return ga.start - gb.start;
    if (extent(a.stem) !== extent(b.stem)) return extent(b.stem) - extent(a.stem);
    if (a.stem !== b.stem) return a.stem.localeCompare(b.stem);
    return compareRows(a, b);
  });
}

/**
 * What a row IS.
 *
 * `initiative` merges same-stem projects into one bar spanning the union of
 * their months; `project` draws one bar each. On the page the parts of one
 * initiative then sit adjacent ({@link pageOrder}); in the PNG they also keep
 * their lane preference and the dotted continuation run.
 *
 * TWO STATES AND NOT THREE. In `initiative` mode no two rows share a stem, so
 * the packer's stem preference can never fire and `continuations` is always
 * empty — a third state exposing that preference on its own would be an
 * internal of the packer offered as a product choice.
 */
export type RoadmapMode = 'project' | 'initiative';

export interface RoadmapOptions {
  showArchived: boolean;
  mode: RoadmapMode;
}

/**
 * The initiative's name as a person typed it: everything before the first " - ".
 *
 * Presentation only. {@link nameStem} lower-cases this to make a grouping key;
 * a merged bar needs the original casing for its label, because the key is not
 * something anyone should ever see.
 *
 * Both dash characters, because a name typed by a person uses either.
 */
export function nameHead(name: string): string {
  const flat = name.trim().replace(/\s+/g, ' ');
  const cut = flat.search(/ [-–—] /);
  return cut === -1 ? flat : flat.slice(0, cut);
}

/**
 * The initiative a project name belongs to: {@link nameHead}, lower-cased.
 *
 * "Upload Hub", "Upload HUB - Aug + Sept Ops" and "Upload HUB - Q4.26" are one
 * thing split three ways, and a roadmap that gives each its own bar says they
 * are three. The suffix is where this model puts the split — a quarter, a
 * phase, a scope note — so the text before it is the thing itself.
 *
 * A HEURISTIC ON CLIENT NAMES, AND IT NOW DECIDES MORE THAN IT USED TO. It was
 * only a lane PREFERENCE inside the packer: two projects sharing a stem but
 * overlapping in time still took separate lanes, so a wrong stem cost nothing
 * but a lane assignment. In `mode: 'initiative'` it decides which projects
 * become ONE BAR, so an over-eager stem now merges two things that are not one.
 * That is precisely why the per-project mode is not optional — it is the escape
 * hatch for exactly this failure, and it is one click away.
 *
 * WHAT IT STILL DOES NOT DECIDE IS MONEY. A merged row's `clientEstimate` is
 * `null` by construction; no € is summed, no total is derived, and every colour
 * on the bar still comes per-quarter from `woByQuarter` via
 * {@link mergedSegmentsFor}. So the heuristic cannot move a figure, which is the
 * property that makes a heuristic tolerable here at all.
 *
 * If it ever starts deciding a number, it needs to become a stored field.
 */
export function nameStem(name: string): string {
  return nameHead(name).toLowerCase();
}

/**
 * What to call an initiative, given the names of its parts.
 *
 * THE ANCHOR'S OWN NAME IS NOT GOOD ENOUGH, and the live data says why. It
 * works when one member carries no suffix ("Upload Hub" beside "Upload HUB -
 * Q4.26"), and it is actively wrong when every member carries one: "D&A EDM
 * Support - FY26" and "- FY27" merge into a bar spanning Q4.26 to Q4.27, and
 * labelling that "FY26" asserts a date range the bar contradicts.
 *
 * THE STEM IS NOT GOOD ENOUGH EITHER. It cuts at the FIRST separator, so
 * "Gateway - Data Visualization" and its "- Extension" would both reduce to
 * "Gateway", throwing away the half that identifies the thing.
 *
 * So: the longest prefix every member shares, compared case-insensitively
 * because a person types "Upload Hub" one day and "Upload HUB" the next, then
 * trimmed back to a word boundary so it cannot end mid-word ("Upload H"). The
 * casing comes from the FIRST name, since the comparison threw it away. Falls
 * back to the stem's own casing when the names share nothing useful.
 */
export function initiativeLabel(names: readonly string[]): string {
  const first = names[0] ?? '';
  if (names.length === 1) return first;

  const lower = names.map((n) => n.toLowerCase());
  let end = 0;
  while (end < first.length && lower.every((n) => n[end] === lower[0][end])) end += 1;

  // Back off to the last boundary, so a shared prefix cannot cut a word in half
  // and a trailing " - " is dropped with it.
  let cut = first.slice(0, end).replace(/[\s-–—]+$/, '');
  if (cut.length < end) end = cut.length;
  else if (end < first.length && !/[\s-–—]/.test(first[end])) {
    const boundary = cut.search(/[\s-–—][^\s-–—]*$/);
    cut = boundary === -1 ? '' : cut.slice(0, boundary);
  }
  cut = cut.replace(/[\s-–—]+$/, '');
  return cut.length > 0 ? cut : nameHead(first);
}

/**
 * Member order: earliest first, then by name.
 *
 * ONE COMPARATOR FOR THREE JOBS — the order members are listed in, which member
 * is the anchor, and which Work Order is a merged quarter's primary. Sharing it
 * is what stops "which WO" and "which project does the bar say it is" from ever
 * disagreeing.
 *
 * Month keys are 'YYYY-MM' and so lexically safe.
 */
export function compareMembers(a: RoadmapMember, b: RoadmapMember): number {
  if (a.firstMonth !== b.firstMonth) return a.firstMonth.localeCompare(b.firstMonth);
  return a.name.localeCompare(b.name);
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
  preferInitiativeLane: boolean,
): { laneCount: number; continuations: Continuation[] } {
  /** Last column each lane occupies, and what has been on it. */
  const lastColumn: number[] = [];
  const stems: Set<string>[] = [];
  const previous: (RoadmapRow | undefined)[] = [];
  const continuations: Continuation[] = [];

  const fits = (lane: number, row: RoadmapRow) => lastColumn[lane] < row.startIndex;

  for (const row of rows) {
    let lane = -1;
    if (preferInitiativeLane) {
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
      projectCount: 0,
      looseProjects: 0,
    };
  }

  let rows: RoadmapRow[] = [];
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
    const segments = segmentsFor(project, months.slice(from, to + 1), estimated).map((s) => ({
      ...s,
      startIndex: s.startIndex + from,
    }));
    const wos: string[] = [];
    for (const s of segments) if (s.wo && !wos.includes(s.wo)) wos.push(s.wo);

    const member: RoadmapMember = {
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
    };
    rows.push({
      ...member,
      kind: 'project',
      stem: nameStem(project.name),
      // A per-project row is the length-1 case, not a special case.
      members: [member],
      mixedFunding: false,
      mixedState: false,
      lane: 0,
    });
  }

  // THE PROJECT COUNT IS TAKEN HERE, BEFORE THE FOLD, and the caption depends on
  // it: `captionParts` says "N of M projects", and after merging `rows.length`
  // counts initiatives. Reading it off the rows there would make the page's
  // headline sentence — the one that states the contract position, and the one
  // copied verbatim into the PNG — assert a number that is not a project count.
  const projectCount = rows.length;
  const looseProjects = rows.filter(
    (row) =>
      row.state === 'live' &&
      row.segments.some((s) => s.kind === 'pipeline' || s.kind === 'unpriced'),
  ).length;

  if (options.mode === 'initiative') rows = foldInitiatives(rows, months);

  // Sort BEFORE packing: first-fit is only tight when it walks left to right.
  // The packing is for the PNG; the page re-orders with `pageOrder`.
  rows.sort(compareRows);
  // Always `true`: in initiative mode no two rows share a stem, so the
  // preference cannot fire; in project mode it keeps an initiative's parts on
  // one lane in the PNG.
  const { laneCount, continuations } = packLanes(rows, true);
  return {
    months,
    fyBands: fyBands(months),
    quarterBands: quarterBands(months),
    rows,
    laneCount,
    continuations,
    projectCount,
    looseProjects,
  };
}

/**
 * Same-stem rows merged into one bar each, spanning the union of their months.
 *
 * A PURE ROWS-TO-ROWS FOLD that never touches `Project` again — everything it
 * needs is already on the members, which is what {@link RoadmapMember} was
 * extracted for and what makes this testable on a hand-built fixture.
 *
 * A stem with one member is returned UNCHANGED, `kind: 'project'` and all. That
 * keeps the blast radius on the handful of families that are really split: a
 * lone project keeps its full name rather than being relabelled with its own
 * stem, which for "Gateway - Data Visualization" would lose the half that
 * identifies it.
 */
export function foldInitiatives(
  rows: readonly RoadmapRow[],
  months: readonly MonthKey[],
): RoadmapRow[] {
  const byStem = new Map<string, RoadmapRow[]>();
  for (const row of rows) {
    const group = byStem.get(row.stem);
    if (group) group.push(row);
    else byStem.set(row.stem, [row]);
  }

  const merged: RoadmapRow[] = [];
  for (const [stem, group] of byStem) {
    if (group.length === 1) {
      merged.push(group[0]);
      continue;
    }
    const members = group.map((r) => r.members[0]).sort(compareMembers);
    const anchor = members[0];
    const from = Math.min(...members.map((m) => m.startIndex));
    const to = Math.max(...members.map((m) => m.startIndex + m.span - 1));
    const segments = mergedSegmentsFor(members, from, months.slice(from, to + 1));
    const wos: string[] = [];
    for (const s of segments) for (const code of s.wos) if (!wos.includes(code)) wos.push(code);

    merged.push({
      // `projectId` is the anchor's, and stays unique across rows — each project
      // has one stem and each stem one anchor — so React keys and the deep link
      // fallback need no special case. The NAME is not the anchor's; see
      // initiativeLabel for the two ways that goes wrong.
      projectId: anchor.projectId,
      name: initiativeLabel(members.map((m) => m.name)),
      fundingSource: anchor.fundingSource,
      // NO € IS SUMMED. See nameStem: this is the property that keeps the
      // grouping heuristic incapable of moving a figure. Per-member estimates
      // are still on `members` for the tooltip.
      clientEstimate: null,
      state: mergedBarState(members),
      startIndex: from,
      span: to - from + 1,
      segments,
      wos,
      firstMonth: anchor.firstMonth,
      lastMonth: members.reduce((a, b) => (a.lastMonth >= b.lastMonth ? a : b)).lastMonth,
      targetQuarter: anchor.targetQuarter,
      kind: 'initiative',
      stem,
      members,
      mixedFunding: new Set(members.map((m) => m.fundingSource)).size > 1,
      mixedState: new Set(members.map((m) => m.state)).size > 1,
      lane: 0,
    });
  }
  return merged;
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
  // BOTH NUMBERS COME OFF THE MODEL, counted before any merging, and both used
  // to be derived from `model.rows` right here. Two bugs lived in that:
  //
  //   * `rows.length` counts INITIATIVES once bars can merge, so this sentence
  //     would say "1 of 16 projects" over a chart drawn from 23 of them — on the
  //     one view whose job is stating the contract position, and in the PNG.
  //   * `kind !== 'contracted'` now also catches `gap`, a stretch where no
  //     member of an initiative exists at all. A pause is not an uncontracted
  //     quarter, and counting it would inflate the numerator too.
  //
  // `buildRoadmap` computes both from the per-project rows; see RoadmapModel.
  const loose = model.looseProjects;
  if (loose > 0) {
    return [
      { text: 'Contracted through ' },
      { text: lastContracted, strong: true },
      { text: ', but not completely: ' },
      { text: `${loose} of ${model.projectCount}`, strong: true },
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
