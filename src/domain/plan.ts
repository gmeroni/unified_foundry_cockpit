// Delivery plans: the contract between the importers, the store, the burn
// engine and the Plans page. Types only -- every function named below lives in
// the module it names, and this header is its specification.
//
// THREE SOURCES, EACH ANSWERING ONE THING, and none is asked the other's
// question:
//
//   * The PLANNING TOOL's HTML export (`PlanExport`) gives the SCHEDULE: tasks,
//     dates and status per plan. It feeds the Gantt and each plan's end date.
//     Its own man-day field (`sp`) is ignored: it was empty in every export
//     seen, and effort has one source, below.
//   * The DEVOPS CSV extract (`DevopsExport`) gives the EFFORT: the `Effort` of
//     USER STORIES ONLY. An Epic's Effort holds the quote in EUROS (the three
//     RC role epics sum to the RC Program Roles quote), so counting it would
//     add a million "man-days"; tasks, bugs and issues carry none worth
//     counting. Every other type is kept only so a story can inherit its
//     parent's tag.
//   * The COCKPIT gives what was SOLD: each quotation's client Estimate in
//     man-days, from `quotedMDByProject` (src/derive/project.ts). NOT
//     `computeCost(state).projectMD`: that is the planned staffing behind the
//     Actual, not the quote.
//
// MATCHING IS BY PROJECT NAME, NOT BY QUOTATION. Tranches share one standard
// name on purpose (schema v14, `AppState.projectNames`), and a DevOps tag cannot
// tell "Upload Hub Q3" from "Upload Hub Q4". So effort is attributable to a NAME,
// and the unit of reconciliation is the DELIVERY GROUP: quotations and plans
// joined through `PlanLink`s, plus every quotation sharing a name with one
// already in the group. Burn and forecast are per group. No per-plan split of a
// quote is ever entered -- that would be a number nobody can defend.
//
// BURN PER ESTIMATE IS DERIVED, NEVER ENTERED (src/engine/burn.ts
// `burnByEstimate`). A name's Burned fills its quotations in ESTIMATE DATE
// ORDER: the earliest estimate takes burn up to its quoted MD, the rest flows to
// the next, and burn past the last one stays on it as over. It shows the order a
// quote is drawn down, not when the work was done: Closed Date is not used. Only
// BURN is split: backlog, in flight, sized and headroom stay per name.
//
// THE MATCH RULES (src/engine/devopsMatch.ts `matchStories`), in order, over
// names compared by `projectNameKey` (src/derive/projectNames.ts: trimmed,
// whitespace collapsed, case folded -- DevOps writes "UPLOAD HUB"):
//
//   1. own-tag            exactly one of the story's own tags is a name.
//   2. own-tags-parent    several own tags are names; the nearest ancestor
//                         that matches exactly one of them decides. If none
//                         does, the story is `ambiguous` and counted nowhere.
//   3. mapped             no own tag is a name, but own tags carry a TAG RULE
//                         (`AppState.tagRules`, below) to exactly one name.
//                         Two rules to two names is `ambiguous`.
//   4. inherited          still nothing; the nearest ancestor (Feature, Epic,
//                         ...) that resolves to exactly ONE name gives it. An
//                         ancestor resolves through its own tags that ARE names
//                         and, only when it has none, through its tag rules.
//   5. prefix             still nothing; a tag starts with a name followed by a
//                         space or a hyphen, whole words only ("GATEWAY DATA
//                         VIZ" -> Gateway, confirmed by the user 2026-12-17).
//                         One prefix candidate only; two is `ambiguous`. Every
//                         story matched this way is reported, so a new one is
//                         seen rather than silently counted.
//   6. set-aside          still nothing, and an own tag carries a rule to "not
//                         project work" (PMO/SM, Change Mgmt): counted nowhere,
//                         like unmatched, but reported apart, as decided.
//   7. unmatched          counted nowhere, reported with its tags and MD.
//
// TAG RULES are a person's ruling on a tag that names no project, made in the
// matching report and stored in the snapshot (schema v15). A rule NEVER beats a
// tag that is a name: it applies only where rules 1-2 found nothing, so mapping
// a broad tag ("Data Foundation") cannot move a story that already names its
// project. A rule whose project name no longer exists is STALE: it decides
// nothing and the report says so, rather than counting effort under a name no
// quotation carries.
//
// Removed stories are dropped before matching: they are neither backlog nor
// burn. The names are `AppState.projectNames` (the standard list) plus every
// other distinct name of a non-archived project (`matchNames` says why both).
//
// STORY PROGRESS (src/engine/burn.ts `storyProgress`), from the DevOps state:
//   done         Completed, Closed
//   in-flight    Active, In Progress, PR/Testing, Blocked
//   not-started  New
//   removed      Removed
// An unknown state is `in-flight`: work someone moved off New and that is not
// finished. It is never silently `done`, which would inflate the burn.
//
// DATES are ISO `YYYY-MM-DD` strings everywhere in this module, never `Date`
// objects -- the repo's date rule (db/pg.ts keepDateText) applies to anything
// that reaches the store. `asOf` for DevOps is the import's own date
// (`SourceImport.importedAt`), so a snapshot's burn never drifts with the day
// it is viewed.
//
// FUNCTIONS, by module (each one pure, each one tested):
//
//   src/plans/parsePlanExport.ts
//     parsePlanExport(html: string): PlanExport          throws PlanImportError
//   src/plans/parseDevopsCsv.ts
//     parseDevopsCsv(text: string): DevopsExport         throws PlanImportError
//   src/engine/devopsMatch.ts
//     matchNames(projectNames: ProjectName[], projects: NamedProject[]): NameRef[]
//     matchStories(items: DevopsItem[], names: NameRef[], rules?: TagRule[]): MatchReport
//   src/engine/burn.ts
//     storyProgress(state: string): StoryProgress
//     effortByName(items: DevopsItem[], report: MatchReport): Map<string, NameEffort>
//     weeklyBurn(stories: DevopsItem[]): WeekPoint[]
//     burnRate(weekly: WeekPoint[], asOf: IsoDate, history?: BurnSample[]): BurnRate
//     plannedCurve(backlogMD: number, leaves: PlanTask[]): WeekPoint[]
//     forecast(remainingMD: number, rate: BurnRate, asOf: IsoDate, planEnd: IsoDate | null): Forecast
//     deliveryGroups(links: PlanLink[], plans: PlanProject[], projects: NamedProject[]): DeliveryGroup[]
//     groupTotals(input: GroupTotalsInput): GroupTotals
//     burnByEstimate(quotations: EstimateQuotation[], burnedMD: number): EstimateBurnSplit

import type { ID, Project, ProjectName } from './types';

export type { ProjectName };

/** 'YYYY-MM-DD'. */
export type IsoDate = string;

/** The slice of a project the plan modules read. */
export type NamedProject = Pick<Project, 'id' | 'name' | 'archived'>;

// ---------------------------------------------------------------------------
// The planning tool's export (schedule)
// ---------------------------------------------------------------------------

/**
 * Normalised from the tool's Italian states: Da avviare -> not-started,
 * In corso -> in-progress, Completato -> done, On hold -> on-hold. Anything
 * else is not-started, as the tool itself does on load.
 */
export type PlanTaskStatus = 'not-started' | 'in-progress' | 'done' | 'on-hold';

export interface PlanTask {
  /** The tool's own uid, stable across exports. */
  id: string;
  /** 1 = phase, 2 = task, 3 = sub-task; clamped to 1..3 as the tool does. */
  level: 1 | 2 | 3;
  name: string;
  /** Always '': the importer drops people (src/plans/parsePlanExport.ts). */
  owner: string;
  start: IsoDate | null;
  end: IsoDate | null;
  status: PlanTaskStatus;
  /** % complete as reported, 0..100. */
  pct: number;
  /** True when the next task is not deeper than this one: the tool's own rule. */
  leaf: boolean;
  /** Ids of tasks this one depends on. */
  deps: string[];
}

export interface PlanProject {
  /** The tool's project uid, stable across exports: what a `PlanLink` points at. */
  id: string;
  name: string;
  /** Always '': the importer drops people (src/plans/parsePlanExport.ts). */
  lead: string;
  closed: boolean;
  /** In the tool's order: a phase is followed by its tasks. */
  tasks: PlanTask[];
}

export interface PlanExport {
  kind: 'plan';
  /** The tool's own save timestamp (ISO), when it carries one. */
  savedAt: string | null;
  rev: number | null;
  projects: PlanProject[];
}

// ---------------------------------------------------------------------------
// The DevOps extract (effort)
// ---------------------------------------------------------------------------

export interface DevopsItem {
  /** The DevOps work item id, as text. */
  id: string;
  /** 'User Story', 'Feature', 'Epic', 'Task', 'Bug', ... as exported. */
  type: string;
  title: string;
  /** The `Effort` column. Man-days on a User Story; ignored on every other type. */
  effort: number | null;
  /** The DevOps state, as exported. */
  state: string;
  parent: string | null;
  /** Every tag, trimmed, de-duplicated, in export order. */
  tags: string[];
  /** Present when the extract carries a Closed Date column. */
  closedDate: IsoDate | null;
  /** Present when the extract carries an Activated Date column. */
  activatedDate: IsoDate | null;
}

export interface DevopsExport {
  kind: 'devops';
  /** The header names found, in order: says which optional columns were present. */
  columns: string[];
  items: DevopsItem[];
}

/**
 * What cleaning a DevOps extract did, for the import review. Never stored: it
 * describes one file's journey, and the stored payload is already the clean
 * result. Ids only, never a cell's text: the review must not echo free text.
 */
export interface DevopsCleaning {
  /** Data rows with an ID, before de-duplication. */
  rowsRead: number;
  /** Rows dropped because their ID repeated an earlier row's. */
  duplicatesDropped: number;
  /**
   * Rows rebuilt after a `;` inside a title split them: the rest of the line
   * arrived comma-joined in a spill column. Assigned To was cut out of it.
   */
  repaired: string[];
  /** Rows that could not be read safely; not imported. */
  skipped: string[];
  /** Header names present in the file and never read (people columns). */
  notRead: string[];
  /** Email addresses removed from titles, and tags dropped for carrying one. */
  emailsRemoved: number;
  /** How a/b/yyyy dates were read; null when the file has none. */
  dateOrder: 'month-first' | 'day-first' | null;
  /** Non-empty date cells read, and those that were not a date. */
  datesRead: number;
  datesUnreadable: number;
}

/** Why a file was refused, in words the import UI can show as they are. */
export type PlanImportErrorCode =
  | 'not-a-plan-export' // no <script id="app-data"> block
  | 'unreadable-plan' // the block is not JSON, or has no projects array
  | 'not-a-devops-extract' // no header row with ID / Work Item Type / State
  | 'missing-column'; // a required column is absent (detail names it)

export interface PlanImportErrorShape {
  code: PlanImportErrorCode;
  /** For `missing-column`: the column's name. Never a cell value. */
  detail?: string;
}

// ---------------------------------------------------------------------------
// Stored imports (append-only, outside the AppState snapshot)
// ---------------------------------------------------------------------------

export type SourceKind = 'plan' | 'devops';

export interface SourceImport<P extends PlanExport | DevopsExport = PlanExport | DevopsExport> {
  id: string;
  kind: P['kind'];
  /** ISO timestamp of the upload. The `asOf` of everything computed from it. */
  importedAt: string;
  /** The uploader's app_user id, when known. */
  importedBy: string | null;
  /** The uploaded file's name, shown beside the import date. */
  sourceLabel: string;
  payload: P;
}

/** GET /api/plans */
export interface PlanSources {
  plan: SourceImport<PlanExport> | null;
  devops: SourceImport<DevopsExport> | null;
  /** Newest first, at most 26 of each, the latest included. */
  history: {
    plan: SourceImport<PlanExport>[];
    devops: SourceImport<DevopsExport>[];
  };
}

/** POST /api/plans body. Answered 201 `{ import }`, or 200 `{ duplicate: true }`. */
export interface PlanSourceUpload {
  kind: SourceKind;
  sourceLabel: string;
  payload: PlanExport | DevopsExport;
}

// ---------------------------------------------------------------------------
// Links (in the AppState snapshot: `AppState.planLinks`, schema v15)
// ---------------------------------------------------------------------------

/** One quotation linked to one plan. Many-to-many; the pair is unique. */
export interface PlanLink {
  projectId: ID;
  /** A `PlanProject.id`. No foreign key: plans live in the imported payload. */
  planId: string;
}

/**
 * A person's ruling on a DevOps tag that names no project (`AppState.tagRules`,
 * schema v15): count stories carrying it under one project name, or as "not
 * project work". Keyed by `projectNameKey(tag)`: "PMO/SM" and "pmo/sm" are one
 * rule. Where it sits in the match order: THE MATCH RULES, above.
 */
export interface TagRule {
  /** The tag as DevOps spells it, trimmed and whitespace-collapsed. Unique by key. */
  tag: string;
  /** The project name to count under, as the report offered it; null = not project work. */
  projectName: string | null;
}

/**
 * How DevOps effort converts to man-days (`AppState.deliveryConfig`, schema
 * v16). DevOps `Effort` is in STORY POINTS (the 0.5/1/2/3/5/8/13 scale), the
 * quotations are in man-days, and the two only compare once one is converted.
 * One global factor; 1 until someone sets it, so no figure moves by default.
 * Applied once, in the Plans view model, before matching and effort sums.
 */
export interface DeliveryConfig {
  /** Man-days per story point. Finite and > 0. */
  mdPerSp: number;
}

/**
 * A project name hidden from the Burn view (`AppState.burnArchive`, schema
 * v16): its burn no longer needs watching. Its stories still match the name,
 * so they do not fall into "unmatched"; they are only left out of the burn
 * rows, totals, hero and chart. Compared by `projectNameKey`.
 */
export interface BurnArchiveEntry {
  /** The project name as the ledger showed it, trimmed and whitespace-collapsed. */
  projectName: string;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

export interface NameRef {
  /** `projectNameKey(name)`. */
  key: string;
  /** The display spelling: the standard name, else the most used spelling. */
  name: string;
}

export type MatchRule =
  | 'own-tag'
  | 'own-tags-parent'
  | 'mapped'
  | 'inherited'
  | 'prefix'
  | 'ambiguous'
  | 'set-aside'
  | 'unmatched';

export interface StoryMatch {
  storyId: string;
  /** `NameRef.key`, or null for ambiguous / unmatched. */
  nameKey: string | null;
  rule: MatchRule;
  /**
   * For ambiguous: the names it could be. For prefix: the tag that matched. For
   * mapped and set-aside, and inherited through an ancestor's tag rule: the
   * rule's tag.
   */
  candidates: string[];
  /** For inherited / own-tags-parent: the ancestor that decided. */
  decidedBy: string | null;
}

/**
 * One distinct SET of tags carried by unmatched stories. A story sits in
 * exactly one set, so the rows add up: per-tag rows counted a story with three
 * tags three times, and printed each co-tag as if it alone held the effort.
 */
export interface UnmatchedTagSet {
  /** The set's tags as the first story spells them, ordered by name. */
  tags: string[];
  stories: number;
  sizedStories: number;
  md: number;
}

/** What one tag rule decided in one import. */
export interface TagRuleUse {
  tag: string;
  projectName: string | null;
  /** `projectNameKey(projectName)`, or null for not project work. */
  nameKey: string | null;
  /** The project name no longer exists: the rule decided nothing. */
  stale: boolean;
  /** Stories it decided, directly or through an ancestor. */
  stories: number;
  md: number;
}

export interface MatchReport {
  /** One per live (non-Removed) User Story, in export order. */
  matches: StoryMatch[];
  ambiguous: StoryMatch[];
  byPrefix: StoryMatch[];
  /** Unmatched stories that carry tags, by their set of tags, most MD first. */
  unmatchedTagSets: UnmatchedTagSet[];
  /** Unmatched stories with no tags at all; in no set. */
  untagged: number;
  /** Stories a rule set aside as not project work. Counted nowhere, like unmatched. */
  setAside: { stories: number; sizedStories: number; md: number };
  /** One per tag rule given, in the given order: what it decided. */
  tagRules: TagRuleUse[];
  /** Names no story matched. */
  unusedNames: NameRef[];
}

// ---------------------------------------------------------------------------
// Effort, burn, forecast
// ---------------------------------------------------------------------------

export type StoryProgress = 'done' | 'in-flight' | 'not-started' | 'removed';

export interface NameEffort {
  nameKey: string;
  /** Live stories matched to the name. */
  stories: number;
  /** Of those, how many carry an Effort. */
  sized: number;
  /** Sum of Effort over live sized stories: the DevOps backlog estimate. */
  backlogMD: number;
  burnedMD: number;
  inFlightMD: number;
  notStartedMD: number;
}

/** A Monday, the MD closed that week, and the running total. */
export interface WeekPoint {
  week: IsoDate;
  md: number;
  cumulative: number;
}

/** One past import's burned total, for the rate fallback. */
export interface BurnSample {
  at: IsoDate;
  burnedMD: number;
}

export type RateBasis = 'closed-dates' | 'import-history' | 'none';

export interface BurnRate {
  /** MD per week, or null when there is no basis for one. */
  mdPerWeek: number | null;
  basis: RateBasis;
  /** Weeks the rate is averaged over (4 for closed dates). */
  windowWeeks: number;
  from: IsoDate | null;
  to: IsoDate | null;
}

export interface Forecast {
  remainingMD: number;
  /** asOf + remaining / rate. Null when there is no rate or it is 0: never a date. */
  finish: IsoDate | null;
  /** The latest end date among the group's plans. */
  planEnd: IsoDate | null;
  /** Whole weeks, finish - planEnd; positive = late. Null when either is null. */
  slipWeeks: number | null;
}

export interface DeliveryGroup {
  /** Stable across renders: derived from the sorted member ids. */
  id: string;
  /** The group's name keys, joined for display by the view. */
  nameKeys: string[];
  projectIds: ID[];
  planIds: string[];
}

export interface GroupTotalsInput {
  group: DeliveryGroup;
  efforts: Map<string, NameEffort>;
  /**
   * projectId -> QUOTED man-days (`quotedMDByProject`: the client Estimate in MD,
   * not the planned `projectMD` the name suggests). Absent = no quote.
   */
  projectMD: Map<ID, number>;
  /** The projects, to drop archived and descoped from the quote. */
  projects: Pick<Project, 'id' | 'archived' | 'descoped'>[];
  plans: PlanProject[];
  /** The group's live matched stories, for the weekly burn. */
  stories: DevopsItem[];
  asOf: IsoDate;
  history?: BurnSample[];
}

export interface GroupTotals {
  groupId: string;
  /** Null when no live quotation in the group has a quote (or it has none: a plan nobody linked). */
  quotedMD: number | null;
  effort: Omit<NameEffort, 'nameKey'>;
  /** quoted - backlog; positive = room left in the quote. Null without a quote. */
  headroomMD: number | null;
  rate: BurnRate;
  forecast: Forecast;
  actual: WeekPoint[];
  planned: WeekPoint[];
  /** Planned cumulative MD on asOf, to the day (burn.ts plannedTo); null with no dated leaf. */
  plannedToDateMD: number | null;
}

/** One quotation of a name, as `burnByEstimate` reads it. */
export interface EstimateQuotation {
  id: ID;
  /** 'YYYY-MM' months the estimate covers: its period, and its place in the order. */
  estimateMonths: string[];
  descoped: boolean;
  /** Quoted man-days (`quotedMDByProject`). Null with no quote. */
  quotedMD: number | null;
}

/**
 * used up     the quote is drawn down exactly, nothing past it
 * in use      some burn, less than the quote
 * not started no burn reached it yet
 * over        the last estimate that takes burn, with burn past every quote
 * no Estimate no quoted MD: takes no burn
 * descoped    out of the quote: takes no burn
 */
export type EstimateStatus =
  | 'used up'
  | 'in use'
  | 'not started'
  | 'over'
  | 'no Estimate'
  | 'descoped';

/** The burn drawn from one quotation. */
export interface EstimateBurn {
  projectId: ID;
  /** Its period: the valid 'YYYY-MM' keys of `estimateMonths`, sorted. */
  months: string[];
  descoped: boolean;
  /** Null with no quote, and always null when descoped (out of the quote, as in groupTotals). */
  quotedMD: number | null;
  /** Burn drawn from it, overrun included on the last one. 0 when it takes no burn. */
  usedMD: number;
  /** max(0, quoted - used). Null with no quote. */
  remainingMD: number | null;
  /** used - quoted when burn ran past every estimate; only ever on the last that takes burn. */
  overMD: number;
  /** used / quoted x 100. Null with no quote or a quote of 0. */
  pct: number | null;
  status: EstimateStatus;
}

/** A name's Burned drawn across its quotations: used + unallocated = burned. */
export interface EstimateBurnSplit {
  /** One per quotation passed, in estimate date order. */
  estimates: EstimateBurn[];
  /** The whole burn when no quotation can take any (none has quoted MD), else 0. */
  unallocatedMD: number;
}
