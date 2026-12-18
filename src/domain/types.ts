// Canonical domain model for the Q3.26 Unified Foundry Resource & Contract Cockpit.
// Flat AppState with two sparse cell collections (allocations, estimates): a missing
// cell means 0. All cross-references are by string id (nanoid).

export type ID = string;
export type MonthKey = string; // 'YYYY-MM' (sortable), e.g. '2026-07'
export type WeekIndex = 1 | 2 | 3 | 4; // month-relative week, NOT ISO
export type WeekKey = string; // `${MonthKey}-W${WeekIndex}`, e.g. '2026-07-W3'
export type Area = string; // 'Platform' | 'Delivery' (open for growth; see period.ts AREAS)

// Generated from the funding_source lookup table in db/schema.sql, where the
// foreign key on project.funding_source enforces the same set. See
// scripts/gen-types.mjs. Re-exported here because this is where callers expect it.
import type { FundingSource } from './generated';
export type { FundingSource };

// Type-only and circular with plan.ts (which imports ID, Project from here):
// both imports are erased, so nothing loads in a cycle.
import type { BurnArchiveEntry, DeliveryConfig, PlanLink, TagRule } from './plan';
export type { PlanLink };

/**
 * Advanced (opt-in) dual-funding split. When present on a project, its cost is
 * divided between the project's primary `fundingSource` and this `secondarySource`:
 * the secondary takes `secondaryPct` % of the cost, the primary the remainder.
 * `secondaryPct` is a manual input in [0, 100]. `secondarySource` must differ
 * from the primary. Absent (null) => the whole cost sits on the primary source.
 */
export interface FundingSplit {
  secondarySource: FundingSource;
  secondaryPct: number; // 0..100 — share of cost attributed to secondarySource
}

/** The quarter horizon held in state. `months` is exactly 3, chronological. */
export interface Period {
  label: string; // 'Q3.26'
  months: MonthKey[]; // ['2026-07','2026-08','2026-09']
}

export interface SkillProfile {
  id: ID;
  name: string; // 'Solution Architect', 'Platform Engineer', ...
  premiumFlex: boolean; // true => flex tier bills flexPremiumRate
  order: number; // heatmap / list order
}

export interface Resource {
  id: ID;
  name: string; // 'Ada Whitfield'
  area: Area; // grouping band in the capacity grid
  skillProfileId: ID;
  order: number;
}

/** A T1 weekly capacity cell. Sparse: only stored when fte > 0. */
export interface Allocation {
  resourceId: ID;
  weekKey: WeekKey;
  fte: number; // >= 0, fractional allowed (0, 0.5, 1, ...)
}

/**
 * Roster membership: this person is staffed in this quarter. `Resource` is the
 * PERSON (name, area, skill — all global); this says which quarters they are on
 * the team for. Mirrors `woByQuarter`/`project_wo`, which says the same kind of
 * thing about a project and a Work Order: a quarter PRESENT here staffs them,
 * ABSENT means they are not on it.
 *
 * NOT DERIVED from the allocation cells, even though those already carry the
 * month in their `weekKey`: `allocations` is SPARSE and a missing cell means
 * 0 FTE, so "on the roster this quarter, at 0 FTE" — a real state, and the one
 * you are in the moment you add someone — has no representation in it. Deriving
 * membership from "has at least one allocation" would make clearing a person's
 * last cell silently unstaff them.
 *
 * INVARIANT: an Allocation may exist only for a (resourceId, quarter) that has a
 * row here. Enforced in src/state/slices/capacity.ts, NOT by the schema, which
 * cannot express `quarterKeyOf(week_key)` as a foreign key. See the header of
 * db/migrations/0003_resource_quarter.sql for why no trigger enforces it either.
 */
export interface ResourceQuarter {
  resourceId: ID;
  quarterKey: string; // 'Q3.26' — unconstrained, as project_wo.quarter_key is
}

export interface Project {
  id: ID;
  name: string;
  /** Free-text description of the project's scope/intent (may be empty). Shown
   * and edited from the Project Estimates card's description popup. */
  description: string;
  order: number;
  /** ISO-8601 timestamp of when the project was created. Drives newest-first
   * ordering and the "Created …" label in the estimates view. */
  createdAt: string;
  fundingSource: FundingSource; // primary funding source
  /**
   * Advanced dual-funding split, opt-in per project. null => single-source
   * (whole cost on `fundingSource`). See FundingSplit.
   */
  fundingSplit: FundingSplit | null;
  /**
   * This project's own estimate horizon — the months its T4 grid shows and the
   * quarters its per-quarter WO assignment spans. Chronological, non-empty.
   * Independent per project (one project may run Jul–Dec while another runs
   * only Jul–Sep). The global roll-ups use the union across all projects.
   */
  estimateMonths: MonthKey[];
  /**
   * Per-calendar-quarter Work Order assignment: quarterKey ('Q3.26') -> sowCode.
   * A quarter PRESENT in the map is CONTRACTED to that WO for that quarter;
   * a quarter ABSENT is pipeline (estimated, not yet contracted).
   */
  woByQuarter: Record<string, string>;
  /** True => excluded from BOTH demand AND cost entirely (was priced, removed from scope). */
  descoped: boolean;
  clientEstimate: number | null; // € value shared with the client (manual); computed cost is the "actual"
  /**
   * DESCOPED projects only: the WO code this project's `clientEstimate` is
   * CREDITED against (money granted on another WO, to be applied to this one).
   * When set to an existing WO, the credit REDUCES that WO's contracted value
   * (attributed to the WO's billing quarter) instead of reducing pipeline — so
   * the descoped estimate no longer appears as removed pipeline opportunity.
   * null => default: the descoped estimate reduces net pipeline. Ignored for
   * non-descoped projects.
   */
  creditWo: string | null;
  /**
   * Shelved: kept in the store, excluded from EVERY figure — no demand, no gap,
   * no cost, no pipeline, no contracted value — and left out of the global
   * `estimateMonths` union. Reversible, and un-archiving restores the project
   * exactly, because archiving changes nothing else about it.
   *
   * NOT A SECOND `descoped`, and the difference is money. Descoped is a
   * commercial state: the project was priced, the scope was removed, and its
   * `clientEstimate` still lands as a NEGATIVE adjustment — a credit against
   * `creditWo`, or a reduction of net pipeline. So recording a project that
   * simply never happened as descoped does not zero it, it SUBTRACTS it.
   * Archived contributes nothing in either direction.
   *
   * The two are orthogonal, not exclusive. A project may be both, and
   * ARCHIVED WINS everywhere, because "not in the plan at all" is the stronger
   * statement — `src/engine/cost.ts`'s descoped phase skips archived projects
   * for that reason.
   */
  archived: boolean;
  /**
   * Where a person placed this project in the Project Estimates list, by hand.
   * `null` = never placed. Read ONLY by that page's Manual sort
   * (src/views/Demand/manualOrder.ts), which lists unranked projects first,
   * newest first, then ranked ones ascending.
   *
   * NOT `order`, and the difference is money: `order` is the walk
   * `src/engine/cost.ts` takes to decide which projects cross the baseline
   * budget and bill at flex, so a display order written there reprices projects
   * nobody touched. Nothing in the engine reads this field.
   *
   * One global order rather than one per section: the page's sections are per
   * QUARTER, so a project moves between them as WOs are assigned, and a single
   * rank keeps its relative place wherever it is listed.
   */
  manualRank: number | null;
}

/** A T4 role row (Project × Role). Carries a display label + the resolved skill. */
export interface EstimateRow {
  id: ID;
  projectId: ID;
  roleLabel: string; // display label from the sheet, e.g. 'Release Coordinator'
  skillProfileId: ID; // what the engine actually sums (mapping resolved at authoring)
  order: number;
  /**
   * Flat €/day rate override for every cell in this row.
   * - null  => auto tiered rate (enters the quarter's baseline pool when contracted,
   *   sized by `RateConfig.baselineThresholdMD`).
   * - number => bills FLAT at this rate; EXCLUDED from the baseline pool (no baseline discount).
   */
  rateOverride: number | null;
}

/** A T4 monthly estimate cell. Sparse: only stored when fte > 0. */
export interface Estimate {
  rowId: ID; // -> EstimateRow.id
  monthKey: MonthKey;
  fte: number; // >= 0, fractional
}

/**
 * A Work Order (still `Sow` in code and `sow` in the schema). Its contract value
 * is derived on the Contract page as the client ESTIMATE of the project-quarters
 * contracted to it, less any descoped credit against it
 * (src/derive/contractOfficial.ts: `override ?? (estimateComputed − credit)`);
 * `overrideValue` wins when set. Not the priced FTE × rate cost — that is the
 * engine's internal Actual.
 *
 * `label`, `overrideValue`, `owner`, `startDate` and `endDate` are OPTIONAL, and
 * absent and null read the same: db/snapshot.ts omits a NULL column rather than
 * emitting null, so a round trip presents them absent.
 */
export interface Sow {
  code: string; // 'SOW-B2'
  label?: string;
  overrideValue?: number | null; // manual contract value; when set, overrides the computed sum
  order: number;
  /** Who answers for the WO. Free text, trimmed, at most SOW_OWNER_MAX_LENGTH. */
  owner?: string | null;
  /** First day of the WO's term, ISO 'YYYY-MM-DD'. */
  startDate?: string | null;
  /**
   * Last day of the WO's term, ISO 'YYYY-MM-DD'. The WO is CLOSED once this is
   * in the past (src/derive/workOrderTerm.ts); none = open. Never before
   * `startDate` when both are set. Annotation only — the engine reads none of
   * these three.
   */
  endDate?: string | null;
}

/**
 * The rate card.
 *
 * NO FIGURE IS QUOTED ANYWHERE IN THIS BLOCK, deliberately. Every field below is
 * DATA — editable in Data & Settings and different in every environment — so a
 * number here documents nothing and commits a real day rate to a repository
 * whose seed is served publicly. `src/engine/cost.ts`'s header refuses the
 * threshold figure on the same grounds. The demo card is `db/seed.sql`; the live
 * one exists only in the store, which is gitignored.
 */
export interface RateConfig {
  currency: string; // 'EUR'
  baselineThresholdMD: number; // man-days per quarter billed at the baseline rate
  baselineRate: number; // €/day, all roles, within the baseline pool
  /**
   * LEGACY flex rates — apply to projects created BEFORE the rate cutoff
   * (see RATE_CUTOFF_ISO in ./rates). Retained unchanged so old projects keep
   * their original figures.
   */
  flexSimpleRate: number; // €/day, non-premium roles, flex tier — legacy/pre-cutoff
  flexPremiumRate: number; // €/day, premium roles, flex tier — legacy/pre-cutoff
  /**
   * NEW flex rates — apply to projects created ON/AFTER the rate cutoff. Derived
   * from the correct USD→EUR conversion of the source day rates, taken at the
   * highest euros-per-dollar rate over Dec 2025–Aug 2026. The source rates are
   * themselves commercial figures and are not written here either.
   */
  newFlexSimpleRate: number; // €/day, non-premium roles, flex tier — post-cutoff
  newFlexPremiumRate: number; // €/day, premium roles, flex tier — post-cutoff
}

export interface BusinessDayOverride {
  monthKey: MonthKey;
  businessDays: number; // overrides the computed Mon–Fri count
}

/**
 * One entry on the project-name masterdata: a name a project is SUPPOSED to be
 * called by ('Upload Hub' — never 'Upload Hub - Q4.26'; the quarters, the WO and
 * the funding tell two tranches apart, not the name).
 *
 * NAMES ONLY, and nothing points at one: `Project.name` stays free text and is
 * compared to this list by value (src/derive/projectNames.ts). A project whose
 * name is not on it is allowed, and marked. Trimmed, non-empty and unique
 * ignoring case — src/state/validation.ts, the slice and the schema all say so.
 */
export interface ProjectName {
  id: ID;
  name: string;
}

export interface AppState {
  schemaVersion: number; // current = CURRENT_SCHEMA_VERSION (domain/schemaVersion.ts)
  /**
   * The DEFAULT capacity quarter: the month set the engine's roll-ups fall back
   * to, `addProject`'s starting horizon, and the floor `unionEstimateMonths`
   * applies when there are no projects. Exactly 3 months, pinned by both
   * validators.
   *
   * It is NOT "the quarter capacity lives in" any more — `resourceQuarters` gave
   * the roster its own dimension, and the views drive off the selected quarter
   * rather than this. It stayed Q3.26 while that was the only staffed quarter;
   * it is a default now, not a limit.
   */
  period: Period;
  /** Global estimate horizon: the union of every project's own `estimateMonths`
   * (floored to `period.months` when there are no projects). Chronological,
   * de-duplicated. Auto-maintained by the store — the per-project horizons are
   * the source of truth; this cache drives the cross-project roll-ups
   * (demand-by-skill, contract/pipeline tables, business-day overrides). */
  estimateMonths: MonthKey[];
  skillProfiles: SkillProfile[];
  resources: Resource[];
  allocations: Allocation[]; // sparse
  resourceQuarters: ResourceQuarter[]; // roster membership, one row per (person, quarter)
  projects: Project[];
  estimateRows: EstimateRow[];
  estimates: Estimate[]; // sparse
  sows: Sow[];
  rateConfig: RateConfig;
  businessDayOverrides: BusinessDayOverride[];
  /** The standard project names, in the order they were added (schema v14). */
  projectNames: ProjectName[];
  /** Quotation <-> plan links, many-to-many (schema v15). The plans themselves are not state: src/domain/plan.ts. */
  planLinks: PlanLink[];
  /** DevOps tag -> project name rulings made in the matching report (schema v15): src/domain/plan.ts `TagRule`. */
  tagRules: TagRule[];
  /** How DevOps story points convert to man-days (schema v16): src/domain/plan.ts `DeliveryConfig`. */
  deliveryConfig: DeliveryConfig;
  /** Project names hidden from the Burn view (schema v16): src/domain/plan.ts `BurnArchiveEntry`. */
  burnArchive: BurnArchiveEntry[];
  meta: { appName: string; createdAt: string; updatedAt: string };
}
