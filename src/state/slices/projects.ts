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
import { monthShiftToQuarter, nextMonth, prevMonth, quarterKeyOf } from '@/engine/time';
import type { Slice } from './types';
import { nextOrder, patchById, withProjects } from './shared';

/** Which end of a project's horizon to extend, and by how many months. */
export interface HorizonExtension {
  edge: 'start' | 'end';
  /** 1 for a month, 3 for a (contiguous) quarter. */
  months: 1 | 3;
}

export interface ProjectsSlice {
  addProject: (name: string) => Project;
  updateProject: (
    id: ID,
    patch: {
      name?: string;
      description?: string;
      fundingSource?: FundingSource;
      descoped?: boolean;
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
   * The copy has its funding split OFF and every quarter as pipeline (no WO).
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
}

export const createProjectsSlice: Slice<ProjectsSlice> = (set) => ({
  addProject: (name) => {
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
        // New projects start on the capacity quarter; extend per project from the card.
        estimateMonths: [...state.data.period.months],
        woByQuarter: {},
        descoped: false,
        clientEstimate: null,
        creditWo: null,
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
        name: `${source.name} (copy)`,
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
