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
import { loadFromLocalStorage } from './persistence';
import { createCapacitySlice } from './slices/capacity';
import { createContractSlice } from './slices/contract';
import { createEstimatesSlice } from './slices/estimates';
import { createProjectsSlice } from './slices/projects';
import { createSettingsSlice } from './slices/settings';
import type { CockpitStore } from './slices/types';

export type { CockpitStore } from './slices/types';
export type { RemoveSkillResult } from './slices/capacity';
export type { HorizonExtension } from './slices/projects';

export const useStore = create<CockpitStore>()((...args) => ({
  data: loadFromLocalStorage() ?? seedState(),
  ...createCapacitySlice(...args),
  ...createProjectsSlice(...args),
  ...createEstimatesSlice(...args),
  ...createContractSlice(...args),
  ...createSettingsSlice(...args),
}));
