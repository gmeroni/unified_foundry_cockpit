// The Team Capacity view's whole derivation, with no React in it.
//
// WHY A MODEL FILE EXISTS. The headline on this screen is a SENTENCE COMPUTED
// FROM THE DATA — "Nobody on the Q3.26 roster holds Demand Analyst." — and a
// sentence is the one kind of output that is worthless if it is wrong. The
// Cockpit shipped four sentences that were true and wrong before this rule was
// written down; every clause below is a reading of a number that is also on
// the screen, and capacityModel.test.ts pins each one.
//
// THIS SCREEN DOES NOT READ DEMAND, AND THAT IS A DECISION RATHER THAN AN
// OMISSION. design/mockups/02-capacity-stripi.html's lede says the missing
// skill is "0.3 FTE of demand that no one here can absorb" — a true sentence
// about the mockup's invented data and a demand claim, which is the Cockpit's
// subject. Two screens asserting the gap from two model files is exactly how
// two generated sentences come to contradict each other, and the Cockpit
// landed that model an hour before this one. So Capacity states facts about
// the ROSTER: who is on it, how much of them there is, and which skill
// profiles have nobody. What that costs is priced one click away, and the hero
// links there.
//
// Measured against the committed seed while writing: Demand Analyst has zero
// demand in Q3.26 and every skill's gap is 0.00. A headline that called the
// empty skill a shortfall would have been the Cockpit's "true and
// misdirecting" failure reproduced here within the hour.
//
// THE ORPHAN REPORT IS THE CAPABILITY THIS FILE EXISTS FOR.
// `orphanAllocations()` in src/engine/capacity.ts has been written and tested
// and unreached since the day it was added; production twice showed
// "Headcount 0" over 11.75 FTE and it was investigated as data loss both
// times. `orphanReport()` below turns its Allocation[] into the three things a
// reader needs: which cells, which quarter, and whether the quarter they are
// looking at is one of them.

import type { Allocation, Area, ID, MonthKey, Resource, SkillProfile } from '@/domain/types';
import type { WeekKey } from '@/domain/types';
import { WEEK_INDICES, WEEKS_PER_MONTH } from '@/domain/period';
import { monthLabel, quarterKeyOf, weekKey, weekLabel } from '@/engine';
import { formatFte } from '@/lib/format';
import { cap, countWord, plural } from '@/lib/words';

// ---------------------------------------------------------------------------
// Small shared helpers.
//
// `countWord`, `cap` and `plural` WERE DECLARED HERE under a note saying
// "copied rather than imported because views/Cockpit/** is a sibling view and
// not a shared module. When the extraction lands they collapse into one."
// That landed: they are `@/lib/words`, imported at the top, and this file's
// twelve-word list is the one the shared copy took.
//
// `listOf` stays. It is byte-identical to dataModel.ts's `listPhrase` and is
// the obvious second extraction, left out on purpose — the hand-back that
// asked for the first one named three functions, and a rename across two more
// directories is not a pure move.
// ---------------------------------------------------------------------------

/** A list, Oxford-comma-free and readable: 'a', 'a and b', 'a, b and c'. */
function listOf(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Floats that came out of a division are never === each other. */
const EPS = 0.005;
const near = (a: number, b: number): boolean => Math.abs(a - b) < EPS;

const round2 = (n: number): number => Math.round(n * 100) / 100;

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

/** '2026-09' -> 'September'. The grid's own labels stay abbreviated. */
export function monthName(month: MonthKey): string {
  return MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month;
}

// ---------------------------------------------------------------------------
// The shapes
// ---------------------------------------------------------------------------

export interface WeekCell {
  weekKey: WeekKey;
  /** 'W1'..'W4' — the index WITHIN its month, which is what the data model has. */
  label: string;
  monthKey: MonthKey;
  fte: number;
  /** True when the FTE is above one whole person, which the store does not reject. */
  overFull: boolean;
}

export interface PersonMonth {
  monthKey: MonthKey;
  label: string;
  /** The plain average of the month's four weeks. Missing week counts as 0. */
  fte: number;
}

export interface PersonRow {
  id: ID;
  name: string;
  area: Area;
  skillId: ID;
  skillName: string;
  weeks: WeekCell[];
  months: PersonMonth[];
  /** Quarter average — the plain mean of the monthly averages. */
  qAvg: number;
  /** FTE-months this person is UNDER a full 1.0, summed over the quarter. */
  shortBy: number;
  /** FTE-months this person is OVER a full 1.0. The store allows it; see below. */
  overBy: number;
}

export interface AreaSection {
  area: Area;
  people: PersonRow[];
  /** One per week of the quarter, in column order. */
  weekTotals: number[];
  monthTotals: PersonMonth[];
  qAvg: number;
  /** The section head's own reading of its roster. One clause, computed. */
  note: string;
}

export interface SkillRow {
  skillId: ID;
  skillName: string;
  /** People on THIS quarter's roster holding the profile. */
  people: number;
  months: PersonMonth[];
  qAvg: number;
  /**
   * Week cells across the quarter where this skill's total is under its own
   * headcount. Null when nobody holds the skill — there is no week for it to
   * be short of, which is the mockup's em dash and its argument for it.
   */
  weeksShort: number | null;
  unstaffed: boolean;
}

export interface MonthTotal {
  monthKey: MonthKey;
  label: string;
  fte: number;
  /** headcount − fte: how far under a full roster this month runs. */
  underFull: number;
}

/** One orphan week cell, resolved to something a reader can go and look at. */
export interface OrphanCell {
  resourceId: ID;
  /** The person's name, or a stand-in when the Resource row is gone too. */
  name: string;
  quarterKey: string;
  monthKey: MonthKey;
  /** 'Oct 26 W2' — the month is in it because our week labels are 1..4. */
  where: string;
  fte: number;
}

export interface OrphanReport {
  cells: OrphanCell[];
  /** Quarters the orphans fall in, in the order they were met. */
  quarters: string[];
  /** Σ fte over the orphan cells: FTE-weeks sitting in the file and in no total. */
  fteWeeks: number;
  /** How many of them fall in the quarter currently on screen. */
  inSelected: number;
  title: string;
  detail: string;
  /**
   * The sentence that makes the warning actionable rather than frightening,
   * and it is CONDITIONAL. The mockup's banner can say "the quarter below is
   * unaffected" because its orphans are all in Q4.26. That is a reading, not a
   * template: when an orphan falls in the quarter on screen the grid below is
   * missing it, and saying otherwise would be the one lie this banner cannot
   * afford — it is the banner written to stop a reader distrusting the page.
   */
  reassurance: string;
  /** A quarter worth jumping to, or null when they are all on screen already. */
  jumpTo: string | null;
}

export interface CapacityModel {
  quarterKey: string;
  months: MonthKey[];
  /** Every week of the quarter, in column order. */
  weeks: WeekKey[];

  headcount: number;
  skillCount: number;
  /** Editable week cells: headcount × weeks. */
  cellCount: number;

  /** The quarter's staffed supply, FTE per month. */
  qAvg: number;
  /** headcount − qAvg. Twelve people are rarely twelve FTE. */
  underFull: number;

  areas: AreaSection[];
  skills: SkillRow[];
  totals: MonthTotal[];

  /** Skill profiles nobody on this quarter's roster holds. */
  unstaffedSkills: SkillRow[];
  /** People under a full FTE somewhere in the quarter, worst first. */
  partTime: PersonRow[];
  /** Week cells above one whole person. The store saves these; they are counted. */
  overFullCells: { person: PersonRow; cell: WeekCell }[];

  thinnest: MonthTotal | null;
  fullest: MonthTotal | null;
  /** Every month holds the same FTE. */
  flat: boolean;

  /** Nobody is on this quarter's roster. */
  empty: boolean;

  eyebrow: string;
  headline: string;
  lede: string;
  bandClaim: string;
  bandNote: string;
  railTitle: string;
  railDetail: string;
  /** The standing statement under the grids, which says whether the file is clean. */
  pageNote: string;

  orphans: OrphanReport | null;
}

export interface CapacityModelInput {
  quarterKey: string;
  months: MonthKey[];
  /** THIS QUARTER's roster. Never `data.resources` — see index.tsx's header. */
  roster: ReadonlyArray<Resource>;
  skills: ReadonlyArray<SkillProfile>;
  /** Area display order; the DATA decides which sections exist (areaSections.ts). */
  areaOrder: ReadonlyArray<Area>;
  /** `${resourceId}|${weekKey}` -> fte, from indexAllocations. */
  allocIdx: ReadonlyMap<string, number>;
  orphans: OrphanReport | null;
}

// ---------------------------------------------------------------------------
// The orphan report
// ---------------------------------------------------------------------------

/**
 * Turn `orphanAllocations()`'s raw cells into something a reader can act on.
 *
 * Pure, and separate from `buildCapacityModel`, because the question it
 * answers is about the WHOLE FILE and not about the quarter on screen — the
 * entire point of surfacing it here is that the corruption lives somewhere the
 * reader is not looking.
 */
export function orphanReport(
  orphans: ReadonlyArray<Allocation>,
  resources: ReadonlyArray<Resource>,
  selectedQuarter: string,
  availableQuarters: ReadonlyArray<string> = [],
): OrphanReport | null {
  if (orphans.length === 0) return null;

  const nameById = new Map(resources.map((r) => [r.id, r.name]));
  const cells: OrphanCell[] = orphans.map((a) => {
    const monthKey = a.weekKey.slice(0, 7) as MonthKey;
    return {
      resourceId: a.resourceId,
      // A Resource row can be gone while its cells are not: the store deletes a
      // person when their last membership goes, and an import or a half-applied
      // migration is exactly how an allocation outlives one. Saying "a person who
      // is no longer on the engagement" is more use than printing a nanoid.
      name: nameById.get(a.resourceId) ?? 'A person who is no longer on the engagement',
      quarterKey: quarterKeyOf(monthKey),
      monthKey,
      where: `${monthLabel(monthKey)} ${weekLabel(a.weekKey)}`,
      fte: a.fte,
    };
  });

  const quarters: string[] = [];
  for (const c of cells) if (!quarters.includes(c.quarterKey)) quarters.push(c.quarterKey);
  quarters.sort();

  const inSelected = cells.filter((c) => c.quarterKey === selectedQuarter).length;
  const fteWeeks = cells.reduce((s, c) => s + c.fte, 0);
  const n = cells.length;

  // Group by person so the detail reads as sentences rather than as a dump:
  // "Ada Whitfield holds 1 FTE in Oct 26 W1 and 1 in Oct 26 W2".
  const byPerson = new Map<string, OrphanCell[]>();
  for (const c of cells) {
    const bucket = byPerson.get(c.resourceId);
    if (bucket) bucket.push(c);
    else byPerson.set(c.resourceId, [c]);
  }
  const NAMED = 3;
  const people = [...byPerson.values()];
  const clauses = people.slice(0, NAMED).map((group) => {
    const head = group[0];
    const parts = group.map((c, i) =>
      i === 0 ? `${formatFte(c.fte)} FTE in ${c.where}` : `${formatFte(c.fte)} in ${c.where}`,
    );
    return `${head.name} holds ${listOf(parts)}`;
  });
  const rest = people.length - clauses.length;
  const named =
    rest > 0
      ? `${clauses.join('; ')}; and ${countWord(rest)} other ${plural(rest, 'person', 'people')}`
      : clauses.join('; ');

  const where =
    quarters.length === 1
      ? `All ${n === 1 ? 'of it falls' : 'of them fall'} in ${quarters[0]}, where nobody has a roster row`
      : `They fall in ${listOf(quarters)}, where nobody has a roster row`;

  const title = `${cap(countWord(n))} week ${plural(n, 'cell')} ${n === 1 ? 'belongs' : 'belong'} to a roster that does not exist`;

  const weekWord = round2(fteWeeks) === 1 ? 'FTE-week sits' : 'FTE-weeks sit';
  const detail = `${named}. ${where}, so ${formatFte(fteWeeks)} ${weekWord} in the file and in no total anywhere.`;

  // THE RECONCILIATION CLAUSE, AND IT IS COMPUTED. See OrphanReport.reassurance.
  const reassurance =
    inSelected === 0
      ? `${selectedQuarter} below is unaffected and correct — which is exactly why this is easy ` +
        `to miss, and why it has twice been reported as data loss.`
      : // `cap()`, BECAUSE THIS CLAUSE STARTS A SENTENCE and `countWord` does
        // not know that. Rendered against a planted orphan it read "...and in
        // no total anywhere. three of them fall in Q4.26 itself" — a lowercase
        // numeral opening a sentence, in the one banner on this screen whose
        // whole job is to be believed. Found by looking at it, not by a test.
        `${cap(countWord(inSelected))} of ${n === inSelected ? 'them' : `the ${n}`} ${inSelected === 1 ? 'falls' : 'fall'} in ` +
        `${selectedQuarter} itself, so the grids below are missing ${inSelected === 1 ? 'it' : 'them'}: ` +
        `nobody on this roster is who ${inSelected === 1 ? 'that cell belongs' : 'those cells belong'} to.`;

  // Somewhere to go. Only offered when the switcher can actually reach it —
  // a quarter you cannot navigate to is not one whose roster you could repair.
  const reachable = quarters.filter(
    (q) =>
      q !== selectedQuarter && (availableQuarters.length === 0 || availableQuarters.includes(q)),
  );

  return {
    cells,
    quarters,
    fteWeeks,
    inSelected,
    title,
    detail,
    reassurance,
    jumpTo: reachable[0] ?? null,
  };
}

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

export function buildCapacityModel(input: CapacityModelInput): CapacityModel {
  const { quarterKey, months, roster, skills, areaOrder, allocIdx, orphans } = input;

  const weeks: WeekKey[] = months.flatMap((m) => WEEK_INDICES.map((i) => weekKey(m, i)));
  const headcount = roster.length;
  const cellCount = headcount * weeks.length;
  const skillById = new Map(skills.map((s) => [s.id, s]));

  // -- people ---------------------------------------------------------------
  const peopleById = new Map<ID, PersonRow>();
  const people: PersonRow[] = roster.map((r) => {
    const weekCells: WeekCell[] = weeks.map((wk) => {
      const fte = allocIdx.get(`${r.id}|${wk}`) ?? 0;
      return {
        weekKey: wk,
        label: weekLabel(wk),
        monthKey: wk.slice(0, 7) as MonthKey,
        fte,
        overFull: fte > 1,
      };
    });
    const monthCells: PersonMonth[] = months.map((m) => {
      let sum = 0;
      for (const i of WEEK_INDICES) sum += allocIdx.get(`${r.id}|${weekKey(m, i)}`) ?? 0;
      return { monthKey: m, label: monthLabel(m), fte: sum / WEEKS_PER_MONTH };
    });
    const qAvg =
      monthCells.length > 0 ? monthCells.reduce((s, m) => s + m.fte, 0) / monthCells.length : 0;
    // FTE-MONTHS, NOT FTE. A person at 0.5 for three months is 1.5 months of a
    // person missing, and that is the unit the rail's identity below foots in.
    const shortBy = monthCells.reduce((s, m) => s + Math.max(0, 1 - m.fte), 0);
    const overBy = monthCells.reduce((s, m) => s + Math.max(0, m.fte - 1), 0);
    const skill = skillById.get(r.skillProfileId);
    const row: PersonRow = {
      id: r.id,
      name: r.name,
      area: r.area,
      skillId: r.skillProfileId,
      skillName: skill?.name ?? '—',
      weeks: weekCells,
      months: monthCells,
      qAvg,
      shortBy,
      overBy,
    };
    peopleById.set(r.id, row);
    return row;
  });

  // -- areas ----------------------------------------------------------------
  // The DATA decides which sections exist; `areaOrder` only decides the order
  // of the ones it knows about. areaSections.ts carries why at length — as a
  // filter it returned [] for the live store and the page went blank under a
  // Headcount tile still reading 15.
  const present = new Set(people.map((p) => p.area));
  const knownAreas = areaOrder.filter((a) => present.has(a));
  const unknownAreas = [...present].filter((a) => !areaOrder.includes(a)).sort();
  const areaNames = [...knownAreas, ...unknownAreas];

  const areas: AreaSection[] = areaNames.map((area) => {
    const inArea = people.filter((p) => p.area === area);
    // Clustered by skill (in display order), then by the roster's own order, so
    // same-skill people sit together under the grid's skill band.
    inArea.sort((a, b) => {
      const sa = skillById.get(a.skillId)?.order ?? 0;
      const sb = skillById.get(b.skillId)?.order ?? 0;
      if (sa !== sb) return sa - sb;
      return people.indexOf(a) - people.indexOf(b);
    });
    const weekTotals = weeks.map((_, i) => inArea.reduce((s, p) => s + p.weeks[i].fte, 0));
    const monthTotals: PersonMonth[] = months.map((m, i) => ({
      monthKey: m,
      label: monthLabel(m),
      fte: inArea.reduce((s, p) => s + p.months[i].fte, 0),
    }));
    const qAvg =
      monthTotals.length > 0 ? monthTotals.reduce((s, m) => s + m.fte, 0) / monthTotals.length : 0;
    return { area, people: inArea, weekTotals, monthTotals, qAvg, note: areaNote(inArea, qAvg) };
  });

  // -- months ---------------------------------------------------------------
  const totals: MonthTotal[] = months.map((m, i) => {
    const fte = people.reduce((s, p) => s + p.months[i].fte, 0);
    return { monthKey: m, label: monthLabel(m), fte, underFull: headcount - fte };
  });
  const qAvg = totals.length > 0 ? totals.reduce((s, t) => s + t.fte, 0) / totals.length : 0;
  const underFull = headcount - qAvg;

  let thinnest: MonthTotal | null = null;
  let fullest: MonthTotal | null = null;
  for (const t of totals) {
    if (!thinnest || t.fte < thinnest.fte) thinnest = t;
    if (!fullest || t.fte > fullest.fte) fullest = t;
  }
  const flat = thinnest != null && fullest != null && near(thinnest.fte, fullest.fte);

  // -- skills ---------------------------------------------------------------
  const skillRows: SkillRow[] = skills.map((skill) => {
    const holders = people.filter((p) => p.skillId === skill.id);
    const monthTotals: PersonMonth[] = months.map((m, i) => ({
      monthKey: m,
      label: monthLabel(m),
      fte: holders.reduce((s, p) => s + p.months[i].fte, 0),
    }));
    const avg =
      monthTotals.length > 0 ? monthTotals.reduce((s, m) => s + m.fte, 0) / monthTotals.length : 0;
    // A WEEK IS "SHORT" FOR A SKILL WHEN ITS HOLDERS TOGETHER DO NOT ADD UP TO
    // THEIR OWN HEADCOUNT. That is the only threshold available without demand,
    // and it is the one the mockup draws: the column counts weeks, not people.
    const weeksShort =
      holders.length === 0
        ? null
        : weeks.reduce((count, _wk, i) => {
            const got = holders.reduce((s, p) => s + p.weeks[i].fte, 0);
            return got < holders.length - EPS ? count + 1 : count;
          }, 0);
    return {
      skillId: skill.id,
      skillName: skill.name,
      people: holders.length,
      months: monthTotals,
      qAvg: avg,
      weeksShort,
      unstaffed: holders.length === 0,
    };
  });
  const unstaffedSkills = skillRows.filter((s) => s.unstaffed);

  // -- the people who are not whole -----------------------------------------
  const partTime = people.filter((p) => p.shortBy > EPS).sort((a, b) => b.shortBy - a.shortBy);
  const overFullCells = people.flatMap((person) =>
    person.weeks.filter((c) => c.overFull).map((cell) => ({ person, cell })),
  );

  const empty = headcount === 0;

  const facts: Facts = {
    quarterKey,
    headcount,
    skillCount: skills.length,
    cellCount,
    weekCount: weeks.length,
    monthCount: months.length,
    qAvg,
    underFull,
    totals,
    thinnest,
    fullest,
    flat,
    unstaffedSkills,
    partTime,
    overFullCells,
    areas,
    empty,
    hasOrphans: orphans != null,
  };

  return {
    quarterKey,
    months,
    weeks,
    headcount,
    skillCount: skills.length,
    cellCount,
    qAvg,
    underFull,
    areas,
    skills: skillRows,
    totals,
    unstaffedSkills,
    partTime,
    overFullCells,
    thinnest,
    fullest,
    flat,
    empty,
    eyebrow: eyebrowFor(facts),
    headline: headlineFor(facts),
    lede: ledeFor(facts),
    bandClaim: bandClaimFor(facts),
    bandNote: bandNoteFor(facts),
    railTitle: railTitleFor(facts),
    railDetail: railDetailFor(facts),
    pageNote: pageNoteFor(facts),
    orphans,
  };
}

// ---------------------------------------------------------------------------
// The sentences
// ---------------------------------------------------------------------------
//
// EVERY BRANCH IS A CLAIM, INCLUDING THE CLEAN ONE. The temptation on a roster
// with nothing wrong is to fall back to a label — "Team Capacity — Q3.26" — and
// that is the failure DESIGN.md's copy rule names: a headline that describes
// the screen instead of asserting something about it. "Twelve people, twelve
// FTE, every month of Q3.26" is a claim, it is checkable against the footers,
// and it is the most useful thing this screen can say when it is true.

interface Facts {
  quarterKey: string;
  headcount: number;
  skillCount: number;
  cellCount: number;
  weekCount: number;
  monthCount: number;
  qAvg: number;
  underFull: number;
  totals: MonthTotal[];
  thinnest: MonthTotal | null;
  fullest: MonthTotal | null;
  flat: boolean;
  unstaffedSkills: SkillRow[];
  partTime: PersonRow[];
  overFullCells: { person: PersonRow; cell: WeekCell }[];
  areas: AreaSection[];
  empty: boolean;
  hasOrphans: boolean;
}

/** 'Q3 2026 · Jul to Sep · 12 people · 144 editable cells' */
function eyebrowFor(f: Facts): string {
  const [q, yy] = f.quarterKey.replace('Q', '').split('.');
  const first = f.totals[0];
  const last = f.totals[f.totals.length - 1];
  // NOT "W27 to W38", WHICH IS WHAT THE MOCKUP SAYS AND WHAT THIS DATA MODEL
  // DOES NOT HAVE. A week key is `${month}-W${1..4}` — an index within its
  // month, never an ISO week of the year — so there is no W27 anywhere in this
  // app to print. Months are the span this screen actually knows.
  const span = first && last ? `${first.label.slice(0, 3)} to ${last.label.slice(0, 3)}` : '';
  return [
    `Q${q} 20${yy}`,
    span,
    `${f.headcount} ${plural(f.headcount, 'person', 'people')}`,
    `${f.cellCount} editable cells`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function headlineFor(f: Facts): string {
  if (f.empty) return `Nobody is staffed in ${f.quarterKey}.`;

  // THE EMPTY SKILL LEADS, AND THE ARGUMENT IS THAT THE GRID CANNOT SHOW IT.
  // Every other fact on this screen is visible in a cell below — a thin month
  // is four thin cells, a part-timer is a row of 0.5s. A skill profile nobody
  // holds has NO ROW AT ALL, so if the headline does not say it, nothing does.
  // That is why it outranks the larger number underneath it.
  if (f.unstaffedSkills.length === 1) {
    return `Nobody on the ${f.quarterKey} roster holds ${f.unstaffedSkills[0].skillName}.`;
  }
  if (f.unstaffedSkills.length > 1) {
    const n = f.unstaffedSkills.length;
    return n === f.skillCount
      ? `No skill profile has anybody on the ${f.quarterKey} roster.`
      : `${cap(countWord(n))} of ${countWord(f.skillCount)} skills have nobody on the ${f.quarterKey} roster.`;
  }

  if (f.underFull > EPS) {
    return `${cap(countWord(f.headcount))} ${plural(f.headcount, 'person', 'people')} on the ${f.quarterKey} roster ${f.headcount === 1 ? 'is' : 'are'} ${formatFte(f.qAvg)} FTE.`;
  }
  return `${cap(countWord(f.headcount))} ${plural(f.headcount, 'person', 'people')}, ${countWord(f.headcount)} FTE, every month of ${f.quarterKey}.`;
}

/** 'thinnest in July at 11' / ', the same figure every month' */
function thinClause(f: Facts): string {
  if (f.flat || !f.thinnest) return `, the same figure in every month`;
  return `, thinnest in ${monthName(f.thinnest.monthKey)} at ${formatFte(f.thinnest.fte)}`;
}

function rosterClause(f: Facts): string {
  return (
    `The ${countWord(f.headcount)} who are here average ${formatFte(f.qAvg)} FTE a month` +
    `${thinClause(f)}.`
  );
}

function ledeFor(f: Facts): string {
  if (f.empty) {
    return (
      `No weekly capacity exists for ${f.quarterKey} until somebody is on it, so every ` +
      `figure above is an absence rather than a zero. Copy a quarter that already holds a ` +
      `roster, or add people below.`
    );
  }

  if (f.unstaffedSkills.length > 0) {
    const n = f.unstaffedSkills.length;
    const names = listOf(f.unstaffedSkills.map((s) => s.skillName));
    const held = f.skillCount - n;
    // `countWord(0)` IS THE WORD "NO", so "No of nine profiles have somebody"
    // is grammatical and nonsense. The all-empty case gets its own sentence —
    // the same trap cockpitModel.ts records against `projectCount` of zero.
    const head =
      held === 0
        ? `Not one of the ${countWord(f.skillCount)} skill profiles has somebody against it.`
        : `${cap(countWord(held))} of the ${countWord(f.skillCount)} skill profiles have somebody against them.`;
    return (
      `${head} ${names} ${n === 1 ? 'has' : 'have'} nobody, so there is no cell below to ` +
      `raise — ${n === 1 ? 'it is' : 'they are'} a hire or a reshuffle, not an edit. ` +
      `${rosterClause(f)}`
    );
  }

  if (f.underFull > EPS) {
    const k = f.partTime.length;
    return (
      // `plural` AND NOT THE WORD, because the headline directly above this
      // one already says "One person" via the same helper — so a one-person
      // roster under full time read "One people is not one FTE" beneath it,
      // two sentences out of one model pass disagreeing about the same noun.
      `${cap(countWord(f.headcount))} ${plural(f.headcount, 'person', 'people')} is not ${countWord(f.headcount)} FTE: ${countWord(k)} ` +
      `of them ${k === 1 ? 'is' : 'are'} under full time somewhere in the quarter, which costs ` +
      `${formatFte(f.underFull)} FTE a month. ${rosterClause(f)}`
    );
  }

  return (
    `Every one of the ${f.cellCount} week cells reads a full FTE, so the headcount and the ` +
    `supply are the same number in all ${countWord(f.monthCount)} months. Nothing on this ` +
    `screen needs a decision; it needs checking against what the quarter demands.`
  );
}

function bandClaimFor(f: Facts): string {
  if (f.empty) return `There is no roster to read yet.`;
  if (f.flat || !f.thinnest || !f.fullest) {
    return `Every month of ${f.quarterKey} holds the same ${formatFte(f.qAvg)} FTE.`;
  }
  const others = f.totals.filter((t) => t.monthKey !== f.thinnest!.monthKey);
  // "than the rest of the quarter" ASSERTS THE OTHERS ARE LEVEL, so it is only
  // used when they measure level. Otherwise the fullest month is named, which
  // is the same reading and does not claim anything about the middle one.
  const othersLevel = others.length > 0 && others.every((t) => near(t.fte, others[0].fte));
  const diff = formatFte(f.fullest.fte - f.thinnest.fte);
  return othersLevel
    ? `${monthName(f.thinnest.monthKey)} is ${diff} FTE thinner than the rest of the quarter.`
    : `${monthName(f.thinnest.monthKey)} is ${diff} FTE thinner than ${monthName(f.fullest.monthKey)}.`;
}

/** 'Karin Oyelaran at 0.5, Ada Whitfield at 0.75 and Farid Lindqvist at 0.75' */
function contributorsIn(
  f: Facts,
  month: MonthTotal,
): { text: string; count: number; whole: boolean } {
  const i = f.totals.indexOf(month);
  const under = f.areas
    .flatMap((a) => a.people)
    .map((p) => ({ p, fte: p.months[i]?.fte ?? 0 }))
    .filter((x) => x.fte < 1 - EPS)
    .sort((a, b) => a.fte - b.fte);
  // "THAT WHOLE 1 FTE IS THREE PEOPLE" IS AN IDENTITY AND IT HAS A SECOND
  // TERM. headcount − supply equals Σ(1 − fte) over the people UNDER a full
  // week minus Σ(fte − 1) over the people OVER one, and the store clamps at
  // zero but not at one — so somebody at 1.4 makes the short list add up to
  // more than the month is missing. The word "whole" is withheld when it does.
  const over = f.areas
    .flatMap((a) => a.people)
    .reduce((s, p) => s + Math.max(0, (p.months[i]?.fte ?? 0) - 1), 0);
  const NAMED = 3;
  const named = under.slice(0, NAMED).map((x) => `${x.p.name} at ${formatFte(x.fte)}`);
  const rest = under.length - named.length;
  return {
    count: under.length,
    whole: over <= EPS,
    text: rest > 0 ? `${listOf(named)} and ${countWord(rest)} more` : listOf(named),
  };
}

function footsClause(f: Facts): string {
  return (
    `Every month column foots to total supply, and the ${countWord(f.monthCount)} months ` +
    `average to ${formatFte(f.qAvg)}.`
  );
}

function bandNoteFor(f: Facts): string {
  if (f.empty) {
    return (
      `The skill roll-up below is every profile the engagement has configured, each one at ` +
      `zero because nobody is staffed — not because nobody is needed. ${footsClause(f)}`
    );
  }
  if (f.flat || !f.thinnest || f.thinnest.underFull <= EPS) {
    const k = f.partTime.length;
    const who =
      k === 0
        ? `No month differs from another and no week cell is under a full FTE.`
        : `No month differs from another; ${countWord(k)} ${plural(k, 'person', 'people')} ${k === 1 ? 'runs' : 'run'} under full time in all of them.`;
    return `${who} ${footsClause(f)}`;
  }
  const { text, count, whole } = contributorsIn(f, f.thinnest);
  const owner = whole
    ? `and that whole ${formatFte(f.thinnest.underFull)} FTE is ${countWord(count)} ${plural(count, 'person', 'people')}`
    : `with ${countWord(count)} ${plural(count, 'person', 'people')} under a full week and somebody over one`;
  return (
    `${monthName(f.thinnest.monthKey)} is ${countWord(f.headcount)} minus ${formatFte(f.thinnest.fte)}, ` +
    `${owner}: ${text}. ${footsClause(f)}`
  );
}

function railTitleFor(f: Facts): string {
  if (f.empty) return `Nothing to rank until somebody is on the roster`;
  const k = f.partTime.length;
  if (k === 0) return `Every person is full time, every week`;
  return `${cap(countWord(k))} of ${countWord(f.headcount)} ${k === 1 ? 'is' : 'are'} not full time this quarter`;
}

function railDetailFor(f: Facts): string {
  if (f.empty) {
    return `Add someone below, or copy a quarter that already has a roster, and this ranks who is thin.`;
  }
  const k = f.partTime.length;
  if (k === 0) {
    return (
      `All ${f.cellCount} week cells read a full FTE, so the roster is ` +
      `${countWord(f.headcount)} FTE in every month of the quarter.`
    );
  }
  const shortFteMonths = f.partTime.reduce((s, p) => s + p.shortBy, 0);
  const overFteMonths = f.overFullCells.length > 0 ? sumOver(f) : 0;
  const ranked = `Ranked by how much of a full quarter each one is missing.`;
  // THE IDENTITY IS ONLY WHOLE WHEN NOBODY IS BOOKED ABOVE 1 FTE. headcount x
  // months - total supply equals (FTE-months short) MINUS (FTE-months over),
  // and the store clamps at zero but not at one, so the second term is real
  // and reachable. Claiming the short side is "the whole of the difference"
  // while somebody sits at 1.4 would be a sentence contradicting the footer
  // two inches below it.
  if (overFteMonths > EPS) {
    return (
      `${ranked} Together they are ${formatFte(shortFteMonths)} FTE-months short, against ` +
      `${formatFte(overFteMonths)} FTE-months of somebody booked above a full week — which is ` +
      `its own problem, and is counted in the totals below.`
    );
  }
  return (
    `${ranked} Together they are ${formatFte(shortFteMonths)} FTE-months, which is the whole of ` +
    `the difference between ${countWord(f.headcount)} people and ${formatFte(f.qAvg)} FTE.`
  );
}

function sumOver(f: Facts): number {
  const seen = new Set<string>();
  let total = 0;
  for (const { person } of f.overFullCells) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    total += person.overBy;
  }
  return total;
}

/**
 * The standing statement under the grids.
 *
 * ITS SECOND SENTENCE IS THE ORPHAN CHECK REPORTING A CLEAN RESULT, and it is
 * here rather than in a banner on purpose: a banner is a condition that is
 * still true (see ui/Banner.tsx), so "there is no corruption" cannot be one —
 * it would be chrome that cries wolf in reverse. But a check nobody can see
 * running is indistinguishable from a check nobody wired up, which is what
 * `orphanAllocations()` has been for its whole life. One clause, always on.
 */
function pageNoteFor(f: Facts): string {
  const head =
    f.cellCount > 0
      ? `${f.cellCount} cells you can type in; every other figure in both the grids and the ` +
        `roll-up above is worked out from them.`
      : `There are no cells to type in until somebody is on this quarter's roster.`;
  const orphan = f.hasOrphans
    ? `The banner at the top of this page is the file disagreeing with itself — read it before ` +
      `you trust a total anywhere in the app.`
    : `Every week cell in the file belongs to a roster row, so nothing is being counted in silence.`;
  return `${head} ${orphan}`;
}

/** The section head's own clause: '3 people · 2.92 FTE' is beside it, so this adds a reading. */
function areaNote(people: PersonRow[], qAvg: number): string {
  if (people.length === 0) return 'Nobody on this area';
  const thin = people.filter((p) => p.shortBy > EPS);
  if (thin.length === 0) return 'Every week a full FTE';
  const whole = people.length;
  return (
    `${countWord(thin.length)} of ${countWord(whole)} under full time · ` +
    `${formatFte(whole - qAvg)} FTE a month short of ${countWord(whole)}`
  );
}
