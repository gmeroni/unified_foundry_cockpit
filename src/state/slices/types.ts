// The composed store type, and the shape every slice is written against.
//
// store.ts was one 655-line file mixing eight domains. Each slice now owns its
// own actions and its own interface; this module stitches them together so a
// slice can still reach the whole store when it genuinely needs to.

import type { StateCreator } from 'zustand';
import type { AppState } from '@/domain/types';
import type { CapacitySlice } from './capacity';
import type { ContractSlice } from './contract';
import type { EstimatesSlice } from './estimates';
import type { PlansSlice } from './plans';
import type { ProjectNamesSlice } from './projectNames';
import type { ProjectsSlice } from './projects';
import type { SettingsSlice } from './settings';

/** The single snapshot every slice reads and replaces. */
export interface DataSlice {
  data: AppState;
}

export type CockpitStore = DataSlice &
  CapacitySlice &
  ProjectsSlice &
  EstimatesSlice &
  ContractSlice &
  SettingsSlice &
  ProjectNamesSlice &
  PlansSlice;

/** A slice creator: sees the whole store, contributes only its own actions. */
export type Slice<T> = StateCreator<CockpitStore, [], [], T>;
