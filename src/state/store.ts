import { create } from 'zustand';
import { newId } from '../lib/ids';
import { seedState } from '../domain/defaults';
import { loadFromLocalStorage } from './persistence';
import type {
  AppState,
  DemandLine,
  FiscalConfig,
  ID,
  MonthKey,
  Project,
  QuarterKey,
  RateCard,
  Resource,
  SkillProfile,
  SOW,
  WeekKey,
} from '../domain/types';

/** Public store surface — every mutation views/hooks can call. */
export interface CockpitStore {
  data: AppState;

  // bulk
  replaceAll(next: AppState): void;
  resetToSeed(): void;

  // skill profiles (admin)
  addSkillProfile(name: string, premiumFlex: boolean): void;
  updateSkillProfile(id: ID, patch: Partial<Pick<SkillProfile, 'name' | 'premiumFlex'>>): void;
  removeSkillProfile(id: ID): { ok: boolean; usage?: { resources: number; demandLines: number } };
  reorderSkillProfiles(orderedIds: ID[]): void;

  // config
  updateRateCard(patch: Partial<RateCard>): void;
  updateFiscalConfig(patch: Partial<FiscalConfig>): void;
  setBusinessDayOverride(monthKey: MonthKey, businessDays: number | null): void;

  // resources (supply)
  addResource(input: Omit<Resource, 'id'>): Resource;
  updateResource(id: ID, patch: Partial<Omit<Resource, 'id'>>): void;
  removeResource(id: ID): { removed: boolean; softDeleted: boolean };

  // allocations (sparse weekly %)
  setAllocation(resourceId: ID, weekKey: WeekKey, pct: number): void;

  // sows
  addSow(input: Omit<SOW, 'id'>): SOW;
  updateSow(id: ID, patch: Partial<Omit<SOW, 'id'>>): void;
  removeSow(id: ID): { ok: boolean; usedByProjects?: number };

  // projects
  addProject(input: Omit<Project, 'id'>): Project;
  updateProject(id: ID, patch: Partial<Omit<Project, 'id'>>): void;
  removeProject(id: ID): void;

  // demand (monthly FTE by skill)
  upsertDemandLine(input: Omit<DemandLine, 'id'>): void;
  removeDemandLine(id: ID): void;

  // commitments
  setCommitment(quarterKey: QuarterKey, committed: number): void;
}

/** Stamp `meta.updatedAt` while returning a fresh AppState (never mutates `prev`). */
function touch(prev: AppState, changes: Partial<AppState>): AppState {
  return {
    ...prev,
    ...changes,
    meta: { ...prev.meta, updatedAt: new Date().toISOString() },
  };
}

export const useStore = create<CockpitStore>()((set, get) => ({
  data: loadFromLocalStorage() ?? seedState(),

  // ── bulk ──────────────────────────────────────────────────────────────────

  replaceAll(next) {
    set(() => ({ data: touch(next, {}) }));
  },

  resetToSeed() {
    set(() => ({ data: touch(seedState(), {}) }));
  },

  // ── skill profiles ──────────────────────────────────────────────────────────

  addSkillProfile(name, premiumFlex) {
    set((s) => {
      const maxOrder = s.data.skillProfiles.reduce((m, p) => Math.max(m, p.order), -1);
      const profile: SkillProfile = { id: newId(), name, premiumFlex, order: maxOrder + 1 };
      return { data: touch(s.data, { skillProfiles: [...s.data.skillProfiles, profile] }) };
    });
  },

  updateSkillProfile(id, patch) {
    set((s) => ({
      data: touch(s.data, {
        skillProfiles: s.data.skillProfiles.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }),
    }));
  },

  removeSkillProfile(id) {
    const { data } = get();
    const resources = data.resources.filter((r) => r.skillProfileId === id).length;
    const demandLines = data.demandLines.filter((l) => l.skillProfileId === id).length;
    if (resources > 0 || demandLines > 0) {
      return { ok: false, usage: { resources, demandLines } };
    }
    set((s) => ({
      data: touch(s.data, {
        skillProfiles: s.data.skillProfiles.filter((p) => p.id !== id),
      }),
    }));
    return { ok: true };
  },

  reorderSkillProfiles(orderedIds) {
    set((s) => {
      const rank = new Map<ID, number>(orderedIds.map((id, i) => [id, i]));
      const next = s.data.skillProfiles
        .map((p) => ({ ...p, order: rank.get(p.id) ?? p.order }))
        .sort((a, b) => a.order - b.order);
      return { data: touch(s.data, { skillProfiles: next }) };
    });
  },

  // ── config ────────────────────────────────────────────────────────────────

  updateRateCard(patch) {
    set((s) => ({ data: touch(s.data, { rateCard: { ...s.data.rateCard, ...patch } }) }));
  },

  updateFiscalConfig(patch) {
    set((s) => ({ data: touch(s.data, { fiscalConfig: { ...s.data.fiscalConfig, ...patch } }) }));
  },

  setBusinessDayOverride(monthKey, businessDays) {
    set((s) => {
      const without = s.data.businessDayOverrides.filter((o) => o.monthKey !== monthKey);
      const next =
        businessDays === null ? without : [...without, { monthKey, businessDays }];
      return { data: touch(s.data, { businessDayOverrides: next }) };
    });
  },

  // ── resources ─────────────────────────────────────────────────────────────

  addResource(input) {
    const resource: Resource = { ...input, id: newId() };
    set((s) => ({ data: touch(s.data, { resources: [...s.data.resources, resource] }) }));
    return resource;
  },

  updateResource(id, patch) {
    set((s) => ({
      data: touch(s.data, {
        resources: s.data.resources.map((r) => (r.id === id ? { ...r, ...patch } : r)),
      }),
    }));
  },

  removeResource(id) {
    const { data } = get();
    const hasAllocations = data.allocations.some((a) => a.resourceId === id);
    if (hasAllocations) {
      set((s) => ({
        data: touch(s.data, {
          resources: s.data.resources.map((r) => (r.id === id ? { ...r, active: false } : r)),
        }),
      }));
      return { removed: false, softDeleted: true };
    }
    set((s) => ({
      data: touch(s.data, { resources: s.data.resources.filter((r) => r.id !== id) }),
    }));
    return { removed: true, softDeleted: false };
  },

  // ── allocations ─────────────────────────────────────────────────────────────

  setAllocation(resourceId, weekKey, pct) {
    set((s) => {
      const without = s.data.allocations.filter(
        (a) => !(a.resourceId === resourceId && a.weekKey === weekKey),
      );
      const next = pct <= 0 ? without : [...without, { resourceId, weekKey, pct }];
      return { data: touch(s.data, { allocations: next }) };
    });
  },

  // ── sows ──────────────────────────────────────────────────────────────────

  addSow(input) {
    const sow: SOW = { ...input, id: newId() };
    set((s) => ({ data: touch(s.data, { sows: [...s.data.sows, sow] }) }));
    return sow;
  },

  updateSow(id, patch) {
    set((s) => ({
      data: touch(s.data, {
        sows: s.data.sows.map((w) => (w.id === id ? { ...w, ...patch } : w)),
      }),
    }));
  },

  removeSow(id) {
    const { data } = get();
    const usedByProjects = data.projects.filter((p) => p.sowId === id).length;
    if (usedByProjects > 0) {
      return { ok: false, usedByProjects };
    }
    set((s) => ({ data: touch(s.data, { sows: s.data.sows.filter((w) => w.id !== id) }) }));
    return { ok: true };
  },

  // ── projects ────────────────────────────────────────────────────────────────

  addProject(input) {
    const project: Project = { ...input, id: newId() };
    set((s) => ({ data: touch(s.data, { projects: [...s.data.projects, project] }) }));
    return project;
  },

  updateProject(id, patch) {
    set((s) => ({
      data: touch(s.data, {
        projects: s.data.projects.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      }),
    }));
  },

  removeProject(id) {
    set((s) => ({
      data: touch(s.data, {
        projects: s.data.projects.filter((p) => p.id !== id),
        demandLines: s.data.demandLines.filter((l) => l.projectId !== id),
      }),
    }));
  },

  // ── demand ────────────────────────────────────────────────────────────────

  upsertDemandLine(input) {
    set((s) => {
      const matches = (l: DemandLine): boolean =>
        l.projectId === input.projectId &&
        l.skillProfileId === input.skillProfileId &&
        l.monthKey === input.monthKey;

      if (input.fte <= 0) {
        return { data: touch(s.data, { demandLines: s.data.demandLines.filter((l) => !matches(l)) }) };
      }

      const existing = s.data.demandLines.find(matches);
      const next: DemandLine[] = existing
        ? s.data.demandLines.map((l) =>
            matches(l) ? { ...l, fte: input.fte, demandClass: input.demandClass } : l,
          )
        : [...s.data.demandLines, { ...input, id: newId() }];

      return { data: touch(s.data, { demandLines: next }) };
    });
  },

  removeDemandLine(id) {
    set((s) => ({
      data: touch(s.data, { demandLines: s.data.demandLines.filter((l) => l.id !== id) }),
    }));
  },

  // ── commitments ─────────────────────────────────────────────────────────────

  setCommitment(quarterKey, committed) {
    set((s) => {
      const without = s.data.quarterCommitments.filter((c) => c.quarterKey !== quarterKey);
      const next = committed <= 0 ? without : [...without, { quarterKey, committed }];
      return { data: touch(s.data, { quarterCommitments: next }) };
    });
  },
}));
