// The Plans page's one model: the latest DevOps extract (and, with planning on,
// the latest plan export) read against the cockpit's quotations, folded into
// delivery groups.
//
// EVERY NUMBER HERE IS THE ENGINE'S. This file composes src/engine/devopsMatch.ts
// and src/engine/burn.ts and decides only presentation: which groups come first,
// what a group is called, what counts as "over quote". src/domain/plan.ts is the
// specification of the sources, the match rules and the groups.
//
// ONE MODEL FOR THE VIEWS AND THE HERO, built once per change of its inputs. The
// hero, the burn ledger and the matching report all read the same groups, so
// they cannot disagree about which group is over its quote or how many stories
// matched nothing.
//
// STORY POINTS BECOME MAN-DAYS HERE, ONCE. DevOps `Effort` is story points;
// every item is multiplied by `deliveryConfig.mdPerSp` before matching and
// before any sum, history included, so everything downstream -- ledger, strip,
// chart, hero, matching report -- is man-days and compares with the quotes. The
// raw story points are kept beside them (`PlanGroupRow.sp`, `StoryLine.sp`) so
// a figure can be checked against DevOps itself.
//
// PLANNING OFF (plansFeatures.ts): plan exports and plan links are ignored, so
// every group is exactly one project name. With it on, links join names and
// plans into larger groups as before.
//
// THE IMPORT HISTORY FEEDS THE RATE FALLBACK. Without a Closed Date column, the
// only way to a burn rate is two extracts a week or more apart, so every stored
// DevOps import is matched again with today's names and summed per group. That
// is at most 26 extracts of ~1,200 items -- cheap, and it means renaming a
// project re-reads history under the new name instead of losing it.
//
// EVERY QUOTED NAME IS A GROUP: DevOps effort is attributed by name, so a
// quotation with stories still burns and still has headroom. One with no
// stories (and, with planning on, no plan) is "quiet".
//
// ARCHIVED NAMES (`burnArchive`) are split out into `archived`: their burn no
// longer needs watching. Their stories still match them -- archiving is not
// "unmatched" -- but they are in no row, total, hero figure or chart.
//
// ORDER: quoted groups first, most over its quote first (smallest headroom,
// a group with no quote after every group with one), then by label. With
// planning on, the worst forecast slip still leads. Then the plans nobody has
// linked.
//
// THE PORTFOLIO counts live quoted groups that are not quiet.
//
// BURN PER ESTIMATE (`PlanGroupRow.estimates`) is the engine's `burnByEstimate`:
// the row's Burned (`totals.effort.burnedMD`) drawn down its quotations first
// estimate first, each quotation's size from `projectMD`. Computed for every
// row; whether it is shown is the view's call.

import type {
  DeliveryGroup,
  DevopsExport,
  DevopsItem,
  EstimateBurnSplit,
  GroupTotals,
  IsoDate,
  MatchReport,
  MatchRule,
  NameRef,
  PlanExport,
  PlanLink,
  PlanProject,
  PlanSources,
  SourceImport,
  TagRule,
} from '@/domain/plan';
import type { AppState, ID } from '@/domain/types';
import type { QuotedProject } from '@/domain/monitor';
import { projectNameKey } from '@/derive/projectNames';
import { burnByEstimate, deliveryGroups, effortByName, groupTotals } from '@/engine/burn';
import { matchNames, matchStories } from '@/engine/devopsMatch';
import { PLANNING_ENABLED } from './plansFeatures';

/** One story behind a group's figures: what "Stories behind these figures" lists. */
export interface StoryLine {
  id: string;
  title: string;
  state: string;
  /** DevOps Effort as exported: story points. Null when the story is not sized. */
  sp: number | null;
  /** sp x mdPerSp. Null when the story is not sized. */
  md: number | null;
  rule: MatchRule;
  /** The tag that decided (prefix, a tag rule) or the ancestor id (inherited); null for a name tag. */
  via: string | null;
}

export interface PlanGroupRow {
  group: DeliveryGroup;
  /** The group's project names, or its plans' names when no quotation is linked. */
  label: string;
  /** True when at least one quotation is in the group. */
  quoted: boolean;
  /**
   * A quotation group with no DevOps story (and no plan): nothing to read but
   * its quote. The ledger folds these into one line instead of a row each.
   */
  quiet: boolean;
  /** Its quotations, non-archived, in the cockpit's order. */
  projects: QuotedProject[];
  /** Its plans, in the export's order. Always empty with planning off. */
  plans: PlanProject[];
  totals: GroupTotals;
  /** Its DevOps backlog is bigger than its quote (headroom below zero). */
  overQuote: boolean;
  /** Its project names, for display and for archiving. Empty for a plan nobody linked. */
  names: string[];
  /** True when every one of its names is in `burnArchive`. Such rows are in `PlansModel.archived`. */
  archived: boolean;
  /** The same backlog and burned, in story points as DevOps holds them. */
  sp: { backlog: number; burned: number };
  /** Every live story counted in the group, in the extract's order. */
  stories: StoryLine[];
  /**
   * Its Burned drawn down its quotations first estimate first (burn.ts
   * `burnByEstimate`): one entry per quotation, in estimate date order.
   */
  estimates: EstimateBurnSplit;
}

export interface PlansPortfolio {
  groups: number;
  overQuote: number;
  stories: number;
  sized: number;
  backlogMD: number;
  burnedMD: number;
  remainingMD: number;
}

export interface PlansModel {
  /** The DevOps import's date, else today: what every figure is computed as of. */
  asOf: IsoDate;
  /** Always null with planning off. */
  planImport: SourceImport<PlanExport> | null;
  devopsImport: SourceImport<DevopsExport> | null;
  /** Always empty with planning off. */
  plans: PlanProject[];
  names: NameRef[];
  /** The tag rules in force (`AppState.tagRules`), whether or not an extract is imported. */
  rules: TagRule[];
  /** Null until a DevOps extract is imported. */
  report: MatchReport | null;
  /** The live groups (not archived), in display order. */
  groups: PlanGroupRow[];
  /** Groups whose names are all archived, by label. */
  archived: PlanGroupRow[];
  /**
   * Archive entries no group carries any more (the name was renamed, or its last
   * quotation removed). Listed so they can be restored, and so a name reused
   * later does not start hidden without a trace.
   */
  archivedOrphans: string[];
  /** Man-days per story point, as applied to every MD figure in this model. */
  mdPerSp: number;
  /** PLANNING_ENABLED, so a view reads it from the model it already has. */
  planning: boolean;
  /** Links whose plan is not in the latest export. Always empty with planning off. */
  staleLinks: PlanLink[];
  /**
   * Names stories matched that no live quotation carries (a standard name
   * whose quotations are all archived, say). Their effort is in no group, so
   * the matching report must not call it attributed.
   */
  orphans: { key: string; name: string; stories: number; backlogMD: number }[];
  portfolio: PlansPortfolio;
}

export interface PlansModelInput {
  sources: PlanSources | null;
  /**
   * What the model reads of the data: the Monitor feed (src/domain/monitor.ts).
   * A project is only its quoted fields, so nothing here can reach a rate.
   */
  state: Pick<
    AppState,
    'projectNames' | 'planLinks' | 'tagRules' | 'deliveryConfig' | 'burnArchive'
  > & {
    projects: QuotedProject[];
  };
  /**
   * Quoted man-days per project id: the feed's `quotedMD`, the client Estimate in
   * MD (`quotedMDByProject` on the server). A project with no quote is absent.
   */
  projectMD: Map<ID, number>;
  /** 'YYYY-MM-DD', used only when there is no DevOps import. */
  today: IsoDate;
  /**
   * Overrides PLANNING_ENABLED. Only the tests of the parked Timeline and Links
   * views pass it, so they keep exercising those views while the page hides them.
   */
  planning?: boolean;
}

const isoDay = (timestamp: string): IsoDate => timestamp.slice(0, 10);

const byId = (items: DevopsItem[]): Map<string, DevopsItem> => new Map(items.map((i) => [i.id, i]));

/** Effort in man-days: story points x the factor. The one conversion point. */
export function toManDays(items: DevopsItem[], mdPerSp: number): DevopsItem[] {
  if (mdPerSp === 1) return items;
  return items.map((i) => (i.effort === null ? i : { ...i, effort: i.effort * mdPerSp }));
}

/** A factor the store would refuse never reaches a sum: fall back to 1. */
function safeFactor(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1;
}

/** Burned MD per name key, for one past extract (its items already in man-days). */
function burnedByName(
  items: DevopsItem[],
  names: NameRef[],
  rules: AppState['tagRules'],
): Map<string, number> {
  const report = matchStories(items, names, rules);
  const out = new Map<string, number>();
  for (const [key, effort] of effortByName(items, report)) out.set(key, effort.burnedMD);
  return out;
}

/** What decided a match, for the stories list: a tag, an ancestor, or nothing (a name tag). */
function viaOf(rule: MatchRule, candidates: string[], decidedBy: string | null): string | null {
  if (rule === 'prefix' || rule === 'mapped') return candidates[0] ?? null;
  if (rule === 'inherited' || rule === 'own-tags-parent') return decidedBy;
  return null;
}

export function buildPlansModel({
  sources,
  state,
  projectMD,
  today,
  planning = PLANNING_ENABLED,
}: PlansModelInput): PlansModel {
  const planImport = planning ? (sources?.plan ?? null) : null;
  const devopsImport = sources?.devops ?? null;
  const plans = planImport?.payload.projects ?? [];
  const links = planning ? state.planLinks : [];
  const asOf = devopsImport ? isoDay(devopsImport.importedAt) : today;
  const mdPerSp = safeFactor(state.deliveryConfig?.mdPerSp);

  const names = matchNames(state.projectNames, state.projects);
  const nameByKey = new Map(names.map((n) => [n.key, n.name]));
  const rawItems = devopsImport?.payload.items ?? [];
  const items = toManDays(rawItems, mdPerSp);
  // Today's tag rules apply to every import, past ones included, so a rule
  // moves the burn history with the backlog and the rate never jumps on the
  // day a rule is made. Matching never reads Effort, so one report serves the
  // man-day and the story-point sums alike.
  const report = devopsImport ? matchStories(items, names, state.tagRules) : null;
  const efforts = report ? effortByName(items, report) : new Map();
  const effortsSp = report ? effortByName(rawItems, report) : new Map();
  const itemById = byId(items);
  const rawById = byId(rawItems);

  // Burned per name key at each past import, oldest first, for the rate fallback.
  const history = (sources?.history.devops ?? [])
    .map((imp) => ({
      at: isoDay(imp.importedAt),
      burned: burnedByName(toManDays(imp.payload.items, mdPerSp), names, state.tagRules),
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

  const planIds = new Set(plans.map((p) => p.id));
  // Stale means "left the export": with no export imported there is nothing
  // for a link to have left, so none is stale.
  const staleLinks = planImport ? links.filter((l) => !planIds.has(l.planId)) : [];
  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const planById = new Map(plans.map((p) => [p.id, p]));
  const archivedKeys = new Set((state.burnArchive ?? []).map((a) => projectNameKey(a.projectName)));

  const rows: PlanGroupRow[] = deliveryGroups(links, plans, state.projects).map((group) => {
    const keys = new Set(group.nameKeys);
    const matched = report
      ? report.matches.filter((m) => m.nameKey !== null && keys.has(m.nameKey))
      : [];
    const stories = matched
      .map((m) => itemById.get(m.storyId))
      .filter((s): s is DevopsItem => s !== undefined);
    const storyLines: StoryLine[] = matched.flatMap((m) => {
      const raw = rawById.get(m.storyId);
      if (!raw) return [];
      return [
        {
          id: raw.id,
          title: raw.title,
          state: raw.state,
          sp: raw.effort,
          md: raw.effort === null ? null : raw.effort * mdPerSp,
          rule: m.rule,
          via: viaOf(m.rule, m.candidates, m.decidedBy),
        },
      ];
    });
    const sp = group.nameKeys.reduce(
      (acc, k) => {
        const e = effortsSp.get(k);
        return e ? { backlog: acc.backlog + e.backlogMD, burned: acc.burned + e.burnedMD } : acc;
      },
      { backlog: 0, burned: 0 },
    );
    const totals = groupTotals({
      group,
      efforts,
      projectMD,
      projects: state.projects,
      plans,
      stories,
      asOf,
      history: history.map((h) => ({
        at: h.at,
        burnedMD: group.nameKeys.reduce((sum, k) => sum + (h.burned.get(k) ?? 0), 0),
      })),
    });
    const groupProjects = group.projectIds
      .map((id) => projectById.get(id))
      .filter((p): p is QuotedProject => p !== undefined);
    const groupPlans = group.planIds
      .map((id) => planById.get(id))
      .filter((p): p is PlanProject => p !== undefined);
    const quoted = groupProjects.length > 0;
    const quiet = quoted && groupPlans.length === 0 && totals.effort.stories === 0;
    const rowNames = group.nameKeys.map((k) => nameByKey.get(k) ?? k);
    const label = quoted ? rowNames.join(' · ') : groupPlans.map((p) => p.name).join(' · ');
    const overQuote = quoted && (totals.headroomMD ?? 0) < 0;
    const archived = group.nameKeys.length > 0 && group.nameKeys.every((k) => archivedKeys.has(k));
    return {
      group,
      label,
      quoted,
      quiet,
      projects: groupProjects,
      plans: groupPlans,
      totals,
      overQuote,
      names: rowNames,
      archived,
      sp,
      stories: storyLines,
      estimates: burnByEstimate(
        groupProjects.map((p) => ({
          id: p.id,
          estimateMonths: p.estimateMonths,
          descoped: p.descoped,
          quotedMD: projectMD.get(p.id) ?? null,
        })),
        totals.effort.burnedMD,
      ),
    };
  });

  rows.sort((a, b) => {
    if (a.quoted !== b.quoted) return a.quoted ? -1 : 1;
    const sa = a.totals.forecast.slipWeeks;
    const sb = b.totals.forecast.slipWeeks;
    if (planning && sa !== sb) {
      if (sa === null) return 1;
      if (sb === null) return -1;
      return sb - sa;
    }
    const ha = a.totals.headroomMD ?? Infinity;
    const hb = b.totals.headroomMD ?? Infinity;
    if (ha !== hb) return ha - hb;
    return a.label.localeCompare(b.label);
  });

  const live = rows.filter((r) => !r.archived);
  const archived = rows.filter((r) => r.archived).sort((a, b) => a.label.localeCompare(b.label));
  const readRows = live.filter((r) => r.quoted && !r.quiet);
  const portfolio: PlansPortfolio = {
    groups: readRows.length,
    overQuote: readRows.filter((r) => r.overQuote).length,
    stories: readRows.reduce((s, r) => s + r.totals.effort.stories, 0),
    sized: readRows.reduce((s, r) => s + r.totals.effort.sized, 0),
    backlogMD: readRows.reduce((s, r) => s + r.totals.effort.backlogMD, 0),
    burnedMD: readRows.reduce((s, r) => s + r.totals.effort.burnedMD, 0),
    remainingMD: readRows.reduce(
      (s, r) => s + Math.max(0, r.totals.effort.backlogMD - r.totals.effort.burnedMD),
      0,
    ),
  };

  const grouped = new Set(rows.flatMap((r) => r.group.nameKeys));
  const archivedOrphans = (state.burnArchive ?? [])
    .filter((a) => !grouped.has(projectNameKey(a.projectName)))
    .map((a) => a.projectName)
    .sort((a, b) => a.localeCompare(b));
  const orphans = [...efforts.values()]
    .filter((e) => e.stories > 0 && !grouped.has(e.nameKey))
    .map((e) => ({
      key: e.nameKey,
      name: nameByKey.get(e.nameKey) ?? e.nameKey,
      stories: e.stories,
      backlogMD: e.backlogMD,
    }));

  return {
    asOf,
    planImport,
    devopsImport,
    plans,
    names,
    rules: state.tagRules,
    report,
    groups: live,
    archived,
    archivedOrphans,
    mdPerSp,
    planning,
    staleLinks,
    orphans,
    portfolio,
  };
}
