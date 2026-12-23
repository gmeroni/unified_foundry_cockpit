// Quotations — every figure and every sentence this screen renders, in
// one pass.
//
// NOTHING IS DERIVED IN A COMPONENT, for the reason features/contract/index.tsx
// and features/team/gap/index.tsx both give: one model pass means the hero's claim,
// the band's ledger, the rail's ranking and the heatmap's caption cannot
// disagree with each other. The view this replaces derived in eight places and
// two of them had already drifted — the header said "N of M" over the
// in-quarter list while the drawer underneath summed a different set.
//
// TWO BASES, AND NAMING THEM IS THE REBUILD — the same finding Contract landed.
// The app holds a client ESTIMATE (a number a human types, the thing this page
// exists to produce) and an internal FTE × rate COST (what the engine computes
// from the grids on the cards). The old band called the second one "Actual",
// beside "Estimate" and "Variance", which reads as plan-vs-outcome and is not
// what either number is. On the committed seed every clientEstimate is null, so
// that band rendered "Estimate €0 · Actual €618,480 · Variance -€618,480" and
// looked like a catastrophic overrun. It is not an overrun. It is a quarter
// nobody has quoted yet, and the model says so in those words.
//
// THE WORK-ORDER SPLIT IS ON THE COST BASIS, AND IT HAS TO BE. The estimate is
// a single manual total per project, prorated across quarters for display; the
// Work Order is recorded per project-QUARTER (`woByQuarter`). Splitting a
// prorated figure by a per-quarter key gives a number with no referent. The
// cost is already attributed per cell, by exactly the key this model reads —
// engine/cost.ts's `attribute()` routes on `project.woByQuarter[quarter]`, and
// `woFor()` reads the same field — so bucketing `projectCostByQuarter` by
// `woFor` reproduces the engine's own split. Verified against the oracle: on
// the seed it gives 523,480 / 95,000, which are `contractedValue` and
// `pipelineValue`.
//
// GENERATED PROSE IS A CORRECTNESS SURFACE. Five views in a row shipped a
// sentence that was true and wrong. Every claim below is computed beside the
// figure it claims about and pinned WHOLE in demandModel.test.ts — not by
// substring, because a substring pin is how "€0 ahead of contract" passed.

import type { MonthKey, Project, SkillProfile } from '@/domain/types';
import type { CostBreakdown, SkillMonthCell } from '@/engine';
import { monthLabel } from '@/engine';
import { averageOverMonths, indexFteBySkillMonth, skillMonthKey } from '@/engine/rollup';
import { projectEstimateSplit, woFor } from '@/derive/project';
import { formatFte, formatMoney, formatSignedMoney } from '@/lib/format';
import { cap, countWord, countWordCap, plural } from '@/lib/words';

/**
 * How many skills the rail ranks.
 *
 * FIVE, AND THE NUMBER IS A MEASUREMENT RATHER THAN A PREFERENCE. A rail is a
 * STICKY box, and a sticky box taller than the viewport cannot show its own
 * footer — the note and the CTA are then unreachable at every scroll position,
 * which is worse than not being sticky. Measured at 1920×1080 against the
 * seed: six rows at 126px each made the rail 1113px, 33px taller than the
 * viewport. Five rows without the per-row sparkline bring it to the figure in
 * DemandRail.tsx's header, which fits with room.
 */
export const RAIL_ROWS = 5;

/** How many unsigned projects the hero's note is willing to name. */
const NAMED_UNSIGNED = 1;

export interface DemandModelInput {
  quarterKey: string;
  /** The selected quarter's months, in order. */
  months: MonthKey[];
  /** Every project in the store, archived included. The "of M" denominator. */
  liveProjects: ReadonlyArray<Project>;
  /**
   * The projects the list is showing, IN THE VIEW'S FOLD ORDER.
   *
   * The order is load-bearing and not cosmetic: this model folds `estimate +=`
   * and `cost +=` over it, float addition is not associative, and the sign of
   * `variance` picks a colour class. The view keeps `visibleProjects` sorted
   * newest-first for exactly that reason and applies the user's sort downstream.
   */
  visibleProjects: ReadonlyArray<Project>;
  cost: CostBreakdown;
  /** Skill × month demand for `months`, already scoped to `visibleProjects`. */
  demandCells: ReadonlyArray<SkillMonthCell>;
  /** Every skill profile, in display order. */
  skills: ReadonlyArray<SkillProfile>;
  /** A search box with something in it. */
  searching: boolean;
  /** The Show dropdown is on something narrower than "All projects". */
  filtered: boolean;
  /**
   * The quarter to send the reader to when the page is empty and the search
   * matched something outside it, and the project that justifies the offer.
   *
   * IT IS AN INPUT AND NOT A DERIVATION, because the view owns the one list
   * this model deliberately never sees — the out-of-quarter matches. Nothing
   * may render them (quarterScopeEscape.test.tsx pins their absence); they
   * exist only to aim the empty state. Passing the conclusion rather than the
   * list is what keeps that true by construction.
   */
  elsewhereJump: { name: string; quarter: string; others: number } | null;
}

export interface UnsignedProject {
  id: string;
  name: string;
  /** Internal cost in the selected quarter with no Work Order behind it. */
  amount: number;
  /** That amount as a fraction of everything unsigned, 0..1. */
  share: number;
}

export interface DemandSkillRow {
  skillId: string;
  skillName: string;
  /** The quarter's average monthly FTE this skill is asked for. */
  avg: number;
  /** `avg` as a fraction of the busiest skill's, 0..1. */
  share: number;
  /** Per month, in `months` order. */
  byMonth: number[];
}

export interface DemandModel {
  quarterKey: string;
  months: MonthKey[];

  // ---- counts
  /** Projects on the page right now. */
  inView: number;
  /** Projects still in the plan — the "of M" denominator. */
  liveCount: number;
  /** Of `inView`, how many carry a client estimate. */
  priced: number;
  /** Distinct Work Orders carrying cost this quarter, across the page. */
  workOrders: number;

  // ---- money, both bases
  /** Σ prorated client estimate landing in this quarter, across the page. */
  estimate: number;
  /** Σ internal FTE × rate cost landing in this quarter, across the page. */
  costTotal: number;
  /** Of `costTotal`, the part on a Work Order. */
  onWorkOrder: number;
  /** Of `costTotal`, the part on none. */
  unsigned: number;
  /** `onWorkOrder / costTotal`, 0..1, and 0 when there is no cost. */
  coveredShare: number;
  /** `unsigned / costTotal`, 0..1, and 0 when there is no cost. */
  unsignedShare: number;
  /** `estimate - costTotal`. Negative means the work costs more than quoted. */
  variance: number;
  /** Everything unsigned, worst first. */
  unsignedProjects: UnsignedProject[];

  // ---- demand
  /** Average monthly team demand across the quarter, in FTE. */
  demandAvg: number;
  /** Every skill with demand, heaviest first. */
  demandRows: DemandSkillRow[];
  /** Skills with no demand at all this quarter. */
  idleSkills: number;
  /**
   * The busiest single skill-month, for the ramp's caption. `unique` is false
   * when another cell ties it — see the caption, which then declines to name
   * a month a reader would find two of.
   *
   * `sameSkill` SEPARATES THE TWO KINDS OF TIE, because they need different
   * sentences. Two months of ONE skill lets the caption keep the skill and
   * drop the month. Two DIFFERENT skills at the same figure makes any
   * sentence naming one of them false about that one and silent about the
   * other, so there the caption keeps only the figure.
   */
  hottest: {
    skillName: string;
    monthKey: MonthKey;
    fte: number;
    unique: boolean;
    sameSkill: boolean;
    skillCount: number;
  } | null;

  // ---- prose. Every one of these is pinned whole.
  eyebrow: string;
  headline: string;
  lede: string;
  ctaLabel: string;
  /** The claim over the two-basis ledger. */
  splitClaim: string;
  splitNote: string;
  /** The footing sentence under the ledger. Quotes its own arithmetic. */
  splitCap: string;
  /** The label above the card list, and the line under it. */
  listNote: string;
  railTitle: string;
  railP: string;
  railNote: string;
  railCta: string;
  heatNote: string;
  heatCap: string;
  /** The heatmap table's accessible name. A name, not the method. */
  heatTableName: string;
  /** The empty state, when `inView` is 0. Both are pinned verbatim. */
  emptyTitle: string;
  emptyHint: string;
  /** The quarter the empty state offers to jump to, or null. */
  jumpQuarter: string | null;
  /** The two controls that narrow the page, carried through for the empty state. */
  searching: boolean;
  filtered: boolean;
}

/** A part of a whole as 0..1, and 0 when the whole is zero or negative. */
const shareOf = (part: number, whole: number): number => (whole > 0 ? part / whole : 0);

/** A 0..1 share as a whole percent. */
const pct = (ratio: number): number => Math.round(ratio * 100);

/** 'Jul 26 to Sep 26', or 'Jul 26' when a quarter has been trimmed to one. */
function monthSpan(months: ReadonlyArray<MonthKey>): string {
  if (months.length === 0) return 'no months';
  if (months.length === 1) return monthLabel(months[0]);
  return `${monthLabel(months[0])} to ${monthLabel(months[months.length - 1])}`;
}

/**
 * The list of names, Oxford-comma'd, capped at `max` with "and N more".
 * `listOf`/`listPhrase` in Capacity and Data are the same function; docs/history/2026-10-stripi-redesign.md
 * has them queued for src/lib/words.ts and this is deliberately not a third
 * copy — it caps, which neither of those does, because an unsigned list on this
 * screen can run to every project on the page.
 */
function namedList(names: ReadonlyArray<string>, max: number): string {
  if (names.length === 0) return '';
  const head = names.slice(0, max);
  const rest = names.length - head.length;
  const joined =
    head.length === 1 ? head[0] : `${head.slice(0, -1).join(', ')} and ${head[head.length - 1]}`;
  if (rest === 0) return joined;
  return `${joined} and ${countWord(rest)} ${plural(rest, 'other')}`;
}

export function buildDemandModel(input: DemandModelInput): DemandModel {
  const {
    quarterKey,
    months,
    liveProjects,
    visibleProjects,
    cost,
    demandCells,
    skills,
    searching,
    filtered,
    elsewhereJump,
  } = input;
  const scoped = searching || filtered;

  // ---- money ------------------------------------------------------------
  //
  // ONE FOLD, IN THE CALLER'S ORDER. See DemandModelInput.visibleProjects.
  let estimate = 0;
  let costTotal = 0;
  let onWorkOrder = 0;
  let priced = 0;
  const woCodes = new Set<string>();
  const unsignedRaw: { id: string; name: string; amount: number }[] = [];

  for (const project of visibleProjects) {
    const inQuarter = cost.projectCostByQuarter.get(project.id)?.get(quarterKey) ?? 0;
    costTotal += inQuarter;

    const wo = woFor(project, quarterKey);
    if (wo !== null) {
      onWorkOrder += inQuarter;
      // A Work Order only counts as carrying this quarter if it carries MONEY
      // in it. A project assigned to a WO with every cell at zero is a form
      // somebody half-filled, and counting it would make the eyebrow claim a
      // Work Order the ledger below shows nothing for.
      if (inQuarter > 0) woCodes.add(wo);
    } else if (inQuarter > 0) {
      unsignedRaw.push({ id: project.id, name: project.name, amount: inQuarter });
    }

    if (project.clientEstimate != null) {
      priced += 1;
      estimate += projectEstimateSplit(project, cost).estimateByQuarter.get(quarterKey) ?? 0;
    }
  }

  const unsigned = costTotal - onWorkOrder;
  const coveredShare = shareOf(onWorkOrder, costTotal);
  const unsignedShare = shareOf(unsigned, costTotal);
  const variance = estimate - costTotal;

  const unsignedProjects: UnsignedProject[] = unsignedRaw
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
    .map((p) => ({ ...p, share: shareOf(p.amount, unsigned) }));

  // ---- demand -----------------------------------------------------------
  const byKey = indexFteBySkillMonth(demandCells);
  const allRows: DemandSkillRow[] = skills.map((skill) => ({
    skillId: skill.id,
    skillName: skill.name,
    avg: averageOverMonths(months, (m) => byKey.get(skillMonthKey(skill.id, m)) ?? 0),
    share: 0,
    byMonth: months.map((m) => byKey.get(skillMonthKey(skill.id, m)) ?? 0),
  }));
  const peak = allRows.reduce((m, r) => (r.avg > m ? r.avg : m), 0);
  const demandRows = allRows
    .filter((r) => r.avg > 0)
    .sort((a, b) => b.avg - a.avg || a.skillName.localeCompare(b.skillName))
    .map((r) => ({ ...r, share: shareOf(r.avg, peak) }));
  const idleSkills = skills.length - demandRows.length;
  const demandAvg = demandRows.reduce((s, r) => s + r.avg, 0);

  // The busiest single skill-month, which is what the sequential ramp is
  // normalised against — so the caption can name it rather than asking the
  // reader to find the darkest cell and trust it.
  let hotName = '';
  let hotMonth: MonthKey | null = null;
  let hotFte = 0;
  // TIES ARE COUNTED, NOT RESOLVED BY ITERATION ORDER. Measured on the seed:
  // Platform Engineer is 4.3 in BOTH Jul and Sep, so "the busiest cell is
  // Platform Engineer in Jul 26" sends a reader looking for one dark cell and
  // shows them two. The caption names the month only when the month is the
  // answer; otherwise it names the skill and the figure, which are.
  let hotTies = 0;
  // AND WHOSE ROWS THEY ARE, which is a different fact from how many. The
  // count alone let the caption say "Platform Engineer, at 4.3 FTE in more
  // than one month" when the second 4.3 was Data Engineer's — false about the
  // skill it named and silent about the one it did not. The comment above
  // reasoned only about two months of ONE skill, which is why the other tie
  // read as handled.
  let hotSkills = new Set<string>();
  for (const row of allRows) {
    for (let i = 0; i < row.byMonth.length; i++) {
      if (row.byMonth[i] > hotFte) {
        hotFte = row.byMonth[i];
        hotName = row.skillName;
        hotMonth = months[i];
        hotTies = 1;
        hotSkills = new Set([row.skillName]);
      } else if (hotFte > 0 && row.byMonth[i] === hotFte) {
        hotTies += 1;
        hotSkills.add(row.skillName);
      }
    }
  }
  const hottest =
    hotMonth === null
      ? null
      : {
          skillName: hotName,
          monthKey: hotMonth,
          fte: hotFte,
          unique: hotTies === 1,
          sameSkill: hotSkills.size === 1,
          skillCount: hotSkills.size,
        };

  const inView = visibleProjects.length;
  const liveCount = liveProjects.length;

  // ---- prose ------------------------------------------------------------
  // `in view` vs the quarter key, and NOT "in the quarter" — the clause it
  // lands in already ends "to run this quarter", and rendered, that read
  // "Eight projects in the quarter cost €618,480 to run this quarter".
  const scopeWord = scoped ? 'in view' : `in ${quarterKey}`;
  const projectsPhrase = `${countWord(inView)} ${plural(inView, 'project')}`;

  // NO LEADING QUARTER KEY: the scope switch that opens the hero's eyebrow row
  // says "Q3 2026", and this sentence is read straight after it.
  const eyebrow =
    `${inView} ${plural(inView, 'project')}` +
    (woCodes.size > 0 ? ` · ${woCodes.size} ${plural(woCodes.size, 'work order')}` : '');

  const demandSentence =
    demandAvg > 0
      ? `These estimates ask ${formatFte(demandAvg)} FTE a month of the team.`
      : 'Nothing here asks anything of the team yet.';

  const headline = ((): string => {
    if (inView === 0) {
      return scoped
        ? `Nothing in ${quarterKey} matches what you asked for`
        : `No project has effort in ${quarterKey}`;
    }
    // THE SEED'S BRANCH, AND THE ONE THAT MATTERS MOST. A page whose whole job
    // is the client estimate, with no client estimate on it, should say that
    // first — not report a variance that is simply the cost restated.
    if (priced === 0) {
      return `No project in ${quarterKey} carries a client estimate`;
    }
    if (unsigned <= 0) {
      return `Every euro of ${quarterKey} work sits on a Work Order`;
    }
    if (unsignedProjects.length === NAMED_UNSIGNED) {
      return `${unsignedProjects[0].name} is doing all of the unsigned work`;
    }
    return `${countWordCap(unsignedProjects.length)} projects run ${formatMoney(unsigned)} with no Work Order behind them`;
  })();

  const lede = ((): string => {
    if (inView === 0) {
      return scoped
        ? `The quarter is scoped to ${quarterKey} and the filter narrows it further. ${liveCount === 0 ? 'There is nothing in the plan yet.' : `${countWordCap(liveCount)} ${plural(liveCount, 'project')} ${liveCount === 1 ? 'is' : 'are'} still in the plan.`}`
        : `Every project's effort sits in another quarter. Switch quarters at the top of the page, or add one here and price it against ${quarterKey}.`;
    }
    const costClause =
      unsigned > 0
        ? `${cap(projectsPhrase)} ${scopeWord} cost ${formatMoney(costTotal)} to run — ${formatMoney(onWorkOrder)} of it on a Work Order, ${formatMoney(unsigned)} on none.`
        : `${cap(projectsPhrase)} ${scopeWord} cost ${formatMoney(costTotal)} to run, every euro of it on a Work Order.`;
    if (priced === 0) {
      return `${costClause} Not one of them carries a client estimate yet, so the variance below is the cost restated rather than an overrun. ${demandSentence}`;
    }
    const quoted = `${priced} of ${inView} ${plural(priced, 'is', 'are')} quoted, at ${formatMoney(estimate)} against ${formatMoney(costTotal)} of cost — ${formatSignedMoney(variance)}.`;
    return `${costClause} ${quoted} ${demandSentence}`;
  })();

  // NAMES THE PROJECT WHEN THERE IS EXACTLY ONE TO NAME, which is the whole
  // value of a computed CTA: "Put Girder Refresh on a Work Order" is an
  // instruction and "Open the contract" is a door. Two or more and naming one
  // of them would be arbitrary, so it goes back to being a door.
  const ctaLabel =
    unsignedProjects.length === 1
      ? `Put ${unsignedProjects[0].name} on a Work Order`
      : 'Open the contract';

  // ---- the band ----------------------------------------------------------
  const splitClaim = ((): string => {
    if (inView === 0) return `Nothing lands in ${quarterKey} to total`;
    if (priced === 0) return `Nothing is quoted against ${formatMoney(costTotal)} of work`;
    if (variance === 0) return `Estimate and cost meet exactly in ${quarterKey}`;
    return variance > 0
      ? `Estimate runs ${formatMoney(variance)} ahead of cost`
      : `Cost runs ${formatMoney(-variance)} ahead of estimate`;
  })();

  const splitNote =
    'Estimate is the number a human types and the client sees. Cost is FTE × rate, computed from the role grids on the cards below. They measure the same quarter and they are not the same number — this page is where the first one gets written.' +
    (scoped
      ? ' Both are totalled across the projects the filter leaves on the page, not across the quarter.'
      : '');

  const splitCap = ((): string => {
    if (inView === 0) return 'No project lands in this quarter, so every row above is zero.';
    const identity = `${formatMoney(onWorkOrder)} on a Work Order + ${formatMoney(unsigned)} on none = ${formatMoney(costTotal)} of cost.`;
    const varianceLine = `${formatMoney(estimate)} of estimate − ${formatMoney(costTotal)} of cost = ${formatSignedMoney(variance)}.`;
    return priced === inView
      ? `${identity} ${varianceLine} Every project on the page is quoted.`
      : `${identity} ${varianceLine} ${priced === 0 ? 'No project on the page is quoted' : `${priced} of ${inView} ${plural(priced, 'is', 'are')} quoted`}, so the estimate column counts ${priced === 0 ? 'nothing' : `${priced} of ${inView} ${plural(inView, 'project')}`} and the cost column counts all of them.`;
  })();

  // ---- the list ----------------------------------------------------------
  const listNote = ((): string => {
    const scopeLine = `Scoped to ${quarterKey} (${monthSpan(months)}), the quarter chosen at the top of the page. Search reaches every quarter and offers the jump when a match lives outside this one.`;
    return inView === liveCount
      ? `All ${liveCount} ${plural(liveCount, 'project')} in the plan have effort here. ${scopeLine}`
      : `${inView} of ${liveCount} ${plural(liveCount, 'project')} in the plan. ${scopeLine}`;
  })();

  // ---- the rail ----------------------------------------------------------
  const railRows = demandRows.slice(0, RAIL_ROWS);
  const railShare = shareOf(
    railRows.reduce((s, r) => s + r.avg, 0),
    demandAvg,
  );

  const railTitle = ((): string => {
    if (demandRows.length === 0) return `${quarterKey} asks nothing of the team yet`;
    if (demandRows.length <= RAIL_ROWS) {
      return `${countWordCap(demandRows.length)} ${plural(demandRows.length, 'skill')} ${demandRows.length === 1 ? 'carries' : 'carry'} all ${formatFte(demandAvg)} FTE`;
    }
    // CAPPED AT 99, AND ONLY IN THIS BRANCH. It is reached only when MORE
    // skills carry demand than the rail lists, so a share that rounds up to
    // 100% has the title claiming these five carry all of it directly above
    // railNote counting the six that do. The cap cannot hide a real 100%:
    // there is always a sixth skill here by construction.
    return `${countWordCap(railRows.length)} skills carry ${Math.min(99, pct(railShare))}% of the demand`;
  })();

  const railP = ((): string => {
    if (demandRows.length === 0) {
      return `No role row on the cards beside this prices a month in ${quarterKey}. Price one and it lands here.`;
    }
    const heaviest = demandRows[0];
    return `Every role row on a card beside this lands on one of these skills, averaged over ${monthSpan(months)}. ${heaviest.skillName} is the heaviest at ${formatFte(heaviest.avg)} FTE a month${demandRows.length > 1 ? `, ${formatFte(heaviest.avg - demandRows[1].avg)} ahead of ${demandRows[1].skillName}` : ''}.`;
  })();

  const railNote = ((): string => {
    if (skills.length === 0) return 'No skill profiles are configured.';
    if (demandRows.length === 0) {
      return `All ${skills.length} skill profiles are idle this quarter.`;
    }
    return (
      `${demandRows.length} of ${skills.length} skill profiles carry demand this quarter` +
      (idleSkills > 0 ? `; ${idleSkills} ${plural(idleSkills, 'carries', 'carry')} none.` : '.')
    );
  })();

  // NOT "the roster". That word is Capacity's in this app's vocabulary — the
  // Cockpit's own rail already says "Open the roster" and sends you there.
  // This pill goes to the Cockpit, which is where demand meets supply, and the
  // label has to be the comparison rather than the place.
  const railCta = 'Compare it with the team';

  // ---- the empty state ---------------------------------------------------
  //
  // VERBATIM FROM THE VIEW IT REPLACES, and that is deliberate rather than
  // lazy: quarterScopeEscape.test.tsx pins these strings as the last thing
  // standing between a search that matched something and a dead end. Moving
  // them here is a move and not a rewrite — the diff should show the sentences
  // changing FILE and not changing WORDS.
  const emptyTitle = searching
    ? `Nothing matching that search in ${quarterKey}`
    : !filtered
      ? `No projects with effort in ${quarterKey}`
      : 'No projects match this filter';

  const emptyHint = elsewhereJump
    ? `${elsewhereJump.name} is estimated in ${elsewhereJump.quarter}` +
      (elsewhereJump.others > 0
        ? `, and ${elsewhereJump.others} other ${
            elsewhereJump.others === 1 ? 'project matches' : 'projects match'
          } outside ${quarterKey}.`
        : '.')
    : searching
      ? 'No project in any quarter matches that search.'
      : !filtered
        ? 'Switch quarters at the top of the page to see projects staffed in another quarter.'
        : 'Try a different filter, or switch quarters at the top of the page.';

  // ---- the heatmap -------------------------------------------------------
  // COUNTS THE ROWS THE TABLE DRAWS, NOT THE ROWS THAT CARRY A FIGURE. The
  // first version said "8 skills across 3 months" over a nine-row grid,
  // because it counted `demandRows`. True of the data, wrong about the
  // instrument directly beneath it, and invisible in every screenshot — the
  // exact defect shape this screen's model exists to close.
  const heatNote =
    `${skills.length} ${plural(skills.length, 'skill')} across ${months.length} ${plural(months.length, 'month')}, summed from ` +
    (scoped
      ? `the ${inView} ${plural(inView, 'project')} the filter leaves on the page`
      : `every project with effort in ${quarterKey}`) +
    (idleSkills > 0
      ? `. ${idleSkills} of them ${plural(idleSkills, 'carries', 'carry')} no demand at all this quarter.`
      : '.');

  const heatCap = ((): string => {
    const base =
      'Each cell is the FTE that skill is asked for in that month. Descoped and archived projects contribute nothing, here or anywhere on this page.';
    if (hottest === null) return `${base} Nothing is priced this quarter, so no cell is tinted.`;
    const where = hottest.unique
      ? `${hottest.skillName} in ${monthLabel(hottest.monthKey)}, at ${formatFte(hottest.fte)} FTE`
      : hottest.sameSkill
        ? `${hottest.skillName}, at ${formatFte(hottest.fte)} FTE in more than one month`
        : `${formatFte(hottest.fte)} FTE, which ${countWord(hottest.skillCount)} skills reach`;
    return `${base} The ramp is relative to the busiest cell in ${quarterKey} — ${where} — so a colour here is not comparable with the same colour in another quarter.`;
  })();

  return {
    quarterKey,
    months,
    inView,
    liveCount,
    priced,
    workOrders: woCodes.size,
    estimate,
    costTotal,
    onWorkOrder,
    unsigned,
    coveredShare,
    unsignedShare,
    variance,
    unsignedProjects,
    demandAvg,
    demandRows,
    idleSkills,
    hottest,
    eyebrow,
    headline,
    lede,
    ctaLabel,
    splitClaim,
    splitNote,
    splitCap,
    listNote,
    railTitle,
    railP,
    railNote,
    railCta,
    heatNote,
    heatCap,
    heatTableName: `Demand in FTE, by skill and month, ${quarterKey}`,
    emptyTitle,
    emptyHint,
    jumpQuarter: elsewhereJump?.quarter ?? null,
    searching,
    filtered,
  };
}

/** The named projects behind the hero's "not on a Work Order" figure. */
export function unsignedNote(model: DemandModel): string {
  if (model.unsignedProjects.length === 0) return 'Every project is on a Work Order';
  return `${model.unsignedProjects.length} ${plural(model.unsignedProjects.length, 'project')} · ${namedList(
    model.unsignedProjects.map((p) => p.name),
    2,
  )}`;
}
