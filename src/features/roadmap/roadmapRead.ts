// roadmapRead — everything the Stripi Roadmap says, computed once, beside the
// figures it claims about.
//
// WHY THIS FILE EXISTS AND WHY IT IS NOT roadmapModel.ts. That file is the
// GEOMETRY: which column a month is, where a bar starts, where a bar is cut at
// a quarter boundary, how the PNG's lanes pack. It is ~1030 lines of arithmetic with its
// own test file and nothing about this redesign is a reason to reopen it. What
// the redesign needs is a second, thinner layer: the four hero figures, the
// cover strip, the project-quarter state table, the rail's ask, and every
// sentence on the page. All of that is a READ over `RoadmapModel`, so it lives
// here, the way features/contract splits contractModel.ts from contractHero.ts.
//
// NOTHING IS DERIVED IN A COMPONENT, which is the rule the Cockpit and Contract
// rebuilds both landed under: one model pass means the hero's claim, the
// field's legend, the state table and the rail cannot disagree with each other.
// Four of the sentences below are the same fact at four altitudes, and the only
// way that stays true is that they are four reads of one number.
//
// -----------------------------------------------------------------------
// NO EURO FIGURE APPEARS ON THIS SCREEN, AND THAT IS A DELIBERATE DEPARTURE
// FROM THE MOCKUP
// -----------------------------------------------------------------------
//
// design/mockups/04-roadmap-stripi.html leads with "€639,600 of that work is
// priced and unsigned". The app cannot honestly print that figure:
//
//   * The only € the Roadmap has ever had access to is `Project.clientEstimate`
//     — the figure shared with the client — and index.tsx has refused to print
//     the engine's computed cost here since it was written, because a timeline
//     cannot support an estimate-vs-actual variance read.
//   * `clientEstimate` is nullable and is null for every project on the
//     committed seed, so a money hero would read "€0 priced past the cut-off"
//     over a field showing nine uncovered project-quarters. A generated
//     sentence that is false on the seed is the exact failure mode docs/history/2026-10-stripi-redesign.md
//     lists fourth under "things this work established".
//
// So the hero counts PROJECT-QUARTERS and names a DATE instead. The count is
// the thing this screen can measure; the money lives on /contract, which the
// hero links to. `e2e/money.spec.ts`'s `roadmap: []` pin stays true.

import { monthLabel, monthsBetween, quarterKeyOf, quarterMonths } from '@/engine';
import { cap, countWord, countWordCap, plural } from '@/lib/words';
import type { FundMod } from '@/domain/funding';
import type { MonthKey } from '@/domain/types';
import { HEADER_ROWS } from './roadmapModel';
import type { RoadmapMember, RoadmapModel, RoadmapRow, SegmentKind } from './roadmapModel';

/**
 * The two-letter funding code, which is DESIGN.md's second channel for funding
 * source.
 *
 * HERE AND NOT IN src/domain/funding.ts BECAUSE IT HAS ONE SCREEN. That module
 * exists because six copies of `FUND_MOD` and a hardcoded hex table had drifted
 * apart; adding a seventh map to it for a mark nothing else wears would be the
 * same mistake in the other direction. Both of this view's consumers — the bar
 * label and the canvas exporter — import it from here, so the screen and the
 * slide cannot disagree about what a project is funded from.
 */
export const FUND_CODE: Record<FundMod, string> = {
  core: 'CO',
  growth: 'GR',
  value: 'VA',
  da: 'DA',
};

/**
 * The field grid's row map.
 *
 * `HEADER_ROWS` is the model's — fiscal year, quarter, months — and is not
 * this view's to move. Everything after it is: a marker row the two tags own,
 * ONE ROW PER BAR, and the three rows of the cover strip. Spelled once here
 * rather than as `order + HEADER_ROWS + 2` at six call sites, which is the
 * arrangement that produced a `1 / -1` silently collapsing to a single row
 * last time.
 *
 * THE COLUMNS ARE SPELLED HERE TOO. Column 1 is the name gutter, so month `i`
 * is column `i + 2` — `col(i)`. A bar placed at `i + 1` lands one month early,
 * under the wrong header and a column short of the cut, and nothing throws.
 *
 * IN THE MODEL FILE AND NOT BESIDE THE GRID because it is arithmetic, and
 * because a component module that also exports a helper loses fast refresh —
 * `react-refresh/only-export-components` is a lint error in this repo.
 */
export function rowMap(rowCount: number) {
  const marker = HEADER_ROWS + 1;
  const firstBar = marker + 1;
  const coverCaption = firstBar + rowCount;
  return {
    marker,
    firstBar,
    /** The grid row a bar occupies, by its place in {@link pageOrder}. */
    barRow: (order: number) => firstBar + order,
    coverCaption,
    coverBar: coverCaption + 1,
    coverCount: coverCaption + 2,
    /** Every row, for an overlay that runs the whole height. */
    total: coverCaption + 2,
    /** The grid column month `index` (0-based) sits in: after the gutter. */
    col: (index: number) => index + 2,
  };
}

/** The four states a project-quarter can be in, in the order the table lists them. */
export type QuarterState = 'contracted' | 'pipeline' | 'unpriced' | 'off';

/** One month of the cover strip: how many projects have signed cover, and what else. */
export interface CoverMonth {
  monthKey: MonthKey;
  /** Projects with a Work Order behind this month. */
  signed: number;
  /** Projects here with effort priced and nothing signed. */
  priced: number;
  /** Projects here with no effort priced at all, plus descoped and archived. */
  bare: number;
  /** Every project whose horizon covers this month. */
  total: number;
}

/** One row of the project-quarter state table. */
export interface StateRow {
  state: QuarterState;
  label: string;
  /** One cell per quarter on the axis, in axis order. */
  cells: number[];
  total: number;
  /** Red the figure where it is a shortfall, never where it is merely a count. */
  negative: boolean;
}

/** One line of the rail's ask. */
export interface AskLine {
  label: string;
  value: string;
}

export interface RoadmapRead {
  // ---- the axis, as words -------------------------------------------------
  /** Quarter keys on the axis, chronological. One column each in the table. */
  quarterKeys: string[];
  monthCount: number;

  // ---- the cut ------------------------------------------------------------
  /** Last quarter anything is contracted in, or null. */
  lastContracted: string | null;
  /** Axis quarters after it. Empty when cover reaches the end of the horizon. */
  tail: string[];
  /**
   * The column the red rule is drawn ON — the first month with no cover.
   *
   * `null` when there is nothing to draw: either every quarter is covered, or
   * NO quarter is, in which case a rule hard against the left edge of the field
   * marks a boundary the field does not contain.
   */
  cutIndex: number | null;
  /** 'Cover ends 31 Dec 26' — the tag beside the rule. */
  cutTag: string;
  /** 'Dec 26', the last month with cover. '—' when there is none. */
  coverEndsMonth: string;

  // ---- the counts every sentence on the page is a read of -----------------
  projectCount: number;
  /** Project-quarters drawn, which is what the state table foots to. */
  quarterCount: number;
  /** Of those, how many are on a Work Order. */
  contractedCount: number;
  /** Of those, how many fall after the cut. */
  pastCutCount: number;
  /** Projects with at least one quarter past the cut. */
  projectsPastCut: number;

  // ---- the instruments ----------------------------------------------------
  cover: CoverMonth[];
  /** The tallest column of the cover strip, so the bars can be scaled. */
  coverPeak: number;
  stateRows: StateRow[];
  /** Project-quarters per quarter: the column that every state column foots to. */
  stateFoot: number[];
  stateFootTotal: number;

  // ---- the prose ----------------------------------------------------------
  eyebrow: string;
  headline: string;
  lede: string;
  ctaLabel: string;
  /**
   * The quarter `ctaLabel` names, or null when it names none.
   *
   * Travels WITH the label rather than being re-derived at the call site:
   * Quotations scopes its cards to the selected quarter, so a CTA
   * reading 'Price Q4.26' beside a handler that selects anything else is a
   * button lying about where it goes.
   */
  ctaQuarter: string | null;
  fieldClaim: string;
  fieldNote: string;
  /** Left caption over the cover strip. */
  coverCaption: string;
  /** Right caption, beside the cut. Empty when there is no cut. */
  coverCut: string;
  statesClaim: string;
  statesNote: string;
  statesCap: string;
  railClaim: string;
  railNote: string;
  /**
   * What the rail's table is counting: 'Past Dec 26' when the horizon runs
   * out of cover, 'On this horizon' when it does not.
   */
  askScope: string;
  askLines: AskLine[];
  askFoot: AskLine;
  /** 0..100 for the rail's meter: how much of this scope is covered. */
  askCoveredPct: number;
  /** Project-quarters in the rail's scope that carry no Work Order. */
  askUnsigned: number;
  askCap: string;
}

/** Label for a state row. `off` absorbs descoped and archived; see `stateLabels`. */
const STATE_LABEL: Record<QuarterState, string> = {
  contracted: 'On a Work Order',
  pipeline: 'Priced, not signed',
  unpriced: 'No effort priced',
  off: 'Descoped',
};

/**
 * Which state a drawn project is in, in one quarter.
 *
 * A BAR STATE OUTRANKS A SEGMENT KIND, and that ordering is the whole of this
 * function. `woByQuarter` does not stop existing when a project is descoped, so
 * a descoped project with a signed Q3 would otherwise be counted in BOTH the
 * contracted row and the descoped row and the table would stop footing.
 */
function stateOf(member: RoadmapMember, quarterKey: string): QuarterState | null {
  if (member.state !== 'live') return 'off';
  const kind = kindIn(member, quarterKey);
  if (kind === null) return null;
  // A member's own segments never carry `gap` — segmentsFor emits only the
  // other three — but SegmentKind has four values and a `switch` that forgets
  // one is how the canvas exporter drifted. Named, so the type checks it.
  return kind === 'gap' ? 'unpriced' : kind;
}

/** The segment kind covering a quarter, or null when the member is not there. */
function kindIn(member: RoadmapMember, quarterKey: string): SegmentKind | null {
  const segment = member.segments.find((s) => s.quarterKey === quarterKey);
  return segment ? segment.kind : null;
}

/** Whether a member's bar covers an axis column. */
function covers(member: RoadmapMember, column: number): boolean {
  return column >= member.startIndex && column < member.startIndex + member.span;
}

/** Every project drawn, in both modes: a merged row still carries its members. */
export function drawnMembers(model: RoadmapModel): RoadmapMember[] {
  return model.rows.flatMap((row) => row.members);
}

/**
 * Quarter keys on the axis, in axis order.
 *
 * Off `quarterBands` rather than off `orderedQuarters(months)`: the bands are
 * already the axis's own partition and `assertBandsCover` has checked that they
 * tile it exactly, so a table built from them cannot have a column the field
 * does not draw.
 */
export function axisQuarters(model: RoadmapModel): string[] {
  return model.quarterBands.map((b) => b.key);
}

/** The cover strip: one entry per month on the axis. */
export function coverByMonth(model: RoadmapModel): CoverMonth[] {
  const members = drawnMembers(model);
  return model.months.map((monthKey, column) => {
    const quarterKey = quarterKeyOf(monthKey);
    let signed = 0;
    let priced = 0;
    let bare = 0;
    let total = 0;
    for (const member of members) {
      if (!covers(member, column)) continue;
      total += 1;
      const state = stateOf(member, quarterKey);
      if (state === 'contracted') signed += 1;
      else if (state === 'pipeline') priced += 1;
      else bare += 1;
    }
    return { monthKey, signed, priced, bare, total };
  });
}

/**
 * The project-quarter state table.
 *
 * EVERY COLUMN FOOTS, and the caption says so, which is the discipline the
 * Contract rebuild landed: a reader who can check one arithmetic claim on a
 * screen stops auditing the rest of it. Each project contributes exactly one
 * cell per quarter its bar covers, so the four state rows sum to the number of
 * projects in that quarter — `stateFoot`.
 */
export function stateTable(
  model: RoadmapModel,
  quarterKeys: readonly string[],
): { rows: StateRow[]; foot: number[]; footTotal: number; hasArchived: boolean } {
  const members = drawnMembers(model);
  const order: QuarterState[] = ['contracted', 'pipeline', 'unpriced', 'off'];
  const counts = new Map<QuarterState, number[]>(
    order.map((state) => [state, quarterKeys.map(() => 0)]),
  );
  const foot = quarterKeys.map(() => 0);
  let hasArchived = false;

  quarterKeys.forEach((quarterKey, q) => {
    const months = quarterMonths(quarterKey);
    for (const member of members) {
      // A quarter is "on this bar" when the bar covers any of its axis months.
      // Counting the bar's own segments instead would miss a quarter the axis
      // clips to one or two columns.
      const inBar = months.some((m) => {
        const column = monthsBetween(model.months[0], m);
        return column >= 0 && column < model.months.length && covers(member, column);
      });
      if (!inBar) continue;
      const state = stateOf(member, quarterKey) ?? 'unpriced';
      if (member.state === 'archived') hasArchived = true;
      counts.get(state)![q] += 1;
      foot[q] += 1;
    }
  });

  const rows: StateRow[] = order.map((state) => {
    const cells = counts.get(state)!;
    return {
      state,
      label: state === 'off' && hasArchived ? 'Descoped or archived' : STATE_LABEL[state],
      cells,
      total: cells.reduce((a, b) => a + b, 0),
      // THE SIGN IS THE OTHER CHANNEL, and only two of the four rows are a
      // shortfall. "Priced, not signed" and "No effort priced" are exposure;
      // "On a Work Order" is the good news and "Descoped" is a decision
      // somebody already took.
      negative: state === 'pipeline' || state === 'unpriced',
    };
  });

  return { rows, foot, footTotal: foot.reduce((a, b) => a + b, 0), hasArchived };
}

/**
 * Project-quarters inside a set of quarters, split by state.
 *
 * ONE ACCUMULATION, TWO SCOPES. The hero's "past the cut-off" and the rail's
 * ask are the same count over different quarter sets, and writing the loop
 * twice is how the two came to disagree in the first draft — the rail counted
 * only the tail and drew four zeroes on a seed whose horizon ends inside its
 * cover, beside a table showing two unsigned quarters.
 */
export function countScope(
  model: RoadmapModel,
  quarterKeys: readonly string[],
  scope: ReadonlySet<string>,
): { total: number; byState: Map<QuarterState, number>; projects: Set<string> } {
  const byState = new Map<QuarterState, number>();
  const projects = new Set<string>();
  let total = 0;
  for (const member of drawnMembers(model)) {
    for (const quarterKey of quarterKeys) {
      if (!scope.has(quarterKey)) continue;
      const months = quarterMonths(quarterKey);
      const inBar = months.some((m) => {
        const column = monthsBetween(model.months[0], m);
        return column >= 0 && column < model.months.length && covers(member, column);
      });
      if (!inBar) continue;
      total += 1;
      projects.add(member.projectId);
      const state = stateOf(member, quarterKey) ?? 'unpriced';
      byState.set(state, (byState.get(state) ?? 0) + 1);
    }
  }
  return { total, byState, projects };
}

/** The axis column the cut rule sits on, or null when there is nothing to draw. */
export function cutColumn(model: RoadmapModel, tail: readonly string[]): number | null {
  if (tail.length === 0) return null;
  const first = quarterMonths(tail[0])[0];
  const column = monthsBetween(model.months[0], first);
  // A rule at column 0 marks the left edge of the field, which is not a
  // boundary INSIDE the picture — the whole horizon is uncovered and the
  // headline says so in words instead.
  if (column <= 0 || column >= model.months.length) return null;
  return column;
}

/**
 * Everything the page says, computed once.
 *
 * `model` is the only source of geometry; `lastContracted` and `tail` come from
 * roadmapModel's own exports so the caption at the top of the page and the rule
 * drawn through the field are the same decision.
 */
export function buildRoadmapRead(
  model: RoadmapModel,
  lastContracted: string | null,
  tail: readonly string[],
): RoadmapRead {
  const quarterKeys = axisQuarters(model);
  const monthCount = model.months.length;
  const members = drawnMembers(model);
  const cover = coverByMonth(model);
  const coverPeak = cover.reduce((max, c) => Math.max(max, c.total), 0);
  const { rows: stateRows, foot: stateFoot, footTotal } = stateTable(model, quarterKeys);
  const cutIndex = cutColumn(model, tail);

  const contractedCount = stateRows.find((r) => r.state === 'contracted')!.total;

  // PAST THE CUT, counted once and read four times — the hero's third figure,
  // the headline, the lede and the rail's foot all quote it, and they only
  // cannot disagree because there is one accumulation.
  const past = countScope(model, quarterKeys, new Set(tail));
  const pastCutCount = past.total;
  const projectsPastCut = past.projects.size;
  const pastPriced = past.byState.get('pipeline') ?? 0;
  const pastUnpriced = past.byState.get('unpriced') ?? 0;
  const pastOff = past.byState.get('off') ?? 0;

  const coverEndsMonth =
    lastContracted === null ? '—' : monthLabel(lastMonthWithCover(model, lastContracted));

  /** 'four priced and unsigned and two already descoped', or '' for one state. */
  const pastParts = [
    pastPriced > 0 ? `${countWord(pastPriced)} priced and unsigned` : null,
    pastUnpriced > 0 ? `${countWord(pastUnpriced)} with no figure at all` : null,
    pastOff > 0 ? `${countWord(pastOff)} already descoped` : null,
  ].filter((p): p is string => p !== null);
  const pastBreakdown = pastParts.length > 1 ? listPhrase(pastParts) : '';

  // ---- the prose ----------------------------------------------------------
  //
  // FOUR CASES AND THEY ARE NOT THE SAME FOUR captionParts takes. That function
  // answers "what is the contract position"; these answer "what is this screen
  // asking you to do about it", and the branch that differs is the one where
  // cover reaches the end of the horizon but individual projects still have
  // uncovered quarters inside it.
  const nothingSigned = lastContracted === null || contractedCount === 0;
  const crossing = projectsPastCut;

  // ONE QUARTER IS NOT A RANGE. 'Q3.26 to Q3.26' is the kind of generated
  // phrase that reads as a bug in the generator, which is what docs/history/2026-10-stripi-redesign.md
  // means by generated prose being a correctness surface — it is wrong about
  // the writing rather than about the number, and a reader cannot tell which.
  const span =
    quarterKeys.length === 1
      ? quarterKeys[0]
      : `${quarterKeys[0]} to ${quarterKeys[quarterKeys.length - 1]}`;
  const eyebrow =
    monthCount === 0
      ? 'No horizon yet'
      : `Full horizon · ${span} · ${monthCount} ${plural(monthCount, 'month')}`;

  // AND A SENTENCE DOES NOT MIX A WORD WITH A NUMERAL. `countWord` is for
  // prose and a numeral is for a measurement; 'Two of 8 projects' is both at
  // once, in one noun phrase, which reads as two authors.
  const headline = nothingSigned
    ? 'Nothing on this horizon is on a Work Order.'
    : crossing > 0
      ? crossing === 1
        ? 'One project runs past the last Work Order.'
        : `${countWordCap(crossing)} projects cross the same contract date.`
      : model.looseProjects > 0
        ? `${countWordCap(model.looseProjects)} of ${countWord(model.projectCount)} ${plural(model.projectCount, 'project')} ${plural(model.looseProjects, 'has', 'have')} a quarter with no Work Order.`
        : 'Every project on this horizon is on a Work Order.';

  const lede = nothingSigned
    ? `${countWordCap(model.projectCount)} ${plural(model.projectCount, 'project')} and ${quarterCountPhrase(footTotal)} are drawn below, and not one of them has a Work Order behind it. The field is the horizon; the contract is not on it yet.`
    : crossing > 0
      ? // THE BREAKDOWN LISTS ONLY WHAT IS THERE. "six project-quarters fall
        // past it — 0 priced, 6 with no figure at all" was the first draft,
        // and a zero in a prose list is the sentence reading out an empty
        // bucket. It also collapses when one state accounts for all of them,
        // because "Six … — six with no figure" says the number twice.
        `Cover ends ${coverEndsMonth}. ${cap(quarterCountPhrase(pastCutCount))} fall past it${pastBreakdown ? ` — ${pastBreakdown}` : ''}. One renegotiation, not ${countWord(crossing)}.`
      : model.looseProjects > 0
        ? `Cover reaches ${coverEndsMonth}, the end of this horizon, but not every quarter inside it is signed: ${quarterCountPhrase(footTotal - contractedCount)} are priced or empty. The gaps are inside the picture, not past its right edge.`
        : `All ${quarterCountPhrase(footTotal)} on this horizon sit on a Work Order, through ${coverEndsMonth}. Nothing below needs a signature.`;

  // THE CTA NAMES THE QUARTER IT OPENS, AND `ctaQuarter` IS WHY IT CAN.
  // Quotations renders cards for the SELECTED quarter only, so a link
  // reading 'Price Q4.26' that leaves the picker on Q3.26 lands the reader on
  // Q3.26's cards — a button lying about where it goes. `PageHero.primary`
  // takes `href` and `onClick` together now (it did not when this screen was
  // first written, and the label was the vaguer 'Price the uncovered
  // quarters' until it did), so the view pairs the label with the quarter the
  // label promises and sets the picker on the way out. The two travel as one
  // pair from here precisely so they cannot drift: a label naming Q4.26 beside
  // a handler selecting Q1.27 is the same lie one step further in.
  //
  // AND IT IS NULL WHENEVER THE LABEL NAMES NO QUARTER, including the case a
  // first draft gets wrong: with nothing contracted at all, `lastContracted`
  // is null, so `uncontractedTail` is EVERY quarter on the axis and `crossing`
  // is every project — `tail[0]` is a real quarter and the label is still
  // 'Price the horizon'. Sending the picker somewhere the button did not
  // mention is a smaller lie than the one this replaced, but it is the same
  // lie, and the invariant is what makes the pair checkable: `ctaQuarter` is
  // non-null exactly when `ctaLabel` says its name.
  const ctaQuarter = !nothingSigned && crossing > 0 ? tail[0] : null;
  // 'onward' WHEN THERE IS MORE THAN ONE QUARTER TO PRICE, because the picker
  // lands on the first of them and the reader has to walk the rest. 'Price
  // Q4.26' over a three-quarter tail is true about the destination and wrong
  // about the job.
  const ctaLabel = nothingSigned
    ? 'Price the horizon'
    : ctaQuarter !== null
      ? `Price ${ctaQuarter}${tail.length > 1 ? ' onward' : ''}`
      : 'Open Quotations';

  const fieldClaim =
    cutIndex === null
      ? `${cap(countWord(monthCount))} ${plural(monthCount, 'month')}, and no line to cross`
      : `${cap(countWord(monthCount))} ${plural(monthCount, 'month')}, and the cut-off is one straight line`;

  const fieldNote =
    'The quarter picker does not scope this view. Each row is one initiative, or one project when you switch to Per project.';

  const coverCaption = 'Projects with signed cover, by month';
  const coverCut =
    cutIndex === null || lastContracted === null ? '' : `None after ${coverEndsMonth}`;

  // THREE BRANCHES AND THE MIDDLE ONE IS THE BUG A FIRST DRAFT SHIPS. Keying
  // this claim on `crossing` alone produced "Every quarter on the horizon is
  // accounted for" over a seed with two unsigned project-quarters inside the
  // horizon — true of the right-hand edge and false of the picture. Cover
  // reaching the end of the axis is not the same fact as every quarter in it
  // being signed, and this screen's whole job is to not confuse the two.
  const unsignedInside = footTotal - contractedCount;
  const statesClaim = nothingSigned
    ? 'Every project-quarter on the horizon is unsigned'
    : crossing > 0
      ? `Cover goes to zero in ${monthLabel(model.months[cutIndex ?? 0])}, and stays there`
      : unsignedInside > 0
        ? `${countWordCap(unsignedInside)} project-${plural(unsignedInside, 'quarter')} inside the cover ${plural(unsignedInside, 'has', 'have')} no Work Order`
        : 'Every project-quarter on the horizon is on a Work Order';

  const statesNote = `${cap(quarterCountPhrase(footTotal))} on the horizon in four states. The field says which project stops when; this says by exactly how many.`;

  const statesCap = `The first row is the cover strip under the field, counted by quarter instead of by month. Every column foots: the four states sum to the row beneath them, ${footTotal} project-${plural(footTotal, 'quarter')} in all.`;

  // ---- the rail -----------------------------------------------------------
  //
  // THE ASK IS SCOPED TO THE TAIL WHEN THERE IS ONE AND TO THE WHOLE AXIS WHEN
  // THERE IS NOT, and the header row says which. A rail of four zeroes is what
  // the first version drew on the committed seed — whose horizon ends inside
  // its cover — and a panel of zeroes on a page with two unsigned quarters is
  // the screen looking in the wrong place with a straight face.
  const scoped = tail.length > 0 ? past : countScope(model, quarterKeys, new Set(quarterKeys));
  const askSigned = scoped.byState.get('contracted') ?? 0;
  const askUnsigned = scoped.total - askSigned;
  const askProjects = new Set<string>();
  for (const member of members) {
    for (const quarterKey of tail.length > 0 ? tail : quarterKeys) {
      const state = stateOf(member, quarterKey);
      if (state !== null && state !== 'contracted') askProjects.add(member.projectId);
    }
  }

  const railClaim = nothingSigned
    ? 'There is no contract to extend yet'
    : crossing > 0
      ? `${countWordCap(projectsPastCut)} of ${countWord(model.projectCount)} ${plural(model.projectCount, 'project')} ${plural(projectsPastCut, 'needs', 'need')} cover past ${coverEndsMonth}`
      : askUnsigned > 0
        ? `Cover reaches ${coverEndsMonth}, and ${countWord(askUnsigned)} project-${plural(askUnsigned, 'quarter')} inside it ${plural(askUnsigned, 'is', 'are')} still open`
        : 'Nothing on this horizon is past its cover';

  const woCodes = contractedWorkOrders(model, lastContracted);
  const railNote = nothingSigned
    ? 'No project-quarter on this axis carries a Work Order, so there is nothing here to extend — the first signature is the whole ask.'
    : crossing > 0
      ? `${woCodes.length > 0 ? `${listPhrase(woCodes)} ${plural(woCodes.length, 'runs', 'run')} out at ${coverEndsMonth}. ` : ''}Every quarter to the right of the rule belongs to one of ${countWord(projectsPastCut)} ${plural(projectsPastCut, 'project')}, and the field shows them stopping on the same line.`
      : askUnsigned > 0
        ? `The right-hand edge is covered, so the exposure is inside the picture rather than past it: ${countWord(askUnsigned)} project-${plural(askUnsigned, 'quarter')} the field draws without a Work Order behind ${plural(askUnsigned, 'it', 'them')}.`
        : 'Cover runs to the end of the drawn horizon. The next thing to check is the quarter after it, which this axis does not reach.';

  const askLines: AskLine[] = [
    { label: 'Priced, not signed', value: String(scoped.byState.get('pipeline') ?? 0) },
    { label: 'No effort priced', value: String(scoped.byState.get('unpriced') ?? 0) },
    { label: 'Descoped or archived', value: String(scoped.byState.get('off') ?? 0) },
    { label: 'On a Work Order', value: String(askSigned) },
  ];
  const askFoot = {
    label: 'Projects affected',
    value: `${askProjects.size} of ${model.projectCount}`,
  };
  const askCoveredPct = scoped.total === 0 ? 100 : (askSigned / scoped.total) * 100;
  const askCap =
    askUnsigned === 0
      ? 'Every project-quarter in this scope is on a Work Order. There is no exposure to measure.'
      : askSigned === 0
        ? 'Every project-quarter in this scope is unsigned. The bar is full because nothing is covered, not because everything is.'
        : `${askSigned} of ${scoped.total} project-${plural(scoped.total, 'quarter')} here already ${plural(askSigned, 'carries', 'carry')} a Work Order; the bar is what is left.`;

  return {
    quarterKeys,
    monthCount,
    lastContracted,
    tail: [...tail],
    cutIndex,
    cutTag: lastContracted === null ? '' : `Cover ends ${coverEndsMonth}`,
    coverEndsMonth,
    projectCount: model.projectCount,
    quarterCount: footTotal,
    contractedCount,
    pastCutCount,
    projectsPastCut,
    cover,
    coverPeak,
    stateRows,
    stateFoot,
    stateFootTotal: footTotal,
    eyebrow,
    headline,
    lede,
    ctaLabel,
    ctaQuarter,
    fieldClaim,
    fieldNote,
    coverCaption,
    coverCut,
    statesClaim,
    statesNote,
    statesCap,
    railClaim,
    railNote,
    askLines,
    askScope: tail.length > 0 ? `Past ${coverEndsMonth}` : 'On this horizon',
    askFoot,
    askCoveredPct,
    askUnsigned,
    askCap,
  };
}

/**
 * The last axis month that still has cover.
 *
 * NOT `quarterMonths(lastContracted)[2]`, which is the quarter's own last
 * calendar month and can be a month the axis never draws — the live axis clips
 * its final quarter, so "cover ends Jun 27" on an axis that stops in May is a
 * date the picture does not contain.
 */
function lastMonthWithCover(model: RoadmapModel, lastContracted: string): MonthKey {
  const inQuarter = model.months.filter((m) => quarterKeyOf(m) === lastContracted);
  if (inQuarter.length > 0) return inQuarter[inQuarter.length - 1];
  // The contract runs past the drawn axis. Name the quarter's own end, which is
  // then the honest answer: the boundary is off the right of this picture.
  return quarterMonths(lastContracted)[2];
}

/** Work Order codes contracted in the last covered quarter, in first-seen order. */
export function contractedWorkOrders(model: RoadmapModel, lastContracted: string | null): string[] {
  if (lastContracted === null) return [];
  const codes: string[] = [];
  for (const member of drawnMembers(model)) {
    for (const segment of member.segments) {
      if (segment.quarterKey !== lastContracted) continue;
      for (const code of segment.wos) if (!codes.includes(code)) codes.push(code);
    }
  }
  return codes.sort();
}

/**
 * 'a', 'a and b', 'a, b and c'.
 *
 * NOT src/lib/words.ts's, and docs/history/2026-10-stripi-redesign.md explains why it is not yet: Capacity
 * and Data each hold a copy under a different name, and the shared-words
 * extraction deliberately left the rename across two more directories out. A
 * third private copy is the wrong direction, so this one is the one function
 * and both of this file's list sentences take it — when `listOf`/`listPhrase`
 * land in `words.ts`, this is the call site that deletes.
 */
function listPhrase(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** 'nine project-quarters' — a word up to twelve, then the numeral. */
function quarterCountPhrase(n: number): string {
  return `${countWord(n)} project-${plural(n, 'quarter')}`;
}

/**
 * The readout beside a bar's name: '3 signed · 1 unsigned'.
 *
 * COUNTED OVER MEMBERS, NOT OVER THE BAR'S SEGMENTS, which is the difference
 * merging makes. A merged bar's segments are the UNION's answer per column —
 * two members both contracted in Q4.26 coalesce into one contracted segment —
 * so counting them would say "1 signed" over two signed project-quarters. The
 * members carry their own, and `drawnMembers` is the same source the state
 * table and the cover strip count from, so the three cannot disagree.
 *
 * IT SITS IN THE NAME GUTTER AND NEVER DROPS. It used to be the first thing a
 * narrow bar lost, because the panels below repeat it; the gutter has a fixed
 * measure that does not depend on a bar's width, and it is also the TEXT that
 * says what the bar's pattern means — hatched is "unsigned", a broken run is
 * "not priced" — so a reader never has to decode a pattern alone.
 */
export function rowReadout(row: Pick<RoadmapRow, 'state' | 'members'>): string {
  if (row.state === 'archived') return 'archived';
  if (row.state === 'descoped') return 'descoped';
  let signed = 0;
  let priced = 0;
  let bare = 0;
  for (const member of row.members) {
    for (const quarterKey of new Set(member.segments.map((s) => s.quarterKey))) {
      const state = stateOf(member, quarterKey);
      if (state === 'contracted') signed += 1;
      else if (state === 'pipeline') priced += 1;
      else bare += 1;
    }
  }
  const parts: string[] = [];
  if (signed > 0) parts.push(`${signed} signed`);
  if (priced > 0) parts.push(`${priced} unsigned`);
  if (bare > 0) parts.push(`${bare} not priced`);
  return parts.length === 0 ? 'nothing priced' : parts.join(' · ');
}
