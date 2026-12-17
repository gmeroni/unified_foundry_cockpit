// linksModel -- every pure decision the Links view and the matching report make,
// and the head claim the shell renders beside the switch. Not in the .tsx:
// react-refresh wants component files to export components only.
//
// LINKS ARE MANY-TO-MANY. One quotation may sit on several plans and a plan may
// hold several quotations; the pair is the unit (`PlanLink`). Nothing here
// removes a link as a side effect of adding one.
//
// "UNLINKED" IS A NON-ARCHIVED PROJECT WITH NO ENTRY AT ALL IN `planLinks`.
// An entry pointing at a plan that has left the export still counts as linked:
// the quotation is not orphaned, its plan is, and the stale-link banner is the
// place that says so. The tray's default filter hides linked quotations, and
// "All" shows every non-archived project.
//
// THE REPORT'S NUMBERS ARE COUNTED FROM `report.matches`. The tag table is one
// row per set of tags, so its rows plus the untagged count do add up to the
// claim; counting from the matches keeps that true by construction.

import type { DevopsItem, PlanLink, PlanProject } from '@/domain/plan';
import type { ID, Project } from '@/domain/types';
import { formatMD } from '@/lib/format';
import { matchesQuery, normalizeQuery } from '@/derive/projectSearch';
import type { PlansModel } from './plansModel';
import type { ViewHead } from './plansView';

export type TrayFilter = 'unlinked' | 'all';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Plans no quotation is on: the groups without a quotation, plan by plan. */
export function plansWithoutQuotation(model: PlansModel): number {
  return model.groups.filter((g) => !g.quoted).reduce((s, g) => s + g.plans.length, 0);
}

export function linksHead(model: PlansModel, canEdit: boolean): ViewHead {
  const total = model.plans.length;
  const bare = plansWithoutQuotation(model);
  const title =
    total === 0
      ? 'No plans to link yet'
      : bare === 0
        ? 'Every plan has a quotation'
        : `${bare} of ${plural(total, 'plan')} ${bare === 1 ? 'has' : 'have'} no quotation`;
  const note =
    total === 0
      ? 'Import a plan export and its plans appear here.'
      : canEdit
        ? 'Drag a quotation onto a plan, or select a plan and use the button on a quotation.'
        : 'Read-only: an editor links quotations to plans.';
  return { title, note };
}

export interface PlanRow {
  id: string;
  name: string;
  quotations: number;
  tasks: number;
  /** The latest task end, ISO. */
  end: string | null;
}

/** The quotations linked to one plan, in the cockpit's order. */
export function linkedProjects(
  planId: string,
  projects: Project[],
  planLinks: PlanLink[],
): Project[] {
  const ids = new Set(planLinks.filter((l) => l.planId === planId).map((l) => l.projectId));
  return projects.filter((p) => ids.has(p.id));
}

export function planRows(
  plans: PlanProject[],
  projects: Project[],
  planLinks: PlanLink[],
): PlanRow[] {
  return plans.map((plan) => {
    let end: string | null = null;
    for (const t of plan.tasks) if (t.end && (end === null || t.end > end)) end = t.end;
    return {
      id: plan.id,
      name: plan.name,
      // Archived quotations stay listed (with their chip) but are not counted:
      // the burn's groups leave them out, and the two must agree.
      quotations: linkedProjects(plan.id, projects, planLinks).filter((p) => !p.archived).length,
      tasks: plan.tasks.length,
      end,
    };
  });
}

export interface TrayItem {
  project: Project;
  /** Names of the plans it is on (stale plan ids carry no name and are left out). */
  planNames: string[];
  /** True when it has any entry in planLinks, stale or not. */
  linked: boolean;
  /** True when it is already on the selected plan. */
  onSelected: boolean;
}

export interface Tray {
  items: TrayItem[];
  /** Non-archived projects, before the filter and the search. */
  total: number;
  /** Of those, how many have no link at all. */
  unlinked: number;
}

export interface TrayInput {
  projects: Project[];
  planLinks: PlanLink[];
  plans: PlanProject[];
  selectedPlanId: string | null;
  filter: TrayFilter;
  query: string;
}

export function trayItems({
  projects,
  planLinks,
  plans,
  selectedPlanId,
  filter,
  query,
}: TrayInput): Tray {
  const planName = new Map(plans.map((p) => [p.id, p.name]));
  const byProject = new Map<ID, string[]>();
  for (const l of planLinks)
    byProject.set(l.projectId, [...(byProject.get(l.projectId) ?? []), l.planId]);

  const live = projects.filter((p) => !p.archived);
  const q = normalizeQuery(query);
  const all: TrayItem[] = live.map((project) => {
    const ids = byProject.get(project.id) ?? [];
    return {
      project,
      planNames: ids.flatMap((id) => planName.get(id) ?? []),
      linked: ids.length > 0,
      onSelected: selectedPlanId !== null && ids.includes(selectedPlanId),
    };
  });

  return {
    items: all.filter((i) => (filter === 'all' || !i.linked) && matchesQuery(i.project, q)),
    total: live.length,
    unlinked: all.filter((i) => !i.linked).length,
  };
}

/** Other plans the given quotations are on, by name, for the selected plan's card. */
export function alsoLinkedTo(
  planId: string,
  members: Project[],
  planLinks: PlanLink[],
  plans: PlanProject[],
): string[] {
  const ids = new Set(members.map((m) => m.id));
  const other = new Set(
    planLinks.filter((l) => ids.has(l.projectId) && l.planId !== planId).map((l) => l.planId),
  );
  return plans.filter((p) => other.has(p.id)).map((p) => p.name);
}

// ---------------------------------------------------------------------------
// The DevOps matching report
// ---------------------------------------------------------------------------

export interface ReportSummary {
  stories: number;
  unmatchedStories: number;
  unmatchedMD: number;
  ambiguousStories: number;
  ambiguousMD: number;
  prefixStories: number;
  untagged: number;
  /** Matched a name no live quotation carries: counted in no group. */
  orphanStories: number;
  orphanMD: number;
}

function effortOf(items: Map<string, DevopsItem>, id: string): number {
  return items.get(id)?.effort ?? 0;
}

export function itemsById(model: PlansModel): Map<string, DevopsItem> {
  return new Map((model.devopsImport?.payload.items ?? []).map((i) => [i.id, i]));
}

export function reportSummary(model: PlansModel): ReportSummary | null {
  const report = model.report;
  if (!report) return null;
  const items = itemsById(model);
  let unmatchedStories = 0;
  let unmatchedMD = 0;
  for (const m of report.matches) {
    if (m.rule !== 'unmatched') continue;
    unmatchedStories += 1;
    unmatchedMD += effortOf(items, m.storyId);
  }
  return {
    stories: report.matches.length,
    unmatchedStories,
    unmatchedMD,
    ambiguousStories: report.ambiguous.length,
    ambiguousMD: report.ambiguous.reduce((s, m) => s + effortOf(items, m.storyId), 0),
    prefixStories: report.byPrefix.length,
    untagged: report.untagged,
    orphanStories: model.orphans.reduce((n, o) => n + o.stories, 0),
    orphanMD: model.orphans.reduce((n, o) => n + o.backlogMD, 0),
  };
}

export interface ReportClaim {
  claim: string;
  note: string;
}

export function reportClaim(model: PlansModel): ReportClaim {
  const s = reportSummary(model);
  if (s === null) {
    return {
      claim: 'Stories cannot be matched until a DevOps extract is imported',
      note: 'Import the extract and this report lists every tag that matches no project name.',
    };
  }
  if (s.unmatchedStories > 0) {
    const verb = s.unmatchedStories === 1 ? 'story matches' : 'stories match';
    return {
      claim: `${s.unmatchedStories} ${verb} no project, ${formatMD(s.unmatchedMD)} unattributed`,
      note:
        'No delivery group can claim them until their tags carry a project name.' +
        (s.ambiguousStories > 0
          ? ` ${plural(s.ambiguousStories, 'more story', 'more stories')} could belong to two.`
          : ''),
    };
  }
  if (s.orphanStories > 0) {
    return {
      claim: `${plural(s.orphanStories, 'story', 'stories')} match a name no live quotation carries, ${formatMD(s.orphanMD)} unattributed`,
      note: `${model.orphans.map((o) => o.name).join(', ')}: every quotation with that name is archived, so no group counts the effort.`,
    };
  }
  if (s.ambiguousStories > 0) {
    return {
      claim: `${plural(s.ambiguousStories, 'story', 'stories')} could belong to two projects`,
      note: `${formatMD(s.ambiguousMD)} is counted nowhere until one tag is removed.`,
    };
  }
  return {
    claim: 'Every story matches a project',
    note:
      s.prefixStories > 0
        ? `${plural(s.prefixStories, 'story', 'stories')} matched by prefix; the list below shows each.`
        : `All ${plural(s.stories, 'story', 'stories')} read, by exact tag.`,
  };
}

export interface PrefixRow {
  tag: string;
  name: string;
  count: number;
}

/** Prefix matches grouped by the tag that matched, most stories first. */
export function prefixRows(model: PlansModel): PrefixRow[] {
  const report = model.report;
  if (!report) return [];
  const nameByKey = new Map(model.names.map((n) => [n.key, n.name]));
  const rows = new Map<string, PrefixRow>();
  for (const m of report.byPrefix) {
    const tag = m.candidates[0] ?? '';
    const name = (m.nameKey && nameByKey.get(m.nameKey)) || m.nameKey || '';
    const key = `${tag}\u0000${name}`;
    const row = rows.get(key);
    if (row) row.count += 1;
    else rows.set(key, { tag, name, count: 1 });
  }
  return [...rows.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export interface AmbiguousRow {
  id: string;
  title: string;
  candidates: string[];
}

export function ambiguousRows(model: PlansModel): AmbiguousRow[] {
  const report = model.report;
  if (!report) return [];
  const items = itemsById(model);
  const nameByKey = new Map(model.names.map((n) => [n.key, n.name]));
  return report.ambiguous.map((m) => ({
    id: m.storyId,
    title: items.get(m.storyId)?.title || m.storyId,
    candidates: m.candidates.map((c) => nameByKey.get(c) ?? c),
  }));
}
