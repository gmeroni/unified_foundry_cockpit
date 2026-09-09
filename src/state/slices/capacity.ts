// T1 capacity: skill profiles, resources and their weekly allocation cells.

import type { Allocation, Area, ID, Resource, SkillProfile, WeekKey } from '@/domain/types';
import type { Slice } from './types';
import { newId } from '@/lib/ids';
import { nextOrder, patchById, touch, upsertCell } from './shared';

/** Result of a guarded skill-profile removal. */
export interface RemoveSkillResult {
  ok: boolean;
  usage?: { resources: number; estimateRows: number };
}

export interface CapacitySlice {
  addSkillProfile: (name: string) => SkillProfile;
  updateSkillProfile: (id: ID, patch: { name?: string; premiumFlex?: boolean }) => void;
  removeSkillProfile: (id: ID) => RemoveSkillResult;
  reorderSkillProfiles: (orderedIds: ID[]) => void;

  addResource: (input: { name: string; area: Area; skillProfileId: ID }) => Resource;
  updateResource: (
    id: ID,
    patch: Partial<Pick<Resource, 'name' | 'area' | 'skillProfileId'>>,
  ) => void;
  removeResource: (id: ID) => void;

  /** Sparse: fte <= 0 clears the cell. */
  setAllocation: (resourceId: ID, weekKey: WeekKey, fte: number) => void;
}

export const createCapacitySlice: Slice<CapacitySlice> = (set) => ({
  addSkillProfile: (name) => {
    // Built INSIDE set() so `order` is derived from the snapshot the insert
    // actually lands on. Deriving it from a get() read first meant an
    // interleaved add could produce two profiles with the same order.
    let created!: SkillProfile;
    set((state) => {
      created = {
        id: newId(),
        name,
        premiumFlex: false,
        order: nextOrder(state.data.skillProfiles),
      };
      return {
        data: touch(state.data, { skillProfiles: [...state.data.skillProfiles, created] }),
      };
    });
    return created;
  },

  updateSkillProfile: (id, patch) =>
    set((state) => {
      const skillProfiles = patchById(state.data.skillProfiles, (s) => s.id === id, patch);
      return skillProfiles ? { data: touch(state.data, { skillProfiles }) } : state;
    }),

  removeSkillProfile: (id) => {
    let result: RemoveSkillResult = { ok: true };
    set((state) => {
      const resources = state.data.resources.filter((r) => r.skillProfileId === id).length;
      const estimateRows = state.data.estimateRows.filter((r) => r.skillProfileId === id).length;
      if (resources > 0 || estimateRows > 0) {
        result = { ok: false, usage: { resources, estimateRows } };
        return state;
      }
      return {
        data: touch(state.data, {
          skillProfiles: state.data.skillProfiles.filter((s) => s.id !== id),
        }),
      };
    });
    return result;
  },

  reorderSkillProfiles: (orderedIds) =>
    set((state) => {
      const orderById = new Map(orderedIds.map((id, i) => [id, i]));
      const skillProfiles = state.data.skillProfiles
        .map((s) => ({ ...s, order: orderById.get(s.id) ?? s.order }))
        .sort((a, b) => a.order - b.order);
      return { data: touch(state.data, { skillProfiles }) };
    }),

  addResource: ({ name, area, skillProfileId }) => {
    let created!: Resource;
    set((state) => {
      created = { id: newId(), name, area, skillProfileId, order: nextOrder(state.data.resources) };
      return { data: touch(state.data, { resources: [...state.data.resources, created] }) };
    });
    return created;
  },

  updateResource: (id, patch) =>
    set((state) => {
      const resources = patchById(state.data.resources, (r) => r.id === id, patch);
      return resources ? { data: touch(state.data, { resources }) } : state;
    }),

  removeResource: (id) =>
    set((state) => ({
      data: touch(state.data, {
        resources: state.data.resources.filter((r) => r.id !== id),
        allocations: state.data.allocations.filter((a) => a.resourceId !== id),
      }),
    })),

  setAllocation: (resourceId, weekKey, fte) =>
    set((state) => {
      const hit = (a: Allocation) => a.resourceId === resourceId && a.weekKey === weekKey;
      const allocations = upsertCell(
        state.data.allocations,
        hit,
        fte > 0 ? { resourceId, weekKey, fte } : null,
        (existing) => existing.fte === fte,
      );
      return allocations ? { data: touch(state.data, { allocations }) } : state;
    }),
});
