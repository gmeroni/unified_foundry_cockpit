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
import { bindHistory, recordLoose, runAction } from './history';
import { describeAction } from './historyLabels';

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
  // UNDO HISTORY (src/state/history.ts). Every committed change is recorded:
  // inside an action it belongs to that action's step; outside any action
  // `recordLoose` makes it a step of its own, so the chain never breaks.
  const recorded: typeof set = ((partial: unknown, replace?: boolean) => {
    const before = get().data;
    (scoped as (p: unknown, r?: boolean) => void)(partial, replace);
    recordLoose(before, get().data);
  }) as typeof set;
  bindHistory({
    read: () => get().data,
    commit: (data) => scoped({ data }),
  });
  const args = [recorded, get, api] as const;
  return {
    data: seedState(),
    ...withSteps({
      ...createCapacitySlice(...args),
      ...createProjectsSlice(...args),
      ...createEstimatesSlice(...args),
      ...createContractSlice(...args),
      ...createSettingsSlice(...args),
      ...createProjectNamesSlice(...args),
      ...createPlansSlice(...args),
    }),
  };

  // Each action call is one undo step, labelled from its arguments and the
  // snapshot before it ran (src/state/historyLabels.ts).
  function withSteps<T extends object>(actions: T): T {
    const out: Record<string, unknown> = {};
    for (const [name, fn] of Object.entries(actions)) {
      out[name] =
        typeof fn === 'function'
          ? (...callArgs: unknown[]) =>
              runAction(
                (before) => describeAction(name, callArgs, before),
                () => (fn as (...a: unknown[]) => unknown)(...callArgs),
              )
          : fn;
    }
    return out as T;
  }
});
