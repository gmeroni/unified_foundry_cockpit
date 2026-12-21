// The single Zustand store: one immutable `data: AppState` snapshot, assembled
// from per-domain slices in state/slices/.
//
// Every mutator produces a fresh snapshot with meta.updatedAt bumped — or hands
// back the SAME state object when nothing actually changed, so a no-op edit
// costs neither a re-render nor a 124 KB save.
//
// This file was 655 lines covering eight domains, with the same find-then-patch
// shape written out eight times and four near-identical horizon actions. The
// shapes now live once in slices/shared.ts.

import { create } from 'zustand';
import { seedState } from './seed';
import { createCapacitySlice } from './slices/capacity';
import { createContractSlice } from './slices/contract';
import { createEstimatesSlice } from './slices/estimates';
import { createPlansSlice } from './slices/plans';
import { createProjectNamesSlice } from './slices/projectNames';
import { createProjectsSlice } from './slices/projects';
import { createSettingsSlice } from './slices/settings';
import type { CockpitStore } from './slices/types';
import { refuseWrite } from './writeScope';

export type { CockpitStore } from './slices/types';
export type { RemoveSkillResult } from './slices/capacity';
export type { HorizonExtension } from './slices/projects';
export type {
  AddProjectNameResult,
  AddProjectNamesResult,
  RenameProjectNameResult,
} from './slices/projectNames';

// `seedState()` and not the browser's localStorage cache: the real snapshot
// arrives from the server as props and StateProvider writes it in before the
// first render (src/state/StateProvider.tsx). Reading localStorage here was the
// old boot's fallback, and it is what let a tab that could not reach the store
// carry on against a private copy of the data. The seed is the placeholder for
// the microseconds between this module evaluating and that adoption.
export const useStore = create<CockpitStore>()((set, get, api) => {
  // EVERY ACTION WRITES THROUGH THIS `set`, so the write scope is one check
  // here rather than one in each of forty actions (src/state/writeScope.ts says
  // why the store refuses at all when the server already does). A refused edit
  // leaves the state as it was.
  const scoped: typeof set = ((partial: unknown, replace?: boolean) => {
    const prev = get();
    const next =
      typeof partial === 'function' ? (partial as (s: CockpitStore) => unknown)(prev) : partial;
    const nextData = (next as Partial<CockpitStore> | null)?.data;
    if (nextData !== undefined && refuseWrite(prev.data, nextData) !== null) return;
    (set as (p: unknown, r?: boolean) => void)(next, replace);
  }) as typeof set;
  const args = [scoped, get, api] as const;
  return {
    data: seedState(),
    ...createCapacitySlice(...args),
    ...createProjectsSlice(...args),
    ...createEstimatesSlice(...args),
    ...createContractSlice(...args),
    ...createSettingsSlice(...args),
    ...createProjectNamesSlice(...args),
    ...createPlansSlice(...args),
  };
});
