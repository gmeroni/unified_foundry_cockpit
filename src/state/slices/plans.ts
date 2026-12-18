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
// TAG RULINGS (`tagRules`, schema v15): "the DevOps tag X counts as project name
// Y", or as not project work (null). Identity is the tag's KEY
// (`projectNameKey`): "PMO/SM" and "pmo/sm" are ONE rule, so `setTagRule` is an
// upsert by key -- a replaced rule keeps its array position and adopts the new
// spelling -- and `removeTagRule` removes by key. Both are idempotent and return
// the SAME state when nothing changes. A rule is NOT tied to a project: the name
// is an open string, a rule to a name that no longer exists is shown as stale by
// the view, and removing a project prunes no rule (`withProjects` leaves them).
//
// DELIVERY SETTINGS (schema v16): `deliveryConfig.mdPerSp`, the man-days one DevOps
// story point is worth (ONE global factor), and `burnArchive`, the project names whose
// burn line is hidden. Archiving hides and deletes nothing. `setMdPerSp` refuses a
// non-finite or non-positive value; `archiveBurnName` upserts and `restoreBurnName`
// removes, both by KEY (`projectNameKey`), and all three return the SAME state when
// nothing changes.
//
// The other half of the link invariant -- removing a project removes its links --
// is in `withProjects` (./shared.ts), so it holds on every path that drops one.

import type { ID } from '@/domain/types';
import { normaliseProjectName, projectNameKey } from '@/derive/projectNames';
import type { Slice } from './types';
import { touch } from './shared';

export interface PlansSlice {
  /** Link a quotation to a plan. No-op when already linked or the project is unknown. */
  linkPlan: (projectId: ID, planId: string) => void;
  /** Remove one link. No-op when it is not there. */
  unlinkPlan: (projectId: ID, planId: string) => void;
  /**
   * Rule that a DevOps tag counts as a project name, or (null) as not project
   * work. Upsert by tag key. No-op on an empty tag, a blank name, or a rule
   * identical to the stored one.
   */
  setTagRule: (tag: string, projectName: string | null) => void;
  /** Remove the ruling on a tag, by key. No-op when there is none. */
  removeTagRule: (tag: string) => void;
  /** Set the story-point -> man-day factor. Refused (no change) when not finite or <= 0; no-op when equal. */
  setMdPerSp: (value: number) => void;
  /** Hide a project name's burn line. Upsert by key; no-op on a blank name or one already archived. */
  archiveBurnName: (name: string) => void;
  /** Show a project name's burn line again, by key. No-op when it is not archived. */
  restoreBurnName: (name: string) => void;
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

  setTagRule: (tag, projectName) =>
    set((state) => {
      const name = normaliseProjectName(tag);
      if (name === '') return state;
      // Trimmed only, as the schema and validators demand: a project name's inner
      // spacing is the report's to offer, not this action's to rewrite.
      const project = projectName === null ? null : projectName.trim();
      if (project === '') return state;
      const key = projectNameKey(name);
      const at = state.data.tagRules.findIndex((r) => projectNameKey(r.tag) === key);
      const rule = { tag: name, projectName: project };
      if (at === -1)
        return { data: touch(state.data, { tagRules: [...state.data.tagRules, rule] }) };
      const stored = state.data.tagRules[at];
      if (stored.tag === rule.tag && stored.projectName === rule.projectName) return state;
      const tagRules = state.data.tagRules.map((r, i) => (i === at ? rule : r));
      return { data: touch(state.data, { tagRules }) };
    }),

  removeTagRule: (tag) =>
    set((state) => {
      const key = projectNameKey(tag);
      const tagRules = state.data.tagRules.filter((r) => projectNameKey(r.tag) !== key);
      return tagRules.length === state.data.tagRules.length
        ? state
        : { data: touch(state.data, { tagRules }) };
    }),

  setMdPerSp: (value) =>
    set((state) => {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return state;
      if (state.data.deliveryConfig.mdPerSp === value) return state;
      return { data: touch(state.data, { deliveryConfig: { mdPerSp: value } }) };
    }),

  archiveBurnName: (name) =>
    set((state) => {
      const projectName = normaliseProjectName(name);
      if (projectName === '') return state;
      const key = projectNameKey(projectName);
      const at = state.data.burnArchive.findIndex((b) => projectNameKey(b.projectName) === key);
      if (at === -1) {
        return {
          data: touch(state.data, { burnArchive: [...state.data.burnArchive, { projectName }] }),
        };
      }
      // Already archived: keep the stored spelling and position (idempotent).
      return state;
    }),

  restoreBurnName: (name) =>
    set((state) => {
      const key = projectNameKey(name);
      const burnArchive = state.data.burnArchive.filter(
        (b) => projectNameKey(b.projectName) !== key,
      );
      return burnArchive.length === state.data.burnArchive.length
        ? state
        : { data: touch(state.data, { burnArchive }) };
    }),
});
