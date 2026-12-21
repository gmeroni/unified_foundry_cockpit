// Quotation <-> plan links (schema v15). A link says "this quotation is
// delivered by that plan in the imported planning export"; many-to-many, the
// (projectId, planId) pair unique. The plans themselves are not state -- they
// live in `source_import` and arrive through usePlanSources().
//
// BOTH ACTIONS ARE IDEMPOTENT, and return the SAME state when nothing changes,
// so linking twice (a double click, a stale checkbox) costs neither a re-render
// nor a save.
//
// A link to a project that does not exist is REFUSED here (a no-op), not stored:
// `plan_link.project_id` is a foreign key, and a dangling link would answer
// every later autosave 400. `planId` is not checked against any import -- no FK,
// because a plan missing from the next export must not break saving.
//
// THE MONITOR'S SETTINGS ARE NOT HERE (A3). `tagRules`, `deliveryConfig` and
// `burnArchive` are still in AppState (the schema did not move), but they are
// changed by Delivery Monitor's own ops (src/domain/monitor.ts, POST
// /api/monitor) and a snapshot save no longer writes them (db/snapshot.ts
// `MONITOR_TABLES`). An action here would change the browser's copy and save
// nothing, so there is none.
//
// The other half of the link invariant -- removing a project removes its links --
// is in `withProjects` (./shared.ts), so it holds on every path that drops one.

import type { ID } from '@/domain/types';
import type { Slice } from './types';
import { touch } from './shared';

export interface PlansSlice {
  /** Link a quotation to a plan. No-op when already linked or the project is unknown. */
  linkPlan: (projectId: ID, planId: string) => void;
  /** Remove one link. No-op when it is not there. */
  unlinkPlan: (projectId: ID, planId: string) => void;
}

export const createPlansSlice: Slice<PlansSlice> = (set) => ({
  linkPlan: (projectId, planId) =>
    set((state) => {
      // Stored as the schema and validators demand: trimmed and non-empty.
      const plan = planId.trim();
      if (plan === '') return state;
      if (!state.data.projects.some((p) => p.id === projectId)) return state;
      if (state.data.planLinks.some((l) => l.projectId === projectId && l.planId === plan)) {
        return state;
      }
      return {
        data: touch(state.data, {
          planLinks: [...state.data.planLinks, { projectId, planId: plan }],
        }),
      };
    }),

  unlinkPlan: (projectId, planId) =>
    set((state) => {
      const planLinks = state.data.planLinks.filter(
        (l) => !(l.projectId === projectId && l.planId === planId),
      );
      return planLinks.length === state.data.planLinks.length
        ? state
        : { data: touch(state.data, { planLinks }) };
    }),
});
