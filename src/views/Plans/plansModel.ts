// The Plans page's one model: the latest plan export and DevOps extract, read
// against the cockpit's quotations and links, folded into delivery groups.
//
// EVERY NUMBER HERE IS THE ENGINE'S. This file composes src/engine/devopsMatch.ts
// and src/engine/burn.ts and decides only presentation: which groups come first,
// what a group is called, what counts as "at risk". src/domain/plan.ts is the
// specification of the sources, the match rules and the groups.
//
// ONE MODEL FOR THE THREE VIEWS AND THE HERO, built once per change of its
// inputs. The hero, the burn ledger and the matching report all read the same
// groups, so they cannot disagree about which group is late or how many stories
// matched nothing.
//
// THE IMPORT HISTORY FEEDS THE RATE FALLBACK. Without a Closed Date column, the
// only way to a burn rate is two extracts a week or more apart, so every stored
// DevOps import is matched again with today's names and summed per group. That
// is at most 26 extracts of ~1,200 items -- cheap, and it means renaming a
// project re-reads history under the new name instead of losing it.
//
// EVERY QUOTED NAME IS A GROUP, linked to a plan or not: DevOps effort is
// attributed by name, so a quotation with stories and no plan still burns and
// still has headroom. One with neither stories nor plans is "quiet".
//
// ORDER: quoted groups first, worst forecast slip first (a group with no
// forecast after every group with one), ties broken by headroom, smallest
// first, then by label; then the plans nobody has linked, which carry a
// schedule and no effort and so cannot be late against anything. Quiet groups
// sort among the quoted ones by the same rule (they have no slip and their
// whole quote as headroom, so they land last of them).
//
// THE PORTFOLIO counts quoted groups that are not quiet: the hero's "3 of 6
// groups at risk" is about groups with something to read.

import type {
  DeliveryGroup,
  DevopsExport,
  DevopsItem,
  GroupTotals,
  IsoDate,
  MatchReport,
  NameRef,
  PlanExport,
  PlanLink,
  PlanProject,
  PlanSources,
  SourceImport,
  TagRule,
} from '@/domain/plan';
import type { AppState, ID, Project } from '@/domain/types';
import { deliveryGroups, effortByName, groupTotals } from '@/engine/burn';
import { matchNames, matchStories } from '@/engine/devopsMatch';

export interface PlanGroupRow {
  group: DeliveryGroup;
  /** The group's project names, or its plans' names when no quotation is linked. */
  label: string;
  /** True when at least one quotation is in the group, linked to a plan or not. */
  quoted: boolean;
  /**
   * A quotation group with no plan and no DevOps story: nothing to read but
   * its quote. The ledger folds these into one line instead of a row each.
   */
  quiet: boolean;
  /** Its quotations, non-archived, in the cockpit's order. */
  projects: Project[];
  /** Its plans, in the export's order. */
  plans: PlanProject[];
  totals: GroupTotals;
  /** Late against its plans, or its DevOps backlog is bigger than its quote. */
  atRisk: boolean;
}

export interface PlansPortfolio {
  groups: number;
  atRisk: number;
  stories: number;
  sized: number;
  backlogMD: number;
  burnedMD: number;
  remainingMD: number;
}

export interface PlansModel {
  /** The DevOps import's date, else today: what every forecast is computed as of. */
  asOf: IsoDate;
  planImport: SourceImport<PlanExport> | null;
  devopsImport: SourceImport<DevopsExport> | null;
  plans: PlanProject[];
  names: NameRef[];
  /** The tag rules in force (`AppState.tagRules`), whether or not an extract is imported. */
  rules: TagRule[];
  /** Null until a DevOps extract is imported. */
  report: MatchReport | null;
  groups: PlanGroupRow[];
  /** Links whose plan is not in the latest export. */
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
  state: Pick<AppState, 'projects' | 'projectNames' | 'planLinks' | 'tagRules'>;
  /** computeCost(state).projectMD. */
  projectMD: Map<ID, number>;
  /** 'YYYY-MM-DD', used only when there is no DevOps import. */
  today: IsoDate;
}

const isoDay = (timestamp: string): IsoDate => timestamp.slice(0, 10);

const liveStories = (items: DevopsItem[]): Map<string, DevopsItem> =>
  new Map(items.map((i) => [i.id, i]));

/** Burned MD per name key, for one past extract. */
function burnedByName(
  payload: DevopsExport,
  names: NameRef[],
  rules: AppState['tagRules'],
): Map<string, number> {
  const report = matchStories(payload.items, names, rules);
  const out = new Map<string, number>();
  for (const [key, effort] of effortByName(payload.items, report)) out.set(key, effort.burnedMD);
  return out;
}

export function buildPlansModel({ sources, state, projectMD, today }: PlansModelInput): PlansModel {
  const planImport = sources?.plan ?? null;
  const devopsImport = sources?.devops ?? null;
  const plans = planImport?.payload.projects ?? [];
  const asOf = devopsImport ? isoDay(devopsImport.importedAt) : today;

  const names = matchNames(state.projectNames, state.projects);
  const nameByKey = new Map(names.map((n) => [n.key, n.name]));
  const items = devopsImport?.payload.items ?? [];
  // Today's tag rules apply to every import, past ones included, so a rule
  // moves the burn history with the backlog and the rate never jumps on the
  // day a rule is made.
  const report = devopsImport ? matchStories(items, names, state.tagRules) : null;
  const efforts = report ? effortByName(items, report) : new Map();
  const itemById = liveStories(items);

  // Burned per name key at each past import, oldest first, for the rate fallback.
  const history = (sources?.history.devops ?? [])
    .map((imp) => ({
      at: isoDay(imp.importedAt),
      burned: burnedByName(imp.payload, names, state.tagRules),
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

  const planIds = new Set(plans.map((p) => p.id));
  // Stale means "left the export": with no export imported there is nothing
  // for a link to have left, so none is stale.
  const staleLinks = planImport ? state.planLinks.filter((l) => !planIds.has(l.planId)) : [];
  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const planById = new Map(plans.map((p) => [p.id, p]));

  const rows: PlanGroupRow[] = deliveryGroups(state.planLinks, plans, state.projects).map(
    (group) => {
      const keys = new Set(group.nameKeys);
      const stories = report
        ? report.matches
            .filter((m) => m.nameKey !== null && keys.has(m.nameKey))
            .map((m) => itemById.get(m.storyId))
            .filter((s): s is DevopsItem => s !== undefined)
        : [];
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
        .filter((p): p is Project => p !== undefined);
      const groupPlans = group.planIds
        .map((id) => planById.get(id))
        .filter((p): p is PlanProject => p !== undefined);
      const quoted = groupProjects.length > 0;
      const quiet = quoted && groupPlans.length === 0 && totals.effort.stories === 0;
      const label = quoted
        ? group.nameKeys.map((k) => nameByKey.get(k) ?? k).join(' · ')
        : groupPlans.map((p) => p.name).join(' · ');
      const atRisk =
        quoted && ((totals.forecast.slipWeeks ?? 0) > 0 || (totals.headroomMD ?? 0) < 0);
      return {
        group,
        label,
        quoted,
        quiet,
        projects: groupProjects,
        plans: groupPlans,
        totals,
        atRisk,
      };
    },
  );

  rows.sort((a, b) => {
    if (a.quoted !== b.quoted) return a.quoted ? -1 : 1;
    const sa = a.totals.forecast.slipWeeks;
    const sb = b.totals.forecast.slipWeeks;
    if (sa !== sb) {
      if (sa === null) return 1;
      if (sb === null) return -1;
      return sb - sa;
    }
    const ha = a.totals.headroomMD ?? Infinity;
    const hb = b.totals.headroomMD ?? Infinity;
    if (ha !== hb) return ha - hb;
    return a.label.localeCompare(b.label);
  });

  const readRows = rows.filter((r) => r.quoted && !r.quiet);
  const portfolio: PlansPortfolio = {
    groups: readRows.length,
    atRisk: readRows.filter((r) => r.atRisk).length,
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
    groups: rows,
    staleLinks,
    orphans,
    portfolio,
  };
}
