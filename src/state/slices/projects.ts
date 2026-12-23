// Projects: attributes, WO assignment, duplication, and each project's own
// estimate horizon.
//
// Every mutator here commits through `withProjects`, which re-derives the cached
// global horizon. Seven call sites used to remember to do that by hand.

import type {
  Estimate,
  EstimateRow,
  FundingSource,
  FundingSplit,
  ID,
  MonthKey,
  Project,
} from '@/domain/types';
import { newId } from '@/lib/ids';
import {
  monthShiftToQuarter,
  nextMonth,
  prevMonth,
  quarterKeyOf,
  quarterMonths,
  shiftMonth,
} from '@/engine/time';
import type { Slice } from './types';
import { nextOrder, patchById, touch, withProjects } from './shared';

/** Which end of a project's horizon to extend, and by how many months. */
export interface HorizonExtension {
  edge: 'start' | 'end';
  /** 1 for a month, 3 for a (contiguous) quarter. */
  months: 1 | 3;
}

export interface ProjectsSlice {
  /**
   * Create a project whose horizon is `quarterKey`'s three calendar months —
   * the quarter you are LOOKING AT, which the caller passes because the store
   * cannot read React context. Omitted (or an unparseable key) falls back to
   * `period.months`, the default capacity quarter.
   *
   * That fallback used to be the only behaviour, and it was wrong in the
   * ordinary case: planning Q4 and pressing Add project produced a Jul–Sep
   * card, so the first thing anyone did was trim three months and add three
   * more, on a grid whose columns were the wrong quarter while they did it.
   */
  addProject: (name: string, quarterKey?: string) => Project;
  updateProject: (
    id: ID,
    patch: {
      name?: string;
      description?: string;
      fundingSource?: FundingSource;
      descoped?: boolean;
      archived?: boolean;
      clientEstimate?: number | null;
      creditWo?: string | null;
    },
  ) => void;
  /** Set (or clear, with null) a project's advanced dual-funding split. */
  setProjectFundingSplit: (projectId: ID, split: FundingSplit | null) => void;
  /** Contract/decontract for one quarter: set woByQuarter[q]=sow, or delete the key when null. */
  setProjectQuarterWO: (projectId: ID, quarterKey: string, sowCode: string | null) => void;
  removeProject: (id: ID) => void;
  /**
   * Duplicate a project into a target quarter: copies its roles + monthly FTE,
   * shifting the whole horizon so its first quarter lands on `targetQuarterKey`.
   * The copy keeps the source's name, and has its funding split OFF and every
   * quarter as pipeline (no WO).
   * Returns the new project (or null if the source is missing/has no months).
   */
  duplicateProject: (id: ID, targetQuarterKey: string) => Project | null;

  /**
   * Grow a project's horizon at either end. Returns the month added (a
   * single-month extension) or the quarter key reached (a 3-month one), or null
   * when there is nothing to extend.
   *
   * One action replacing four near-identical ones. Quarter extensions add three
   * CONTIGUOUS months rather than "the next calendar quarter", so trimming
   * interior months and then adding a quarter can never leave a gap; when the
   * range already ends on a boundary this still lands exactly on the next
   * calendar quarter.
   */
  extendProjectHorizon: (projectId: ID, extension: HorizonExtension) => string | null;
  /** Drop a month and its estimates. Keeps at least one month. */
  removeProjectEstimateMonth: (projectId: ID, monthKey: MonthKey) => void;

  /**
   * Slide a project's whole horizon by `deltaMonths`, carrying every monthly
   * FTE cell with it. Returns the new first month, or null when nothing moved.
   *
   * The answer to "this was starting in September and now it cannot start
   * before January": the shape of the effort is already right, only its
   * position on the calendar is wrong. Doing it by hand meant adding four
   * months at the end, retyping every cell, and trimming four off the front.
   *
   * WHAT IT DELIBERATELY DOES NOT MOVE:
   *
   * - **`woByQuarter`.** A Work Order assignment is a commercial fact, not a
   *   consequence of when the work happens — you can contract a project that
   *   starts later. Shifting the keys would silently move contracted value
   *   into another quarter; clearing them would silently turn contracted into
   *   pipeline. Both are a euro moving on its own, so neither is done here.
   *   The consequence is real and is the caller's to show: a key for a quarter
   *   the project no longer spans matches no month, so nothing is attributed
   *   to that WO and the work lands in pipeline until the assignment is
   *   redone. `ShiftProjectDialog` names each assignment that goes stale
   *   before you confirm.
   * - **`createdAt`.** It selects the flex rate era (`RATE_CUTOFF_ISO` in
   *   src/domain/rates.ts). Re-dating a project because its delivery slipped
   *   would reprice it, which is the one thing a schedule change must not do.
   *
   * Every cell for this project's rows moves, including any sitting in a month
   * outside the horizon — those are already reachable and leaving them behind
   * would strand them further from it.
   */
  shiftProjectHorizon: (projectId: ID, deltaMonths: number) => MonthKey | null;

  /**
   * Shelve a project, or bring it back. Archiving changes nothing else about
   * it, which is what makes un-archiving exact.
   */
  setProjectArchived: (projectId: ID, archived: boolean) => void;

  /**
   * Store a hand-chosen list order: `manualRank` becomes each id's index in
   * `orderedIds`. Projects the list does not name keep their relative order and
   * are ranked after it, so a caller working from a stale or partial list
   * cannot leave two projects on one rank. A no-op when no rank changes.
   *
   * NEVER `order`. That is the cost engine's baseline-cutoff walk
   * (src/engine/cost.ts), and writing a display order there reprices projects
   * the user never touched. This action does not read or write it, and
   * store.test.ts pins that the cost is identical before and after.
   */
  setManualOrder: (orderedIds: ReadonlyArray<ID>) => void;
}

/**
 * The three calendar months of `quarterKey`, or `fallback` when it is absent or
 * not a quarter key. `quarterMonths` throws rather than returning null, and the
 * one caller is creating a project — losing that to a bad string would be a
 * worse outcome than starting on the default quarter.
 */
function monthsForQuarter(quarterKey: string | undefined, fallback: MonthKey[]): MonthKey[] {
  if (quarterKey === undefined) return [...fallback];
  try {
    return [...quarterMonths(quarterKey)];
  } catch {
    return [...fallback];
  }
}

export const createProjectsSlice: Slice<ProjectsSlice> = (set) => ({
  addProject: (name, quarterKey) => {
    let created!: Project;
    set((state) => {
      created = {
        id: newId(),
        name,
        description: '',
        order: nextOrder(state.data.projects),
        createdAt: new Date().toISOString(),
        fundingSource: 'EOS Core',
        fundingSplit: null,
        // The quarter you are LOOKING AT, falling back to the capacity quarter.
        // Extend per project from the card. `quarterMonths` throws on a key it
        // cannot parse, and a malformed one must not cost you the project you
        // were creating -- the default quarter is a worse horizon, not a
        // broken one.
        estimateMonths: monthsForQuarter(quarterKey, state.data.period.months),
        woByQuarter: {},
        descoped: false,
        clientEstimate: null,
        creditWo: null,
        archived: false,
        // Unranked: the Manual sort lists unranked projects first, so a new
        // card appears at the top there as it does under every other sort.
        manualRank: null,
      };
      return { data: withProjects(state.data, [...state.data.projects, created]) };
    });
    return created;
  },

  updateProject: (id, patch) =>
    set((state) => {
      const projects = patchById(state.data.projects, (p) => p.id === id, patch);
      return projects ? { data: withProjects(state.data, projects) } : state;
    }),

  setProjectFundingSplit: (projectId, split) =>
    set((state) => {
      const projects = patchById(state.data.projects, (p) => p.id === projectId, {
        fundingSplit: split,
      });
      return projects ? { data: withProjects(state.data, projects) } : state;
    }),

  setProjectQuarterWO: (projectId, quarterKey, sowCode) =>
    set((state) => {
      const current = state.data.projects.find((p) => p.id === projectId);
      if (!current) return state;
      const existing = current.woByQuarter[quarterKey];
      if (sowCode === null ? existing === undefined : existing === sowCode) return state;

      const woByQuarter = { ...current.woByQuarter };
      if (sowCode === null) delete woByQuarter[quarterKey];
      else woByQuarter[quarterKey] = sowCode;

      const projects = patchById(state.data.projects, (p) => p.id === projectId, { woByQuarter });
      return projects ? { data: withProjects(state.data, projects) } : state;
    }),

  removeProject: (id) =>
    set((state) => {
      const rowIds = new Set(
        state.data.estimateRows.filter((r) => r.projectId === id).map((r) => r.id),
      );
      return {
        data: withProjects(
          state.data,
          state.data.projects.filter((p) => p.id !== id),
          {
            estimateRows: state.data.estimateRows.filter((r) => r.projectId !== id),
            estimates: state.data.estimates.filter((e) => !rowIds.has(e.rowId)),
          },
        ),
      };
    }),

  duplicateProject: (id, targetQuarterKey) => {
    let created: Project | null = null;
    set((state) => {
      const source = state.data.projects.find((p) => p.id === id);
      if (!source) return state;
      const sortedMonths = [...source.estimateMonths].sort();
      if (sortedMonths.length === 0) return state;

      // Align the source's FIRST quarter onto the target quarter, preserving
      // intra-quarter offsets and any multi-quarter span.
      const shiftMonth = monthShiftToQuarter(sortedMonths, targetQuarterKey);

      const project: Project = {
        id: newId(),
        // The SAME name, not "<name> (copy)": a standard name carries no
        // tranche suffix, so two projects with one name is the intended state
        // and the quarters, the WO and the funding tell them apart
        // (src/domain/projectNames.ts). A suffix here would put every copy
        // off the list the moment it was made.
        name: source.name,
        description: source.description,
        order: nextOrder(state.data.projects),
        createdAt: new Date().toISOString(),
        fundingSource: source.fundingSource,
        fundingSplit: null, // split OFF by default
        estimateMonths: sortedMonths.map(shiftMonth),
        woByQuarter: {}, // every quarter pipeline (no WO) by default
        descoped: false,
        clientEstimate: source.clientEstimate,
        creditWo: null,
        // A copy is made to be planned, so it starts live even from an
        // archived source -- the point of duplicating a shelved project is to
        // revive the shape of it, not the shelving.
        archived: false,
        // Not the source's rank: two projects on one rank is a tie, and a copy
        // is a new card, which the Manual sort puts at the top like any other.
        manualRank: null,
      };

      // Copy rows (new ids) + their monthly FTE cells, shifted to the new horizon.
      const rowIdMap = new Map<ID, ID>();
      const newRows: EstimateRow[] = state.data.estimateRows
        .filter((r) => r.projectId === source.id)
        .map((r) => {
          const nid = newId();
          rowIdMap.set(r.id, nid);
          return {
            id: nid,
            projectId: project.id,
            roleLabel: r.roleLabel,
            skillProfileId: r.skillProfileId,
            order: r.order,
            rateOverride: r.rateOverride,
          };
        });

      const newEstimates: Estimate[] = [];
      for (const e of state.data.estimates) {
        const nid = rowIdMap.get(e.rowId);
        if (!nid) continue;
        newEstimates.push({ rowId: nid, monthKey: shiftMonth(e.monthKey), fte: e.fte });
      }

      created = project;
      return {
        data: withProjects(state.data, [...state.data.projects, project], {
          estimateRows: [...state.data.estimateRows, ...newRows],
          estimates: [...state.data.estimates, ...newEstimates],
        }),
      };
    });
    return created;
  },

  extendProjectHorizon: (projectId, { edge, months }) => {
    let result: string | null = null;
    set((state) => {
      const project = state.data.projects.find((p) => p.id === projectId);
      if (!project) return state;

      const base = project.estimateMonths.length
        ? project.estimateMonths
        : state.data.period.months;
      const sorted = [...base].sort();
      const anchor = edge === 'end' ? sorted.at(-1) : sorted[0];
      if (!anchor) return state;

      const step = edge === 'end' ? nextMonth : prevMonth;
      const added: MonthKey[] = [];
      let cursor = anchor;
      for (let i = 0; i < months; i++) {
        cursor = step(cursor);
        added.push(cursor);
      }

      // A single-month extension onto a month the project already has is a no-op.
      if (added.every((m) => project.estimateMonths.includes(m))) return state;

      const projects = patchById(state.data.projects, (p) => p.id === projectId, {
        estimateMonths: [...project.estimateMonths, ...added].sort(),
      });
      if (!projects) return state;

      result = months === 1 ? added[0]! : quarterKeyOf(added[added.length - 1]!);
      return { data: withProjects(state.data, projects) };
    });
    return result;
  },

  shiftProjectHorizon: (projectId, deltaMonths) => {
    let firstMonth: MonthKey | null = null;
    set((state) => {
      const project = state.data.projects.find((p) => p.id === projectId);
      if (!project || deltaMonths === 0 || project.estimateMonths.length === 0) return state;

      const months = project.estimateMonths.map((m) => shiftMonth(m, deltaMonths)).sort();
      const projects = patchById(state.data.projects, (p) => p.id === projectId, {
        estimateMonths: months,
      });
      if (!projects) return state;

      // The cells move with the columns, which is the whole point: the monthly
      // allocation is preserved, it just starts later. Rebuilt in place rather
      // than filtered-and-appended so the array order -- and therefore the
      // `seq` the database stores for untouched rows -- does not churn.
      const rowIds = new Set(
        state.data.estimateRows.filter((r) => r.projectId === projectId).map((r) => r.id),
      );
      const estimates = state.data.estimates.map((e) =>
        rowIds.has(e.rowId) ? { ...e, monthKey: shiftMonth(e.monthKey, deltaMonths) } : e,
      );

      firstMonth = months[0] ?? null;
      return { data: withProjects(state.data, projects, { estimates }) };
    });
    return firstMonth;
  },

  setProjectArchived: (projectId, archived) =>
    set((state) => {
      const projects = patchById(state.data.projects, (p) => p.id === projectId, { archived });
      // Through `withProjects`, not `touch`: archiving changes the global
      // `estimateMonths` union, because an archived project's months no longer
      // belong to the horizon the roll-ups and the quarter picker read.
      return projects ? { data: withProjects(state.data, projects) } : state;
    }),

  setManualOrder: (orderedIds) =>
    set((state) => {
      const rank = new Map<ID, number>();
      for (const id of orderedIds) if (!rank.has(id)) rank.set(id, rank.size);
      // The ones the caller did not name, after the named ones, in the order
      // they already had (ranked ascending, then unranked in array order).
      const rest = state.data.projects
        .filter((p) => !rank.has(p.id))
        .map((p, i) => ({ id: p.id, key: p.manualRank ?? Number.MAX_SAFE_INTEGER, i }))
        .sort((a, b) => a.key - b.key || a.i - b.i);
      for (const { id } of rest) rank.set(id, rank.size);

      let changed = false;
      const projects = state.data.projects.map((p) => {
        const manualRank = rank.get(p.id) ?? null;
        if (manualRank === p.manualRank) return p;
        changed = true;
        return { ...p, manualRank };
      });
      // `touch`, not `withProjects`: a rank moves no month, so the global
      // horizon cannot change and re-deriving it would be wasted work.
      return changed ? { data: touch(state.data, { projects }) } : state;
    }),

  removeProjectEstimateMonth: (projectId, monthKey) =>
    set((state) => {
      const project = state.data.projects.find((p) => p.id === projectId);
      // Keep at least one month; ignore months this project doesn't have.
      if (
        !project ||
        !project.estimateMonths.includes(monthKey) ||
        project.estimateMonths.length <= 1
      ) {
        return state;
      }

      const projects = patchById(state.data.projects, (p) => p.id === projectId, {
        estimateMonths: project.estimateMonths.filter((m) => m !== monthKey),
      });
      if (!projects) return state;

      const rowIds = new Set(
        state.data.estimateRows.filter((r) => r.projectId === projectId).map((r) => r.id),
      );
      return {
        data: withProjects(state.data, projects, {
          estimates: state.data.estimates.filter(
            (e) => !(rowIds.has(e.rowId) && e.monthKey === monthKey),
          ),
        }),
      };
    }),
});
