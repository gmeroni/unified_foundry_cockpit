// The Timelines <-> quotation <-> burn adapter: the ONE Timelines file that reads
// the cockpit's burn and cost engine. Pure; no React, no views, no state.
//
// A BOARD STANDS IN FOR A PLAN. The cockpit already reconciles quotations,
// DevOps effort and a plan's dates into DELIVERY GROUPS (src/engine/burn.ts
// `deliveryGroups` / `groupTotals`). Rather than re-derive any of it, this file
// turns each linked Timelines board into a synthetic `PlanProject`
// (`id = "tl:" + boardId`), each board<->quotation link into a synthetic
// `PlanLink`, and calls the engine unchanged. So every burn figure is the
// Delivery page's, by construction. The equivalence test
// (server/timelines/commercial.test.ts) pins that against `buildPlansModel`.
//
// RE-COMPOSED FROM src/features/plans/plansModel.ts (a view cannot be imported: D23).
// The steps, in the same order and with the same inputs:
//   1. story points -> man-days once, before matching (`toManDays`, copied below),
//   2. `matchNames` / `matchStories` with today's tag rules, `effortByName`,
//   3. every past extract matched again for the rate fallback (history),
//   4. `deliveryGroups` over ALL linked boards (so a quotation shared by two
//      boards unions them into one group), `groupTotals` for the board's group.
// When plansModel.ts changes how it composes these, change this file with it.
//
// INTENDED DIFFERENCES FROM THE DELIVERY PAGE (each deliberate):
//   * `burnArchive` is not read: it only hides a group from the Delivery hero and
//     ledger, it never changes a figure.
//   * `burn` is null with no DevOps extract (the Delivery page shows today's
//     date and zeros) and also when the board's group holds no live quotation
//     (nothing to burn against).
//   * `burn.quotedMd` and `headroomMd` are null when no live quotation in the
//     group carries a quote (all descoped, or no client Estimate): "not priced
//     yet", never 0.
//   * QUOTED means the client Estimate: `quotedMd` is it in man-days
//     (`quotedMDByProject`), `quotedEur` is it in euros. Neither is the planned
//     effort or the computed Actual cost.
//   * A DevOps item's `effortMd` is null unless it is a User Story: other types'
//     Effort is not man-days (an Epic carries euros).
//
// THE PLAN SIDE IS UF'S FORMULAS (plan §4.3), not the burn engine's: planned MD =
// sum of leaf effort; earned MD = sum of effort x effective % / 100
// (`effortOf`, src/features/timelines/engine/effort.ts). Both are labelled as such by the
// view and never merged with quoted or burned MD.
//
// MONEY COPY: "not priced yet" is null (the view prints an em dash), never 0.

import type {
  DevopsExport,
  DevopsItem,
  IsoDate,
  NameRef,
  PlanLink,
  PlanProject,
  PlanTask,
  SourceImport,
} from '@/domain/plan';
import type { AppState, ID, Project } from '@/domain/types';
import type { TlCommercial, TlDependency, TlQuotation, TlRow } from '@/domain/timelines';
import { deliveryGroups, effortByName, groupTotals, storyProgress } from '@/engine/burn';
import { matchNames, matchStories } from '@/engine/devopsMatch';
import { buildTree, deriveAll, effortOf } from '@/features/timelines/engine';

/** The synthetic plan id for a board: what a synthetic `PlanLink` points at. */
export const boardPlanId = (boardId: string): string => `tl:${boardId}`;

// ---------------------------------------------------------------------------
// A board as a PlanProject
// ---------------------------------------------------------------------------

/** Live rows in depth-first display order (siblings by position, then row number). */
function displayOrder(rows: readonly TlRow[]): { ordered: TlRow[]; leaf: Set<string> } {
  const live = rows.filter((r) => r.deletedAt === null);
  const children = new Map<string | null, TlRow[]>();
  for (const r of live) {
    const list = children.get(r.parentId);
    if (list) list.push(r);
    else children.set(r.parentId, [r]);
  }
  for (const list of children.values())
    list.sort((a, b) => a.position - b.position || a.num - b.num);
  const ordered: TlRow[] = [];
  const visit = (row: TlRow): void => {
    ordered.push(row);
    for (const c of children.get(row.id) ?? []) visit(c);
  };
  for (const root of children.get(null) ?? []) visit(root);
  const leaf = new Set(live.filter((r) => !children.has(r.id)).map((r) => r.id));
  return { ordered, leaf };
}

/**
 * The board as the burn engine's plan: tasks in display order, `leaf` = no live
 * children (the engine's plan end and planned curve read leaves only).
 * `deps`, when given, become each successor's predecessor ids.
 */
export function boardAsPlan(
  boardId: string,
  rows: readonly TlRow[],
  deps: readonly Pick<TlDependency, 'predId' | 'succId'>[] = [],
): PlanProject {
  const { ordered, leaf } = displayOrder(rows);
  const predsOf = new Map<string, string[]>();
  for (const d of deps) {
    const list = predsOf.get(d.succId);
    if (list) list.push(d.predId);
    else predsOf.set(d.succId, [d.predId]);
  }
  const tasks: PlanTask[] = ordered.map((r) => ({
    id: r.id,
    level: r.level,
    name: r.name,
    owner: '',
    start: r.start,
    end: r.end,
    status: r.statusOverride ?? r.status,
    pct: r.pct,
    leaf: leaf.has(r.id),
    deps: predsOf.get(r.id) ?? [],
  }));
  return { id: boardPlanId(boardId), name: boardId, lead: '', closed: false, tasks };
}

// ---------------------------------------------------------------------------
// The commercial payload
// ---------------------------------------------------------------------------

export interface CommercialBoard {
  id: string;
  rows: TlRow[];
  /** Linked quotation (Project) ids, in link order. */
  links: string[];
}

export interface CommercialInput {
  /** The board the payload is for. */
  boardId: string;
  /**
   * The target board's own figures. Kept apart from `boards` because the
   * target may have no links at all (it still gets its plan side).
   */
  target: {
    rows: TlRow[];
    plannedMdTenths: number | null;
    /** The board's working-day mask; the engine's Mon-Fri default when absent. */
    workingDays?: number;
    links: string[];
  };
  /** EVERY board that has links, target included or not (replaced by `target`). */
  boards: CommercialBoard[];
  state: Pick<AppState, 'projects' | 'projectNames' | 'tagRules' | 'deliveryConfig'>;
  /**
   * Quoted man-days per project: `quotedMDByProject` (src/derive/project.ts), the
   * client Estimate in MD. NOT computeCost(state).projectMD, which is the
   * planned staffing behind the Actual. Absent = no quote.
   */
  projectMD: Map<ID, number>;
  /** Latest DevOps extract, and every stored one newest first (the latest included). */
  devops: SourceImport<DevopsExport> | null;
  devopsHistory: SourceImport<DevopsExport>[];
  today: IsoDate;
  /** e.g. 'Q4.26'. */
  currentQuarterKey: string;
}

const isoDay = (timestamp: string): IsoDate => timestamp.slice(0, 10);

/**
 * Effort in man-days: story points x the factor. COPIED from
 * src/features/plans/plansModel.ts `toManDays` (the one conversion point there);
 * keep the two identical.
 */
export function toManDays(items: DevopsItem[], mdPerSp: number): DevopsItem[] {
  if (mdPerSp === 1) return items;
  return items.map((i) => (i.effort === null ? i : { ...i, effort: i.effort * mdPerSp }));
}

/** COPIED from plansModel.ts: a factor the store would refuse falls back to 1. */
function safeFactor(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1;
}

/** COPIED from plansModel.ts: burned MD per name key for one past extract. */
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

const positive = (n: number | undefined): number | null => (n !== undefined && n > 0 ? n : null);

export function buildCommercial(input: CommercialInput): TlCommercial {
  const { boardId, target, state, projectMD, devops, today } = input;
  const planId = boardPlanId(boardId);

  // Every linked board is a plan; the target is one even with no links.
  const others = input.boards.filter((b) => b.id !== boardId);
  const all: CommercialBoard[] = [
    { id: boardId, rows: target.rows, links: target.links },
    ...others,
  ];
  const plans: PlanProject[] = all.map((b) => boardAsPlan(b.id, b.rows));
  const links: PlanLink[] = all.flatMap((b) =>
    b.links.map((projectId) => ({ projectId, planId: boardPlanId(b.id) })),
  );

  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const linkedBoardsOf = (projectId: ID): string[] =>
    all.filter((b) => b.links.includes(projectId)).map((b) => b.id);

  // ---- the group ----------------------------------------------------------
  const groups = deliveryGroups(links, plans, state.projects);
  const group = groups.find((g) => g.planIds.includes(planId));
  const groupBoardIds = group ? group.planIds.map((id) => id.slice(3)) : [boardId];

  // ---- quotations ---------------------------------------------------------
  const quotations: TlCommercial['quotations'] = target.links.map((id) => {
    const p: Project | undefined = projectById.get(id);
    if (!p) {
      return {
        id,
        name: '',
        archived: false,
        descoped: false,
        woCurrentQuarter: null,
        quotedMd: null,
        linkedBoardIds: linkedBoardsOf(id),
        quotedEur: null,
        woByQuarter: {},
        missing: true,
      };
    }
    return {
      id,
      name: p.name,
      archived: p.archived,
      descoped: p.descoped,
      woCurrentQuarter: p.woByQuarter[input.currentQuarterKey] ?? null,
      quotedMd: p.descoped ? null : positive(projectMD.get(id)),
      linkedBoardIds: linkedBoardsOf(id),
      // The client Estimate (€), not the computed Actual cost.
      quotedEur: p.descoped || p.archived ? null : positive(p.clientEstimate ?? undefined),
      woByQuarter: { ...p.woByQuarter },
      missing: false,
    };
  });

  // ---- burn (null without an extract, or with no live quotation) ----------
  const mdPerSp = safeFactor(state.deliveryConfig?.mdPerSp);
  const rawItems = devops?.payload.items ?? [];
  const items = toManDays(rawItems, mdPerSp);
  let burn: TlCommercial['burn'] = null;
  if (devops && group && group.projectIds.length > 0) {
    const names = matchNames(state.projectNames, state.projects);
    const report = matchStories(items, names, state.tagRules);
    const efforts = effortByName(items, report);
    const itemById = new Map(items.map((i) => [i.id, i]));
    const history = input.devopsHistory
      .map((imp) => ({
        at: isoDay(imp.importedAt),
        burned: burnedByName(toManDays(imp.payload.items, mdPerSp), names, state.tagRules),
      }))
      .sort((a, b) => a.at.localeCompare(b.at));
    const keys = new Set(group.nameKeys);
    const stories = report.matches
      .filter((m) => m.nameKey !== null && keys.has(m.nameKey))
      .map((m) => itemById.get(m.storyId))
      .filter((s): s is DevopsItem => s !== undefined);
    const asOf = isoDay(devops.importedAt);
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
    // A group with no live quote (null) or a 0-MD one is "not priced", and a
    // headroom of minus the backlog would be a false alarm.
    const priced = (totals.quotedMD ?? 0) > 0;
    burn = {
      asOf,
      quotedMd: priced ? totals.quotedMD : null,
      backlogMd: totals.effort.backlogMD,
      burnedMd: totals.effort.burnedMD,
      inFlightMd: totals.effort.inFlightMD,
      headroomMd: priced ? totals.headroomMD : null,
      rateMdPerWeek: totals.rate.mdPerWeek,
      rateSource: totals.rate.basis,
      remainingMd: totals.forecast.remainingMD,
      forecastFinish: totals.forecast.finish,
      planEnd: totals.forecast.planEnd,
      slipWeeks: totals.forecast.slipWeeks,
      actual: totals.actual,
      planned: totals.planned,
      plannedToDateMd: totals.plannedToDateMD,
    };
  }

  // ---- plan side (UF formulas) --------------------------------------------
  const tree = buildTree(target.rows);
  const derived = deriveAll(tree, today, target.workingDays);
  const eff = effortOf(tree, derived, today);
  const plannedMd = eff.plannedTenths / 10;
  const earnedMd = eff.earnedTenths / 10;
  const boardPlannedMd = target.plannedMdTenths === null ? null : target.plannedMdTenths / 10;
  const plan: TlCommercial['plan'] = {
    plannedMd,
    earnedMd,
    missingEstimates: eff.missing,
    boardPlannedMd,
    leftMd: boardPlannedMd === null ? null : Math.round((boardPlannedMd - earnedMd) * 10) / 10,
    overMd:
      boardPlannedMd !== null && boardPlannedMd > 0
        ? Math.round((plannedMd - boardPlannedMd) * 10) / 10
        : null,
  };

  // ---- the DevOps bridge ----------------------------------------------------
  const bridge: TlCommercial['devops'] = {};
  if (devops) {
    const byId = new Map(items.map((i) => [i.id, i]));
    for (const row of target.rows) {
      if (row.deletedAt !== null || row.adoId === null) continue;
      const item = byId.get(String(row.adoId));
      if (!item) continue;
      bridge[row.id] = {
        state: item.state,
        effortMd: item.type.trim() === 'User Story' ? item.effort : null,
        closedDate: item.closedDate,
        done: storyProgress(item.state) === 'done',
      };
    }
  }

  return {
    quotations,
    group: {
      nameKeys: group ? group.nameKeys : [],
      otherBoardIds: groupBoardIds.filter((id) => id !== boardId),
      otherProjectIds: (group ? group.projectIds : []).filter((id) => !target.links.includes(id)),
    },
    burn,
    plan,
    devops: bridge,
  };
}

/** The picker's row for one quotation (cockpit readers only). */
export function toQuotation(
  p: Project,
  projectMD: Map<ID, number>,
  currentQuarterKey: string,
  linkedBoardIds: string[],
): TlQuotation {
  return {
    id: p.id,
    name: p.name,
    archived: p.archived,
    descoped: p.descoped,
    woCurrentQuarter: p.woByQuarter[currentQuarterKey] ?? null,
    quotedMd: p.descoped ? null : positive(projectMD.get(p.id)),
    linkedBoardIds,
  };
}
