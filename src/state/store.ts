// The single Zustand store. It holds one immutable `data: AppState` snapshot;
// every mutator produces a fresh snapshot (via `touch`) with meta.updatedAt bumped,
// so React selectors and the autosave subscription see a new reference on any change.

import { create } from 'zustand';
import type {
  Allocation,
  AppState,
  Area,
  Estimate,
  EstimateRow,
  FundingSource,
  FundingSplit,
  ID,
  MonthKey,
  Period,
  Project,
  RateConfig,
  Resource,
  SkillProfile,
  Sow,
  WeekKey,
} from '../domain/types';
import { newId } from '../lib/ids';
import { monthShiftToQuarter, nextMonth, prevMonth, quarterKeyOf } from '../engine/time';
import { seedState } from './seed';
import { loadFromLocalStorage } from './persistence';

/** Result of a guarded skill-profile removal. */
export interface RemoveSkillResult {
  ok: boolean;
  usage?: { resources: number; estimateRows: number };
}

export interface CockpitStore {
  data: AppState;

  // whole-state
  replaceAll: (next: AppState) => void;
  resetToSeed: () => void;

  // skill profiles
  addSkillProfile: (name: string) => SkillProfile;
  updateSkillProfile: (id: ID, patch: { name?: string; premiumFlex?: boolean }) => void;
  removeSkillProfile: (id: ID) => RemoveSkillResult;
  reorderSkillProfiles: (orderedIds: ID[]) => void;

  // resources
  addResource: (input: { name: string; area: Area; skillProfileId: ID }) => Resource;
  updateResource: (
    id: ID,
    patch: Partial<Pick<Resource, 'name' | 'area' | 'skillProfileId'>>,
  ) => void;
  removeResource: (id: ID) => void;

  // allocations (sparse)
  setAllocation: (resourceId: ID, weekKey: WeekKey, fte: number) => void;

  // projects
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
  /** Contract/decontract a project for one quarter: set woByQuarter[q]=sow, or delete the key when null. */
  setProjectQuarterWO: (projectId: ID, quarterKey: string, sowCode: string | null) => void;
  removeProject: (id: ID) => void;
  /**
   * Duplicate a project into a target quarter: copies its roles + monthly FTE,
   * shifting the whole horizon so its first quarter lands on `targetQuarterKey`.
   * The copy has its funding split OFF and every quarter as pipeline (no WO).
   * Returns the new project (or null if the source is missing/has no months).
   */
  duplicateProject: (id: ID, targetQuarterKey: string) => Project | null;

  // per-project estimate horizon (months shown in that project's grid)
  addProjectEstimateMonth: (projectId: ID) => MonthKey | null; // appends the project's next chronological month
  addProjectEstimateQuarter: (projectId: ID) => string | null; // appends the project's next full calendar quarter
  addProjectEstimateMonthBefore: (projectId: ID) => MonthKey | null; // prepends the previous month (extends earlier)
  addProjectEstimateQuarterBefore: (projectId: ID) => string | null; // prepends the previous full quarter
  removeProjectEstimateMonth: (projectId: ID, monthKey: MonthKey) => void; // drops the month + its estimates (keeps >= 1)

  // estimate rows
  addEstimateRow: (projectId: ID, roleLabel: string, skillProfileId: ID) => EstimateRow;
  updateEstimateRow: (id: ID, patch: { roleLabel?: string; skillProfileId?: ID }) => void;
  /** Set a row's flat €/day rate override, or null to restore the auto tiered rate. */
  setRowRateOverride: (rowId: ID, rate: number | null) => void;
  removeEstimateRow: (id: ID) => void;

  // estimates (sparse)
  setEstimate: (rowId: ID, monthKey: MonthKey, fte: number) => void;

  // sows
  addSow: (code: string, label?: string) => Sow;
  updateSow: (code: string, patch: { label?: string; overrideValue?: number | null }) => void;
  removeSow: (code: string) => void;
  reorderSows: (orderedCodes: string[]) => void;

  // rate config
  updateRateConfig: (patch: Partial<RateConfig>) => void;

  // business day overrides
  setBusinessDayOverride: (monthKey: MonthKey, businessDays: number | null) => void;
}

/** Produce a new immutable data snapshot with `changes` applied and updatedAt bumped. */
function touch(data: AppState, changes: Partial<AppState>): AppState {
  return {
    ...data,
    ...changes,
    meta: { ...data.meta, updatedAt: new Date().toISOString() },
  };
}

const nextOrder = (items: ReadonlyArray<{ order: number }>): number =>
  items.reduce((max, item) => Math.max(max, item.order), -1) + 1;

/**
 * The global estimate horizon = the sorted, de-duplicated union of every
 * project's own `estimateMonths`. Falls back to the capacity quarter's months
 * when there are no projects (so `estimateMonths` is never empty — validation
 * requires it, and the roll-ups need at least the base quarter). Recomputed by
 * every mutator that changes a project's horizon or the project list.
 */
function unionEstimateMonths(projects: ReadonlyArray<Project>, period: Period): MonthKey[] {
  const set = new Set<MonthKey>();
  for (const p of projects) for (const m of p.estimateMonths) set.add(m);
  const union = [...set].sort();
  return union.length > 0 ? union : [...period.months];
}

export const useStore = create<CockpitStore>()((set, get) => ({
  data: loadFromLocalStorage() ?? seedState(),

  replaceAll: (next) => set({ data: touch(next, {}) }),

  resetToSeed: () => set({ data: seedState() }),

  // --- skill profiles ------------------------------------------------------
  addSkillProfile: (name) => {
    const profile: SkillProfile = {
      id: newId(),
      name,
      premiumFlex: false,
      order: nextOrder(get().data.skillProfiles),
    };
    set((state) => ({
      data: touch(state.data, { skillProfiles: [...state.data.skillProfiles, profile] }),
    }));
    return profile;
  },

  updateSkillProfile: (id, patch) =>
    set((state) => ({
      data: touch(state.data, {
        skillProfiles: state.data.skillProfiles.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      }),
    })),

  removeSkillProfile: (id) => {
    const data = get().data;
    const resources = data.resources.filter((r) => r.skillProfileId === id).length;
    const estimateRows = data.estimateRows.filter((r) => r.skillProfileId === id).length;
    if (resources > 0 || estimateRows > 0) {
      return { ok: false, usage: { resources, estimateRows } };
    }
    set((state) => ({
      data: touch(state.data, {
        skillProfiles: state.data.skillProfiles.filter((s) => s.id !== id),
      }),
    }));
    return { ok: true };
  },

  reorderSkillProfiles: (orderedIds) =>
    set((state) => {
      const orderById = new Map(orderedIds.map((id, i) => [id, i]));
      const skillProfiles = state.data.skillProfiles
        .map((s) => ({ ...s, order: orderById.get(s.id) ?? s.order }))
        .sort((a, b) => a.order - b.order);
      return { data: touch(state.data, { skillProfiles }) };
    }),

  // --- resources -----------------------------------------------------------
  addResource: ({ name, area, skillProfileId }) => {
    const resource: Resource = {
      id: newId(),
      name,
      area,
      skillProfileId,
      order: nextOrder(get().data.resources),
    };
    set((state) => ({
      data: touch(state.data, { resources: [...state.data.resources, resource] }),
    }));
    return resource;
  },

  updateResource: (id, patch) =>
    set((state) => ({
      data: touch(state.data, {
        resources: state.data.resources.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }),
    })),

  removeResource: (id) =>
    set((state) => ({
      data: touch(state.data, {
        resources: state.data.resources.filter((r) => r.id !== id),
        allocations: state.data.allocations.filter((a) => a.resourceId !== id),
      }),
    })),

  // --- allocations ---------------------------------------------------------
  setAllocation: (resourceId, weekKey, fte) =>
    set((state) => {
      const kept = state.data.allocations.filter(
        (a) => !(a.resourceId === resourceId && a.weekKey === weekKey),
      );
      const allocations: Allocation[] = fte > 0 ? [...kept, { resourceId, weekKey, fte }] : kept;
      return { data: touch(state.data, { allocations }) };
    }),

  // --- projects ------------------------------------------------------------
  addProject: (name) => {
    const project: Project = {
      id: newId(),
      name,
      description: '',
      order: nextOrder(get().data.projects),
      createdAt: new Date().toISOString(),
      fundingSource: 'EOS Core',
      fundingSplit: null,
      // New projects start on the capacity quarter; extend per project from the card.
      estimateMonths: [...get().data.period.months],
      woByQuarter: {},
      descoped: false,
      clientEstimate: null,
      creditWo: null,
    };
    set((state) => {
      const projects = [...state.data.projects, project];
      return {
        data: touch(state.data, {
          projects,
          estimateMonths: unionEstimateMonths(projects, state.data.period),
        }),
      };
    });
    return project;
  },

  updateProject: (id, patch) =>
    set((state) => ({
      data: touch(state.data, {
        projects: state.data.projects.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }),
    })),

  setProjectFundingSplit: (projectId, split) =>
    set((state) => ({
      data: touch(state.data, {
        projects: state.data.projects.map((p) =>
          p.id === projectId ? { ...p, fundingSplit: split } : p,
        ),
      }),
    })),

  setProjectQuarterWO: (projectId, quarterKey, sowCode) =>
    set((state) => ({
      data: touch(state.data, {
        projects: state.data.projects.map((p) => {
          if (p.id !== projectId) return p;
          const woByQuarter = { ...p.woByQuarter };
          if (sowCode === null) {
            delete woByQuarter[quarterKey];
          } else {
            woByQuarter[quarterKey] = sowCode;
          }
          return { ...p, woByQuarter };
        }),
      }),
    })),

  removeProject: (id) =>
    set((state) => {
      const rowIds = new Set(
        state.data.estimateRows.filter((r) => r.projectId === id).map((r) => r.id),
      );
      const projects = state.data.projects.filter((p) => p.id !== id);
      return {
        data: touch(state.data, {
          projects,
          estimateRows: state.data.estimateRows.filter((r) => r.projectId !== id),
          estimates: state.data.estimates.filter((e) => !rowIds.has(e.rowId)),
          estimateMonths: unionEstimateMonths(projects, state.data.period),
        }),
      };
    }),

  duplicateProject: (id, targetQuarterKey) => {
    const state = get();
    const source = state.data.projects.find((p) => p.id === id);
    if (!source) return null;
    const sortedMonths = [...source.estimateMonths].sort();
    if (sortedMonths.length === 0) return null;

    // Align the source's FIRST quarter onto the target quarter, preserving
    // intra-quarter offsets and any multi-quarter span.
    const shiftMonth = monthShiftToQuarter(sortedMonths, targetQuarterKey);

    const newProject: Project = {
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
          projectId: newProject.id,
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

    set((s) => {
      const projects = [...s.data.projects, newProject];
      return {
        data: touch(s.data, {
          projects,
          estimateRows: [...s.data.estimateRows, ...newRows],
          estimates: [...s.data.estimates, ...newEstimates],
          estimateMonths: unionEstimateMonths(projects, s.data.period),
        }),
      };
    });
    return newProject;
  },

  // --- estimate rows -------------------------------------------------------
  addEstimateRow: (projectId, roleLabel, skillProfileId) => {
    const siblings = get().data.estimateRows.filter((r) => r.projectId === projectId);
    const row: EstimateRow = {
      id: newId(),
      projectId,
      roleLabel,
      skillProfileId,
      order: nextOrder(siblings),
      rateOverride: null,
    };
    set((state) => ({
      data: touch(state.data, { estimateRows: [...state.data.estimateRows, row] }),
    }));
    return row;
  },

  updateEstimateRow: (id, patch) =>
    set((state) => ({
      data: touch(state.data, {
        estimateRows: state.data.estimateRows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }),
    })),

  setRowRateOverride: (rowId, rate) =>
    set((state) => ({
      data: touch(state.data, {
        estimateRows: state.data.estimateRows.map((r) =>
          r.id === rowId ? { ...r, rateOverride: rate } : r,
        ),
      }),
    })),

  removeEstimateRow: (id) =>
    set((state) => ({
      data: touch(state.data, {
        estimateRows: state.data.estimateRows.filter((r) => r.id !== id),
        estimates: state.data.estimates.filter((e) => e.rowId !== id),
      }),
    })),

  // --- estimates -----------------------------------------------------------
  setEstimate: (rowId, monthKey, fte) =>
    set((state) => {
      const kept = state.data.estimates.filter(
        (e) => !(e.rowId === rowId && e.monthKey === monthKey),
      );
      const estimates = fte > 0 ? [...kept, { rowId, monthKey, fte }] : kept;
      return { data: touch(state.data, { estimates }) };
    }),

  // --- per-project estimate horizon ----------------------------------------
  addProjectEstimateMonth: (projectId) => {
    const project = get().data.projects.find((p) => p.id === projectId);
    if (!project) return null;
    const base = project.estimateMonths.length ? project.estimateMonths : get().data.period.months;
    const last = [...base].sort().at(-1);
    if (!last) return null;
    const candidate = nextMonth(last);
    if (project.estimateMonths.includes(candidate)) return null;
    set((state) => {
      const projects = state.data.projects.map((p) =>
        p.id === projectId ? { ...p, estimateMonths: [...p.estimateMonths, candidate].sort() } : p,
      );
      return {
        data: touch(state.data, {
          projects,
          estimateMonths: unionEstimateMonths(projects, state.data.period),
        }),
      };
    });
    return candidate;
  },

  addProjectEstimateQuarter: (projectId) => {
    const project = get().data.projects.find((p) => p.id === projectId);
    if (!project) return null;
    const base = project.estimateMonths.length ? project.estimateMonths : get().data.period.months;
    const last = [...base].sort().at(-1);
    if (!last) return null;
    // Append the next 3 CONTIGUOUS months after the last one. Contiguous (not
    // "the next calendar quarter") so trimming interior/end months and then
    // adding a quarter can never leave a gap. When the range already ends on a
    // quarter boundary this still lands exactly on the next calendar quarter.
    const monthsToAdd: MonthKey[] = [];
    let cursor = last;
    for (let i = 0; i < 3; i++) {
      cursor = nextMonth(cursor);
      monthsToAdd.push(cursor);
    }
    set((state) => {
      const projects = state.data.projects.map((p) =>
        p.id === projectId
          ? { ...p, estimateMonths: [...p.estimateMonths, ...monthsToAdd].sort() }
          : p,
      );
      return {
        data: touch(state.data, {
          projects,
          estimateMonths: unionEstimateMonths(projects, state.data.period),
        }),
      };
    });
    return quarterKeyOf(monthsToAdd[monthsToAdd.length - 1]);
  },

  addProjectEstimateMonthBefore: (projectId) => {
    const project = get().data.projects.find((p) => p.id === projectId);
    if (!project) return null;
    const base = project.estimateMonths.length ? project.estimateMonths : get().data.period.months;
    const first = [...base].sort()[0];
    if (!first) return null;
    const candidate = prevMonth(first);
    if (project.estimateMonths.includes(candidate)) return null;
    set((state) => {
      const projects = state.data.projects.map((p) =>
        p.id === projectId ? { ...p, estimateMonths: [...p.estimateMonths, candidate].sort() } : p,
      );
      return {
        data: touch(state.data, {
          projects,
          estimateMonths: unionEstimateMonths(projects, state.data.period),
        }),
      };
    });
    return candidate;
  },

  addProjectEstimateQuarterBefore: (projectId) => {
    const project = get().data.projects.find((p) => p.id === projectId);
    if (!project) return null;
    const base = project.estimateMonths.length ? project.estimateMonths : get().data.period.months;
    const first = [...base].sort()[0];
    if (!first) return null;
    // Prepend the 3 CONTIGUOUS months before the first one (never a gap). Lands
    // on the previous calendar quarter when the range already starts on one.
    const monthsToAdd: MonthKey[] = [];
    let cursor = first;
    for (let i = 0; i < 3; i++) {
      cursor = prevMonth(cursor);
      monthsToAdd.push(cursor);
    }
    set((state) => {
      const projects = state.data.projects.map((p) =>
        p.id === projectId
          ? { ...p, estimateMonths: [...p.estimateMonths, ...monthsToAdd].sort() }
          : p,
      );
      return {
        data: touch(state.data, {
          projects,
          estimateMonths: unionEstimateMonths(projects, state.data.period),
        }),
      };
    });
    return quarterKeyOf(monthsToAdd[monthsToAdd.length - 1]);
  },

  removeProjectEstimateMonth: (projectId, monthKey) => {
    const project = get().data.projects.find((p) => p.id === projectId);
    // Keep at least one month; ignore months this project doesn't have.
    if (!project || !project.estimateMonths.includes(monthKey) || project.estimateMonths.length <= 1) {
      return;
    }
    set((state) => {
      const projects = state.data.projects.map((p) =>
        p.id === projectId
          ? { ...p, estimateMonths: p.estimateMonths.filter((m) => m !== monthKey) }
          : p,
      );
      const rowIds = new Set(
        state.data.estimateRows.filter((r) => r.projectId === projectId).map((r) => r.id),
      );
      const estimates = state.data.estimates.filter(
        (e) => !(rowIds.has(e.rowId) && e.monthKey === monthKey),
      );
      return {
        data: touch(state.data, {
          projects,
          estimates,
          estimateMonths: unionEstimateMonths(projects, state.data.period),
        }),
      };
    });
  },

  // --- sows ----------------------------------------------------------------
  addSow: (code, label) => {
    const sow: Sow = { code, order: nextOrder(get().data.sows), ...(label !== undefined && { label }) };
    set((state) => ({ data: touch(state.data, { sows: [...state.data.sows, sow] }) }));
    return sow;
  },

  updateSow: (code, patch) =>
    set((state) => ({
      data: touch(state.data, {
        sows: state.data.sows.map((s) => (s.code === code ? { ...s, ...patch } : s)),
      }),
    })),

  removeSow: (code) =>
    set((state) => ({
      data: touch(state.data, { sows: state.data.sows.filter((s) => s.code !== code) }),
    })),

  reorderSows: (orderedCodes) =>
    set((state) => {
      const orderByCode = new Map(orderedCodes.map((code, i) => [code, i]));
      const sows = state.data.sows
        .map((s) => ({ ...s, order: orderByCode.get(s.code) ?? s.order }))
        .sort((a, b) => a.order - b.order);
      return { data: touch(state.data, { sows }) };
    }),

  // --- rate config ---------------------------------------------------------
  updateRateConfig: (patch) =>
    set((state) => ({
      data: touch(state.data, { rateConfig: { ...state.data.rateConfig, ...patch } }),
    })),

  // --- business day overrides ---------------------------------------------
  setBusinessDayOverride: (monthKey, businessDays) =>
    set((state) => {
      const kept = state.data.businessDayOverrides.filter((o) => o.monthKey !== monthKey);
      const businessDayOverrides =
        businessDays === null ? kept : [...kept, { monthKey, businessDays }];
      return { data: touch(state.data, { businessDayOverrides }) };
    }),
}));
