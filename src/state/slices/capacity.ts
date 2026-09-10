// T1 capacity: skill profiles, resources and their weekly allocation cells.

import type {
  Allocation,
  AppState,
  Area,
  ID,
  Resource,
  SkillProfile,
  WeekKey,
} from '@/domain/types';
import type { Slice } from './types';
import { newId } from '@/lib/ids';
import { quarterKeyOf, quarterMonths, weekKey } from '@/engine';
// The barrel deliberately withholds parseWeekKey (see its header): it had no
// consumer outside the engine. It has one now -- deriving a cell's quarter is
// exactly the inverse of weekKey, and re-slicing the string here would be a
// second implementation of it.
import { parseWeekKey } from '@/engine/time';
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

  /** Adds the person AND their membership in `quarterKey`, in one snapshot. */
  addResource: (input: {
    name: string;
    area: Area;
    skillProfileId: ID;
    quarterKey: string;
  }) => Resource;

  /**
   * Person-level facts, shared by every quarter they are staffed in. Deliberately
   * global: one person has one name, one area and one skill profile.
   *
   * The cost, stated rather than discovered: `skillProfileId` is what
   * supplyBySkillMonth groups by, so changing it while looking at Q4 also moves
   * Q3's supply, gap and heatmap. The view is what warns about that; see the
   * note above `updateResource`'s call site.
   */
  updateResource: (
    id: ID,
    patch: Partial<Pick<Resource, 'name' | 'area' | 'skillProfileId'>>,
  ) => void;

  /**
   * Put an EXISTING person on a quarter's roster. No new id, so re-staffing
   * someone next quarter cannot fork them into two people — which is what
   * `addResource` would do, since it always mints one.
   */
  addExistingResourceToQuarter: (resourceId: ID, quarterKey: string) => void;

  /**
   * Take one person off ONE quarter's roster, dropping that quarter's weekly
   * cells and nothing else. When it was their last quarter the `Resource` goes
   * too — an orphan would be reachable from no surface in the app AND would keep
   * its `skillProfileId` alive, so `removeSkillProfile` would refuse to delete a
   * profile as "in use by 1 resource" with nothing able to fix it.
   */
  removeResourceFromQuarter: (resourceId: ID, quarterKey: string) => void;

  /** They left the engagement: every quarter, every membership, every cell. */
  removeResource: (id: ID) => void;

  /**
   * Copy `from`'s roster and its weekly cells onto `to`, skipping anyone already
   * on `to`. Months map by position, so W2 of the source quarter's second month
   * becomes W2 of the target's second month.
   */
  copyRosterFromQuarter: (from: string, to: string) => { resources: number; cells: number };

  /**
   * Sparse: fte <= 0 clears the cell. REFUSED (a no-op) when the resource holds
   * no membership for the week's quarter — see the invariant on ResourceQuarter.
   */
  setAllocation: (resourceId: ID, weekKey: WeekKey, fte: number) => void;
}

/** The quarter a week cell belongs to. `2026-11-W2` -> `Q4.26`. */
const quarterOfWeek = (w: WeekKey): string => quarterKeyOf(parseWeekKey(w).monthKey);

const isMember = (state: AppState, resourceId: ID, quarterKey: string): boolean =>
  state.resourceQuarters.some((m) => m.resourceId === resourceId && m.quarterKey === quarterKey);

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

  addResource: ({ name, area, skillProfileId, quarterKey }) => {
    let created!: Resource;
    set((state) => {
      created = { id: newId(), name, area, skillProfileId, order: nextOrder(state.data.resources) };
      // Person and membership in ONE snapshot. Two mutations would leave a
      // window where the resource exists on no quarter and is therefore
      // invisible — and, if an autosave landed in it, would be garbage.
      return {
        data: touch(state.data, {
          resources: [...state.data.resources, created],
          resourceQuarters: [
            ...state.data.resourceQuarters,
            { resourceId: created.id, quarterKey },
          ],
        }),
      };
    });
    return created;
  },

  updateResource: (id, patch) =>
    set((state) => {
      const resources = patchById(state.data.resources, (r) => r.id === id, patch);
      return resources ? { data: touch(state.data, { resources }) } : state;
    }),

  addExistingResourceToQuarter: (resourceId, quarterKey) =>
    set((state) => {
      if (!state.data.resources.some((r) => r.id === resourceId)) return state;
      if (isMember(state.data, resourceId, quarterKey)) return state;
      return {
        data: touch(state.data, {
          resourceQuarters: [...state.data.resourceQuarters, { resourceId, quarterKey }],
        }),
      };
    }),

  removeResourceFromQuarter: (resourceId, quarterKey) =>
    set((state) => {
      if (!isMember(state.data, resourceId, quarterKey)) return state;

      const resourceQuarters = state.data.resourceQuarters.filter(
        (m) => !(m.resourceId === resourceId && m.quarterKey === quarterKey),
      );
      // THE BUG THIS EXISTS TO FIX. The predicate was `a.resourceId !== id`,
      // with no week component, so removing someone while looking at Q4 deleted
      // their Q3 capacity too.
      const allocations = state.data.allocations.filter(
        (a) => !(a.resourceId === resourceId && quarterOfWeek(a.weekKey) === quarterKey),
      );

      const stillStaffed = resourceQuarters.some((m) => m.resourceId === resourceId);
      return {
        data: touch(state.data, {
          resourceQuarters,
          allocations: stillStaffed
            ? allocations
            : // Last quarter: the person goes, and so does anything left keyed to
              // them. A surviving membership or cell would be a foreign-key
              // violation on the next write — a 400 that loses the edit, not a
              // cosmetic leak.
              allocations.filter((a) => a.resourceId !== resourceId),
          resources: stillStaffed
            ? state.data.resources
            : state.data.resources.filter((r) => r.id !== resourceId),
        }),
      };
    }),

  removeResource: (id) =>
    set((state) => ({
      data: touch(state.data, {
        resources: state.data.resources.filter((r) => r.id !== id),
        allocations: state.data.allocations.filter((a) => a.resourceId !== id),
        resourceQuarters: state.data.resourceQuarters.filter((m) => m.resourceId !== id),
      }),
    })),

  copyRosterFromQuarter: (from, to) => {
    let counts = { resources: 0, cells: 0 };
    set((state) => {
      if (from === to) return state;

      const already = new Set(
        state.data.resourceQuarters.filter((m) => m.quarterKey === to).map((m) => m.resourceId),
      );
      // Walked in roster order, not membership order, so the copied rows land in
      // the same relative order the people are in.
      const moving = state.data.resources.filter(
        (r) => isMember(state.data, r.id, from) && !already.has(r.id),
      );
      if (moving.length === 0) return state;

      // Positional month map: a quarter is always exactly three months, so the
      // i-th month of `from` becomes the i-th month of `to` and the week index
      // is carried across unchanged.
      const fromMonths = quarterMonths(from);
      const toMonths = quarterMonths(to);
      const shift = new Map(fromMonths.map((m, i) => [m, toMonths[i]]));

      const movingIds = new Set(moving.map((r) => r.id));
      const cells: Allocation[] = [];
      for (const a of state.data.allocations) {
        if (!movingIds.has(a.resourceId)) continue;
        const { monthKey, index } = parseWeekKey(a.weekKey);
        const target = shift.get(monthKey);
        if (!target) continue;
        cells.push({ resourceId: a.resourceId, weekKey: weekKey(target, index), fte: a.fte });
      }

      counts = { resources: moving.length, cells: cells.length };
      return {
        data: touch(state.data, {
          resourceQuarters: [
            ...state.data.resourceQuarters,
            ...moving.map((r) => ({ resourceId: r.id, quarterKey: to })),
          ],
          allocations: [...state.data.allocations, ...cells],
        }),
      };
    });
    return counts;
  },

  setAllocation: (resourceId, weekKey, fte) =>
    set((state) => {
      // The invariant's enforcement point. Refusing rather than throwing,
      // because every other mutator here no-ops on a bad id and a throw out of
      // an FteCell commit would take out a React event handler.
      //
      // It is not dead code: the grid renders member rows only, but a cell
      // commits on BLUR, and `adoptServerState` can replace the snapshot from
      // another tab mid-edit. Without this, that sequence writes a cell for a
      // quarter the person is no longer on — and an orphan cell is a foreign-key
      // violation on the next save, which db/api.ts answers 400 and
      // persistence.ts then re-sends forever.
      if (!isMember(state.data, resourceId, quarterOfWeek(weekKey))) return state;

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
