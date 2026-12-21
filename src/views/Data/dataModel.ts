// Everything the Financials settings screen (/data, once Data & Settings) claims,
// derived in one pass.
//
// GENERATED PROSE IS A CORRECTNESS SURFACE, and this screen is the one where
// that is easiest to forget: it looks like a form, so a sentence above it looks
// like chrome. It is not. "Nine skills and five day rates price all eight
// projects" is a claim about the store, and the mockup it comes from carried
// four claims that are FALSE of this app's real data — the whole list is at the
// bottom of this comment. So nothing in views/Data/*.tsx derives anything: the
// hero's headline, the band's claim, every panel footnote, the rail's property
// list and each control's disabled reason come out of `buildDataModel` in one
// pass over one snapshot, and they cannot disagree with each other.
//
// WHAT THE MOCKUP ASSERTS THAT THE DATA REFUSES (06-data-stripi.html):
//
//   1. "Demand Analyst cannot be removed: three estimates still ask for it."
//      Inverted. Demand Analyst is the ONE profile with no resource and no
//      estimate row, so it is the only one that CAN be removed; the other
//      eight are the locked ones. A hardcoded exception is a trap the moment
//      the seed moves, which it has.
//   2. "This rate card will not save." There is no rate ordering rule anywhere
//      in state/validation.ts, and autosave writes whatever is typed. A
//      premium rate below its simple twin is a real anomaly worth naming, and
//      naming it as a BLOCKED SAVE would be a promise the app does not keep —
//      so `rateIssues` is a caution, not a refusal.
//   3. "Man-days of one skill on one project before flex." The threshold is a
//      per-QUARTER pool walked in project order across every contracted
//      project, with a hard cutoff (engine/cost.ts's header is the
//      specification). It is not per skill and it is not per project.
//   4. "15 months on file, 2 overridden by hand." The horizon is whatever
//      `estimateMonths` holds — three months on the committed seed, all three
//      overridden. Both figures are read, never assumed.
//
// NO QUARTER ON THIS SCREEN IS "CLOSED", either, which is why the mockup's
// read-only business-day months are not reproduced: the app has no closed
// quarter and inventing one would draw a control state nothing can produce.
// The read-only values on this screen are the ones that are genuinely facts —
// the calendar's own Mon–Fri count, a Work Order code, the autosave policy.

import type {
  AppState,
  BusinessDayOverride,
  EstimateRow,
  MonthKey,
  Project,
  ProjectName,
  RateConfig,
  Resource,
  SkillProfile,
  Sow,
} from '@/domain/types';
import type { CostBreakdown } from '@/engine';
import { businessDaysInMonth, monthLabel, quarterKeyOf } from '@/engine';
import { RATE_CUTOFF_ISO, rateCard } from '@/domain/rates';
import { describeSowReferences, sowReferences } from '@/derive/sowReferences';
import { projectNameKey, projectNameReport } from '@/derive/projectNames';
import { formatMoney } from '@/lib/format';
import { countWord, plural } from '@/lib/words';

/** The six panels, in page order. The ToC, the eyebrow's count and the
 *  anchors all read this, so a seventh panel cannot arrive half-registered.
 *
 *  The DevOps conversion was 03 and is not here: it renders on Delivery
 *  Monitor's settings page (/plans/settings) with its own title and no number
 *  (Panel.tsx), because this page is Financials' settings now. */
export const PANELS = [
  { id: 'skills', n: '01', title: 'Skill profiles' },
  { id: 'rates', n: '02', title: 'Rate card' },
  { id: 'days', n: '03', title: 'Business days' },
  { id: 'wo', n: '04', title: 'Work Order registry' },
  { id: 'names', n: '05', title: 'Project names' },
  { id: 'dataset', n: '06', title: 'Dataset' },
] as const;

export type PanelId = (typeof PANELS)[number]['id'];

// `countWord` and `plural` were declared here and in three other view models.
// They are `@/lib/words` now, imported at the top. This file's twelve-word
// list is the one that survived; its RANGE GUARD did not, and that was a bug
// rather than a style — `n >= 0 && n < WORDS.length` says yes to 2.5 and then
// returns `undefined` from the lookup. The shared copy tests the lookup.
//
// `listPhrase` below is byte-identical to capacityModel.ts's `listOf` and is
// the next extraction. Left, and flagged.

/** 'Solution Architect, Engineer and Test Engineer' */
export function listPhrase(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

export interface SkillRowModel {
  id: string;
  name: string;
  premiumFlex: boolean;
  /** 1-based position in the order every grid in the cockpit uses. */
  position: number;
  people: number;
  estimateRows: number;
  /** False when a resource or an estimate row still names this profile. */
  removable: boolean;
  /** 'one person and seven estimate rows', or null when it can be removed. */
  heldBy: string | null;
}

export interface MonthRowModel {
  monthKey: MonthKey;
  label: string;
  /** The real Mon–Fri count. A fact, not a field — read-only on screen. */
  calendar: number;
  /** What the engine actually uses: the override if there is one. */
  effective: number;
  override: BusinessDayOverride | undefined;
  overridden: boolean;
  /** effective − calendar. Signed; 0 when there is no override. */
  delta: number;
}

export interface QuarterGroupModel {
  quarterKey: string;
  months: MonthRowModel[];
  /** 'two of three months overridden' / 'on the calendar' */
  note: string;
}

export interface RateRungModel {
  rate: number;
  /** '€800' */
  amount: string;
  /** 'Baseline' / 'Flex simple' / 'Flex premium' */
  tier: string;
  /** When a man-day is charged at it, in one clause. */
  when: string;
  /** The pre-cutoff half of a pair whose halves differ. */
  legacy: boolean;
}

export interface SowRowModel {
  code: string;
  label: string | undefined;
  /** Who answers for it, and its term ('YYYY-MM-DD'). Absent = not stated. */
  owner: string | undefined;
  startDate: string | undefined;
  endDate: string | undefined;
  position: number;
  /** Projects contracted to this Work Order in at least one quarter. */
  projects: number;
  /** (project, quarter) pairs pointing at it — what an export actually holds. */
  assignments: number;
  /**
   * Who still names it, as one line, or undefined when it can be removed.
   * Counts what `projects` and `assignments` leave out — archived projects,
   * quarters outside a project's span, descoped credits — because the
   * database's foreign keys count them too (src/derive/sowReferences.ts).
   */
  removalBlockedBy: string | undefined;
}

/** One standard project name, as the register shows it. */
export interface ProjectNameRowModel {
  id: string;
  name: string;
  /** 1-based position in the list, which is the order names were added in. */
  position: number;
  /** Projects carrying it, archived included -- what removing it turns off-list. */
  projects: number;
  archived: number;
  /** 'one archived', or null when none is. Beside the count, never instead of it. */
  archivedNote: string | null;
  /** The ConfirmDialog's sentence: what removing it does, with the count. */
  removeMessage: string;
}

/** One name projects carry that is not on the list. */
export interface OffListRowModel {
  name: string;
  projects: number;
  archived: number;
  /** 'all archived' / 'one archived', or null. */
  archivedNote: string | null;
  /** False when the list already holds it ignoring case (or "Add all" took an earlier spelling). */
  addable: boolean;
  /** Why "Add as standard" is off, when it is. */
  blockedReason: string | null;
  /** The standard name to rename these projects to, where one fits. */
  suggestion: string | null;
}

export type RateIssueKind = 'premium-below-simple' | 'zero';

export interface RateIssueModel {
  kind: RateIssueKind;
  /** The RateConfig field the reader has to change. Drives the error skin. */
  field: keyof RateConfig;
  title: string;
  detail: string;
}

export interface DataModel {
  // ---- the five panels' headline counts
  skillCount: number;
  premiumFlexCount: number;
  peopleTotal: number;
  lockedSkillCount: number;
  rateCount: number;
  rateSpan: { min: number; max: number } | null;
  /**
   * EVERY DISTINCT RATE THE CARD CAN CHARGE, ASCENDING, with what each one is
   * for. Six fields on a form do not show a ladder, and the ladder is the
   * thing a reader of a rate card is actually trying to see — including the
   * orderings nothing warns about, like a flex rate below the baseline.
   * `rateCard()` in domain/rates.ts is the source, so this cannot disagree
   * with what a row override offers.
   */
  ladder: RateRungModel[];
  currency: string;
  /** '€' for EUR; the code itself when Intl does not know it. */
  symbol: string;
  monthCount: number;
  overriddenCount: number;
  /**
   * Months whose override actually CHANGES the day count.
   *
   * Not the same as `overriddenCount`, and the committed seed is why this
   * exists: all three of its overrides are set to exactly the Mon–Fri count
   * they replace, so three months are "overridden" and nothing is moved. A
   * footnote saying "three months have been overridden" over a calendar that
   * bills identically is true and useless.
   */
  movedCount: number;
  calendarDays: number;
  effectiveDays: number;
  sowCount: number;
  projectCount: number;
  contractedProjects: number;
  /**
   * Controls that render inert BECAUSE OF THE STORE, broken out.
   *
   * It is a breakdown rather than one number on purpose: the two "Add" buttons
   * are also disabled while their field is empty, and a reader counting grey
   * controls would make a bare total wrong. These three classes are the ones
   * nothing on this page can switch back on.
   */
  inert: { removals: number; reorderEnds: number; clears: number; total: number };

  // ---- the rows
  skills: SkillRowModel[];
  quarters: QuarterGroupModel[];
  sows: SowRowModel[];
  issues: RateIssueModel[];

  // ---- money, for the rate card's footnote
  baselineValue: number;
  flexValue: number;
  thresholdMD: number;
  /** ISO day the flex rates change over, for the two fieldset legends. */
  rateCutoff: string;

  // ---- the prose
  eyebrow: string;
  headline: string;
  lede: string;
  bandClaim: string;
  bandNote: string;
  skillFootnote: string;
  rateFootnote: string;
  daysFootnote: string;
  sowFootnote: string;

  // ---- the project-name masterdata (schema v14)
  projectNames: ProjectNameRowModel[];
  /** False while the list is empty, when nothing on the Demand page is flagged. */
  hasNameList: boolean;
  offList: OffListRowModel[];
  /** What "Add all" adds, in order: every addable off-list name except one that looks like a tranche of a standard name. */
  addableNames: string[];
  /**
   * Every standard name by its uniqueness key (normalised, case-folded), so the
   * add and rename fields can say "already on the list" before the press. A
   * lookup, not a count: the store refuses the same thing again on the press.
   */
  standardNameKeys: ReadonlyMap<string, string>;
  /** Live projects on a standard name, of all live projects. Null without a list. */
  nameConformance: { standard: number; live: number } | null;
  /** The heading sentence over the "Off the list" block. */
  offListLead: string;
  projectNamesFootnote: string;
  /** The rail's opening sentence, which names how many panels are shared state. */
  railNote: string;
  /**
   * One line per panel, shown in its header (Panel.tsx) so a CLOSED panel still
   * states the one fact you would have opened it to read. A claim, not a label:
   * the title is already beside it. Same numbers as the hero and the footnotes.
   */
  summaries: Record<PanelId, string>;
}

export interface BuildDataModelInput {
  skills: ReadonlyArray<SkillProfile>;
  resources: ReadonlyArray<Resource>;
  estimateRows: ReadonlyArray<EstimateRow>;
  projects: ReadonlyArray<Project>;
  sows: ReadonlyArray<Sow>;
  /** The project-name masterdata, in list order. */
  projectNames: ReadonlyArray<ProjectName>;
  rateConfig: RateConfig;
  businessDayOverrides: ReadonlyArray<BusinessDayOverride>;
  /** The estimate horizon, chronological. */
  months: ReadonlyArray<MonthKey>;
  /** From `useCost()`. Only `baselineValue` / `flexValue` are read. */
  cost: Pick<CostBreakdown, 'baselineValue' | 'flexValue'>;
}

const NO_OVERRIDES: ReadonlyArray<BusinessDayOverride> = [];

/**
 * The symbol for a currency code: 'EUR' -> '€', 'XYZ' -> 'XYZ'.
 *
 * `rateConfig.currency` is a FREE STRING in the store and nothing validates it
 * beyond "is a string", so `Intl` can and does throw on it. The fallback is
 * the code itself, which is what a reader who typed it will recognise — and it
 * is also why the prefix is a separate box rather than a formatted value: a
 * field whose contents disappear when the currency code is mistyped is a worse
 * failure than a prefix reading 'XYZ'.
 */
export function currencySymbol(code: string): string {
  try {
    const parts = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 0,
    }).formatToParts(0);
    return parts.find((p) => p.type === 'currency')?.value ?? code;
  } catch {
    return code;
  }
}

/**
 * Why a typed currency code cannot be used, or null when it can. Three letters,
 * and one `Intl` itself accepts: the constructor throws on a malformed code,
 * and a throw at format time would brick every money figure. Only the field
 * applies this; the store and the server accept whatever they already hold, so
 * a stored value that fails it can still be edited into one that passes.
 */
export function currencyProblem(code: string): string | null {
  if (!/^[A-Za-z]{3}$/.test(code)) return 'Use a three-letter code such as EUR.';
  try {
    new Intl.NumberFormat('en', { style: 'currency', currency: code });
  } catch {
    return `${code.toUpperCase()} is not a currency code this browser knows.`;
  }
  return null;
}

/** 'Aug 2026' from '2026-08-31T00:00:00.000Z', in UTC, so no local drift. */
function cutoffLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return monthLabel(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
}

/**
 * ANOMALIES, NOT VALIDATION FAILURES. Nothing in the app refuses a rate card,
 * so none of these may be phrased as a refusal. Each one is a statement about
 * what the card would CHARGE if the tiers were reached — which is the thing a
 * reader of a settings page cannot see from the numbers alone.
 */
function rateIssues(rc: RateConfig, currency: string): RateIssueModel[] {
  const out: RateIssueModel[] = [];
  const money = (n: number) => formatMoney(n, currency);

  const pairs: Array<{
    field: keyof RateConfig;
    premium: number;
    simple: number;
    era: string;
  }> = [
    {
      field: 'flexPremiumRate',
      premium: rc.flexPremiumRate,
      simple: rc.flexSimpleRate,
      era: `created before ${cutoffLabel(RATE_CUTOFF_ISO)}`,
    },
    {
      field: 'newFlexPremiumRate',
      premium: rc.newFlexPremiumRate,
      simple: rc.newFlexSimpleRate,
      era: `created from ${cutoffLabel(RATE_CUTOFF_ISO)}`,
    },
  ];

  for (const p of pairs) {
    if (p.premium < p.simple) {
      out.push({
        kind: 'premium-below-simple',
        field: p.field,
        title: 'A premium skill bills less than a simple one',
        detail:
          `Flex premium is ${money(p.premium)} and flex simple is ${money(p.simple)} for projects ` +
          `${p.era}, so marking a skill premium flex makes it cheaper. Nothing refuses this ` +
          `card — it will save, and it will price that way.`,
      });
    }
  }

  for (const [field, value] of [
    ['baselineRate', rc.baselineRate],
    ['flexSimpleRate', rc.flexSimpleRate],
    ['flexPremiumRate', rc.flexPremiumRate],
    ['newFlexSimpleRate', rc.newFlexSimpleRate],
    ['newFlexPremiumRate', rc.newFlexPremiumRate],
  ] as Array<[keyof RateConfig, number]>) {
    if (value <= 0) {
      out.push({
        kind: 'zero',
        field,
        title: 'A rate on this card is zero',
        detail: `Every man-day priced at this rate costs nothing, and the contract total says so.`,
      });
    }
  }

  return out;
}

export function buildDataModel(input: BuildDataModelInput): DataModel {
  const {
    skills,
    resources,
    estimateRows,
    projects,
    sows,
    projectNames,
    rateConfig,
    businessDayOverrides,
    months,
    cost,
  } = input;

  const currency = rateConfig.currency || 'EUR';

  // ---- skills -------------------------------------------------------------
  const peopleBySkill = new Map<string, number>();
  for (const r of resources)
    peopleBySkill.set(r.skillProfileId, (peopleBySkill.get(r.skillProfileId) ?? 0) + 1);
  const rowsBySkill = new Map<string, number>();
  for (const r of estimateRows)
    rowsBySkill.set(r.skillProfileId, (rowsBySkill.get(r.skillProfileId) ?? 0) + 1);

  const ordered = [...skills].sort((a, b) => a.order - b.order);
  const skillRows: SkillRowModel[] = ordered.map((s, i) => {
    const people = peopleBySkill.get(s.id) ?? 0;
    const rows = rowsBySkill.get(s.id) ?? 0;
    const parts: string[] = [];
    if (people > 0) parts.push(`${countWord(people)} ${plural(people, 'person', 'people')}`);
    if (rows > 0) parts.push(`${countWord(rows)} estimate ${plural(rows, 'row')}`);
    return {
      id: s.id,
      name: s.name,
      premiumFlex: s.premiumFlex,
      position: i + 1,
      people,
      estimateRows: rows,
      // THE SAME TEST THE STORE APPLIES, read ahead of the click rather than
      // reported after it. state/slices/capacity.ts refuses a removal whose
      // profile is still named by a resource or an estimate row and returns
      // the usage; showing that as a toast AFTER the press makes the reader
      // discover a rule by breaking it.
      removable: people === 0 && rows === 0,
      heldBy: parts.length > 0 ? listPhrase(parts) : null,
    };
  });

  const premiumFlexCount = skillRows.filter((s) => s.premiumFlex).length;
  const peopleTotal = resources.length;
  const locked = skillRows.filter((s) => !s.removable);

  // ---- business days ------------------------------------------------------
  const sortedMonths = [...months].sort();
  const overrideByMonth = new Map<MonthKey, BusinessDayOverride>();
  for (const o of businessDayOverrides) overrideByMonth.set(o.monthKey, o);

  const monthRows: MonthRowModel[] = sortedMonths.map((m) => {
    const override = overrideByMonth.get(m);
    const calendar = businessDaysInMonth(m, NO_OVERRIDES);
    const effective = override ? override.businessDays : calendar;
    return {
      monthKey: m,
      label: monthLabel(m),
      calendar,
      effective,
      override,
      overridden: override != null,
      delta: effective - calendar,
    };
  });

  const quarters: QuarterGroupModel[] = [];
  for (const row of monthRows) {
    const key = quarterKeyOf(row.monthKey);
    const last = quarters[quarters.length - 1];
    if (last && last.quarterKey === key) last.months.push(row);
    else quarters.push({ quarterKey: key, months: [row], note: '' });
  }
  for (const q of quarters) {
    const n = q.months.filter((m) => m.overridden).length;
    q.note =
      n === 0
        ? 'on the calendar'
        : n === q.months.length
          ? `all ${countWord(n)} set by hand`
          : `${countWord(n)} of ${countWord(q.months.length)} set by hand`;
  }

  const overriddenCount = monthRows.filter((m) => m.overridden).length;
  const movedCount = monthRows.filter((m) => m.delta !== 0).length;
  const calendarDays = monthRows.reduce((s, m) => s + m.calendar, 0);
  const effectiveDays = monthRows.reduce((s, m) => s + m.effective, 0);

  // ---- Work Orders --------------------------------------------------------
  // ARCHIVED PROJECTS ARE NOT IN THE PLAN AT ALL (domain/types.ts: archived
  // contributes to no figure in either direction), so they are not counted
  // here either — a Work Order carrying two live projects and one shelved one
  // reads "two", which is what every other screen will show.
  const live = projects.filter((p) => !p.archived);
  const projectsBySow = new Map<string, Set<string>>();
  const assignmentsBySow = new Map<string, number>();
  for (const p of live) {
    for (const code of Object.values(p.woByQuarter)) {
      if (!projectsBySow.has(code)) projectsBySow.set(code, new Set());
      projectsBySow.get(code)!.add(p.id);
      assignmentsBySow.set(code, (assignmentsBySow.get(code) ?? 0) + 1);
    }
  }
  const sowRows: SowRowModel[] = [...sows]
    .sort((a, b) => a.order - b.order)
    .map((s, i) => ({
      code: s.code,
      label: s.label,
      owner: s.owner ?? undefined,
      startDate: s.startDate ?? undefined,
      endDate: s.endDate ?? undefined,
      position: i + 1,
      projects: projectsBySow.get(s.code)?.size ?? 0,
      assignments: assignmentsBySow.get(s.code) ?? 0,
      removalBlockedBy: describeSowReferences(sowReferences(projects, s.code)),
    }));

  const contractedProjects = live.filter((p) => Object.keys(p.woByQuarter).length > 0).length;

  // ---- project names ------------------------------------------------------
  // src/derive/projectNames.ts owns the match (normalised, then exact and
  // case-sensitive) and the rule that an empty list flags nothing. This block
  // only words it.
  const names = projectNameReport(projects, projectNames);
  const archivedNote = (archived: number, total: number): string | null =>
    archived === 0 ? null : archived === total ? 'all archived' : `${countWord(archived)} archived`;
  const projectNameRows: ProjectNameRowModel[] = names.usage.map((u, i) => {
    const n = u.projects;
    return {
      id: u.id,
      name: u.name,
      position: i + 1,
      projects: n,
      archived: u.archived,
      archivedNote: archivedNote(u.archived, n),
      removeMessage:
        n === 0
          ? `No project is called “${u.name}”, so removing it marks nothing. It stops being suggested when a project is named on the estimates screen.`
          : `${capitalise(countWord(n))} ${plural(n, 'project is', 'projects are')} called “${u.name}”${u.archived > 0 ? ` (${countWord(u.archived)} archived)` : ''}. Removing it leaves ${plural(n, 'that name', 'their names')} exactly as ${plural(n, 'it is', 'they are')} and marks ${plural(n, 'it', 'them')} off the list.`,
    };
  });
  const addableSet = new Set(names.addable);
  const offListRows: OffListRowModel[] = names.offList.map((g) => ({
    name: g.name,
    projects: g.projects,
    archived: g.archived,
    archivedNote: archivedNote(g.archived, g.projects),
    addable: addableSet.has(g.name),
    blockedReason: g.sameButCase
      ? `Differs from “${g.sameButCase}” only in case. Rename these projects to it on the estimates screen instead.`
      : addableSet.has(g.name)
        ? null
        : 'Another spelling of this name, differing only in case, is listed above it.',
    suggestion: g.suggestion,
  }));
  const standardNameKeys = new Map<string, string>();
  for (const n of projectNames) {
    const key = projectNameKey(n.name);
    if (!standardNameKeys.has(key)) standardNameKeys.set(key, n.name);
  }
  const offListLive = names.offList.reduce((s, g) => s + g.projects - g.archived, 0);

  // ---- the rate card ------------------------------------------------------
  const card = rateCard(rateConfig);
  const cutoff = cutoffLabel(RATE_CUTOFF_ISO);
  const ladder: RateRungModel[] = card.map((e) => ({
    rate: e.rate,
    amount: formatMoney(e.rate, currency),
    tier:
      e.kind === 'baseline' ? 'Baseline' : e.kind === 'flexSimple' ? 'Flex simple' : 'Flex premium',
    when:
      e.kind === 'baseline'
        ? `every man-day inside the ${rateConfig.baselineThresholdMD} MD quarterly pool`
        : `${e.kind === 'flexPremium' ? 'premium-flex skills' : 'every other skill'} past the pool, on projects created ${e.legacy ? `before ${cutoff}` : `from ${cutoff}`}`,
    legacy: e.legacy,
  }));
  const rateSpan = card.length > 0 ? { min: card[0].rate, max: card[card.length - 1].rate } : null;
  const issues = rateIssues(rateConfig, currency);

  // ---- inert controls -----------------------------------------------------
  // Counted rather than asserted, because the number moves with the data: the
  // two ends of each reorder pair, one blocked removal per locked profile, and
  // one dead Clear per month with nothing to clear.
  const endsOf = (n: number) => (n === 0 ? 0 : 2);
  const inert = {
    removals: locked.length,
    reorderEnds: endsOf(skillRows.length) + endsOf(sowRows.length),
    clears: monthRows.filter((m) => !m.overridden).length,
    total: 0,
  };
  inert.total = inert.removals + inert.reorderEnds + inert.clears;

  // ---- the prose ----------------------------------------------------------
  const money = (n: number) => formatMoney(n, currency);
  const empty = skillRows.length === 0;

  const headline = empty
    ? 'Nothing is configured yet, so no screen in the cockpit has anything to group by.'
    : issues.length > 0
      ? `${capitalise(countWord(issues.length))} ${plural(issues.length, 'rate')} on this card ${plural(issues.length, 'prices', 'price')} work the wrong way round.`
      : `${capitalise(countWord(skillRows.length))} ${plural(skillRows.length, 'skill')} and ${countWord(card.length)} day ${plural(card.length, 'rate')} price all ${countWord(live.length)} ${plural(live.length, 'project')} in the plan.`;

  const ledeParts: string[] = [];
  ledeParts.push(
    'Every control here writes the moment you leave it, for everyone — there is no Save button and no per-user copy.',
  );
  if (!empty) {
    ledeParts.push(
      `${capitalise(countWord(overriddenCount))} of ${countWord(monthRows.length)} ${plural(monthRows.length, 'month')} in the horizon ${plural(overriddenCount, 'carries', 'carry')} a hand-set business-day count,` +
        (locked.length > 0
          ? ` and ${countWord(locked.length)} skill ${plural(locked.length, 'profile')} cannot be removed while the roster and the estimates still name ${plural(locked.length, 'it', 'them')}.`
          : ' and every skill profile is free to be removed.'),
    );
  }

  const bandClaim = empty
    ? 'Nothing here is set, and five screens are waiting on it.'
    : `${capitalise(countWord(peopleTotal))} ${plural(peopleTotal, 'person', 'people')}, ${countWord(live.length)} ${plural(live.length, 'project')} and ${countWord(monthRows.length)} ${plural(monthRows.length, 'month')} are priced from what is on this page.`;

  const inertParts = [
    inert.removals > 0
      ? `${countWord(inert.removals)} blocked ${plural(inert.removals, 'removal')}`
      : null,
    inert.reorderEnds > 0 ? `${countWord(inert.reorderEnds)} ends of a reorder` : null,
    inert.clears > 0
      ? `${countWord(inert.clears)} ${plural(inert.clears, 'month')} with no override to clear`
      : null,
  ].filter((p): p is string => p !== null);

  const bandNote =
    'An export is the only copy you control, and taking one is the only undo this screen has. ' +
    'Two windows editing at once do not quietly overwrite each other: the second save is refused, ' +
    'the newer version is adopted, and the bar at the top says so. ' +
    (inert.total === 0
      ? 'Every control on the page is live.'
      : `${capitalise(countWord(inert.total))} ${plural(inert.total, 'control')} ${plural(inert.total, 'is', 'are')} switched off by what is already in the store rather than by anything on this page — ${listPhrase(inertParts)}.`);

  const skillFootnote =
    locked.length === 0
      ? 'No profile is in use, so every row can be removed and every row can move.'
      : `${capitalise(countWord(locked.length))} ${plural(locked.length, 'profile')} cannot be removed — ${listPhrase(locked.map((s) => s.name))}. ` +
        'Each one is still named by a person on the roster or by a row on an estimate; clear those and the control turns on. ' +
        'Premium flex stays editable on all of them: the tier changes what future work costs, never what an existing row points at.';

  const rateFootnote =
    cost.flexValue === 0
      ? `No project reaches the flex tier on today's data: ${money(cost.baselineValue)} of automatic effort bills at the baseline rate and ${money(0)} at a flex rate, because the ${rateConfig.baselineThresholdMD} man-day quarterly pool has never been crossed. The four flex rates are live settings all the same — the first quarter that crosses the pool bills entirely at them.`
      : `${money(cost.baselineValue)} of automatic effort bills at the baseline rate this horizon and ${money(cost.flexValue)} at a flex rate. A rate changed here re-prices every estimate as soon as it is written; figures already exported keep the rate they were exported with.`;

  const daysFootnote =
    `One FTE-month is one person for every business day in that month, so ${effectiveDays} days is what this horizon bills. ` +
    (overriddenCount === 0
      ? 'Nothing is overridden: that is the calendar, untouched.'
      : movedCount === 0
        ? // THE SEED IS THIS BRANCH, and it took a reading to find. All three
          // of its overrides are set to exactly the Mon–Fri count they
          // replace, so three months are overridden and the bill is the
          // calendar's to the day. Saying "three months overridden" and
          // stopping would be true and would mislead.
          `${capitalise(countWord(overriddenCount))} ${plural(overriddenCount, 'month')} ${plural(overriddenCount, 'is', 'are')} set by hand and ${plural(overriddenCount, 'it matches', 'they all match')} the calendar exactly, so the override changes nothing — clearing ${plural(overriddenCount, 'it', 'them')} would bill the same ${effectiveDays} days.`
        : `${capitalise(countWord(movedCount))} of ${countWord(overriddenCount)} overridden ${plural(overriddenCount, 'month')} ${plural(movedCount, 'moves', 'move')} the count, against ${calendarDays} days on the calendar. ` +
          'The calendar count never disappears: it sits beside the field as a value, because what you replaced is a fact and the replacement is a setting.');

  const conformance = names.conformance;
  const offListLead = !names.hasList
    ? offListRows.length === 0
      ? 'No project has a name yet.'
      : `Nothing is standard yet, so nothing is flagged. These are the ${countWord(offListRows.length)} ${plural(offListRows.length, 'name')} projects carry today; add the right ones and the rest start showing as off the list.`
    : offListRows.length === 0
      ? 'Every project uses a standard name.'
      : `${capitalise(countWord(offListRows.length))} ${plural(offListRows.length, 'name is', 'names are')} in use and not on the list. Each one is allowed, and marked on the estimates screen until it is standardised or added here.` +
        (names.addable.length > names.addAll.length
          ? ` “Add all” skips a name that looks like a tranche of a standard one; add it on its own row if it really is separate work.`
          : '');

  const projectNamesFootnote =
    conformance === null
      ? 'The list is empty, so the estimates screen suggests nothing and flags nothing. Two projects may share a standard name: their quarters, Work Order and funding are what tell them apart.'
      : `${capitalise(countWord(conformance.standard))} of ${countWord(conformance.live)} live ${plural(conformance.live, 'project uses', 'projects use')} a standard name` +
        (offListLive > 0
          ? `; ${countWord(offListLive)} ${plural(offListLive, 'is', 'are')} off the list. `
          : '. ') +
        'Archived projects are counted in the register and the list below, not here. Matching ignores extra spaces and never ignores case.';

  const uncontracted = live.length - contractedProjects;
  const sowFootnote =
    'Renaming a Work Order changes what people read, never what the exports point at. ' +
    'Removing one is not cosmetic: the contract total sums only the Work Orders in this registry, ' +
    'so a code whose entry is gone keeps its projects and loses its value. ' +
    (uncontracted > 0
      ? `${capitalise(countWord(uncontracted))} ${plural(uncontracted, 'project')} ${plural(uncontracted, 'is', 'are')} contracted to nothing at all and ${plural(uncontracted, 'counts', 'count')} as pipeline until ${plural(uncontracted, 'it is', 'they are')} assigned, a quarter at a time, on the estimates screen.`
      : 'Every project is contracted to a Work Order for at least one quarter.');

  // ---- panel summaries ----------------------------------------------------
  // What a closed panel says. Each reads the counts already built above, so a
  // header and its footnote cannot disagree. A problem is worded in the line
  // (never left to colour), because a closed panel hides the very banner that
  // would otherwise flag it.
  const undated = sowRows.filter((s) => !s.startDate || !s.endDate).length;
  const rateText =
    rateSpan == null
      ? 'no rates'
      : `${card.length} day ${plural(card.length, 'rate')}, ${
          rateSpan.min === rateSpan.max
            ? `${money(rateSpan.min)} flat`
            : `${money(rateSpan.min)} to ${money(rateSpan.max)}`
        }`;
  const summaries: Record<PanelId, string> = {
    skills:
      skillRows.length === 0
        ? 'no profiles yet'
        : `${skillRows.length} ${plural(skillRows.length, 'profile')} · ${premiumFlexCount} premium flex`,
    rates:
      issues.length > 0 ? `${rateText} · ${issues.length} priced the wrong way round` : rateText,
    days:
      monthRows.length === 0
        ? 'no months on file'
        : `${monthRows.length} ${plural(monthRows.length, 'month')} · ${
            overriddenCount === 0 ? 'all on the calendar' : `${overriddenCount} set by hand`
          }`,
    wo:
      sowRows.length === 0
        ? 'no Work Orders yet'
        : `${sowRows.length} ${plural(sowRows.length, 'Work Order')} · ${
            undated === 0 ? 'all dated' : `${undated} without dates`
          }`,
    names:
      projectNameRows.length === 0
        ? 'no standard names yet'
        : `${projectNameRows.length} ${plural(projectNameRows.length, 'name')}${
            offListRows.length > 0 ? ` · ${offListRows.length} in use off the list` : ''
          }`,
    dataset: `${peopleTotal} ${plural(peopleTotal, 'person', 'people')} · ${live.length} ${plural(live.length, 'project')} · autosaved, shared`,
  };

  return {
    summaries,
    skillCount: skillRows.length,
    premiumFlexCount,
    peopleTotal,
    lockedSkillCount: locked.length,
    rateCount: card.length,
    rateSpan,
    ladder,
    currency,
    symbol: currencySymbol(currency),
    monthCount: monthRows.length,
    overriddenCount,
    movedCount,
    calendarDays,
    effectiveDays,
    sowCount: sowRows.length,
    projectCount: live.length,
    contractedProjects,
    inert,

    skills: skillRows,
    quarters,
    sows: sowRows,
    issues,

    baselineValue: cost.baselineValue,
    flexValue: cost.flexValue,
    thresholdMD: rateConfig.baselineThresholdMD,
    rateCutoff: cutoffLabel(RATE_CUTOFF_ISO),

    eyebrow: `Financials settings · ${PANELS.length} panels · shared, not per-user`,
    headline,
    lede: ledeParts.join(' '),
    bandClaim,
    bandNote,
    skillFootnote,
    rateFootnote,
    daysFootnote,
    sowFootnote,

    projectNames: projectNameRows,
    hasNameList: names.hasList,
    offList: offListRows,
    addableNames: names.addAll,
    standardNameKeys,
    nameConformance: conformance,
    offListLead,
    projectNamesFootnote,
    railNote: `These ${countWord(PANELS.length)} panels are shared state. There is no per-user copy, no draft, and no undo beyond an export you took yourself.`,
  };
}

function capitalise(s: string): string {
  return s.length === 0 ? s : s[0].toUpperCase() + s.slice(1);
}

/** The whole AppState shape this model needs, for a view that has one. */
export function dataModelInputFromState(
  state: AppState,
  cost: Pick<CostBreakdown, 'baselineValue' | 'flexValue'>,
): BuildDataModelInput {
  return {
    skills: state.skillProfiles,
    resources: state.resources,
    estimateRows: state.estimateRows,
    projects: state.projects,
    sows: state.sows,
    projectNames: state.projectNames,
    rateConfig: state.rateConfig,
    businessDayOverrides: state.businessDayOverrides,
    months: state.estimateMonths,
    cost,
  };
}
