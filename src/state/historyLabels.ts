/**
 * The words on each undo step: one entry per store action, built from the
 * action's arguments and the snapshot BEFORE it ran (so a removed project still
 * has a name). src/state/history.ts records; this only describes.
 *
 * `key` makes typing coalesce: consecutive calls with the same key within
 * COALESCE_MS are one step. It names the action and the thing edited, never the
 * value, so "1", "1.", "1.5" into one cell fold together and the next cell does
 * not. Actions that are one deliberate click (add, remove, archive, shift,
 * import) give no key and are always their own step.
 *
 * An action missing from the table still records, as "Edit"; the label is the
 * only thing missing. store.test.ts pins that every action has an entry.
 */

import type { AppState, ID } from '@/domain/types';
import { monthLabel, weekLabel } from '@/engine/time';
import type { StepDescription } from './history';
import type { CockpitStore } from './slices/types';

type Actions = {
  [K in keyof CockpitStore as CockpitStore[K] extends (...args: never[]) => unknown
    ? K
    : never]: CockpitStore[K];
};
type Describe<K extends keyof Actions> = (
  args: Parameters<Actions[K]>,
  data: AppState,
) => StepDescription;

const SEP = ' · ';
const join = (...parts: Array<string | null | undefined>) =>
  parts.filter((p): p is string => typeof p === 'string' && p !== '').join(SEP);

const projectName = (d: AppState, id: ID) => d.projects.find((p) => p.id === id)?.name;
const resourceName = (d: AppState, id: ID) => d.resources.find((r) => r.id === id)?.name;
const skillName = (d: AppState, id: ID) => d.skillProfiles.find((s) => s.id === id)?.name;
const row = (d: AppState, id: ID) => d.estimateRows.find((r) => r.id === id);
const rowProject = (d: AppState, rowId: ID) => {
  const r = row(d, rowId);
  return r ? projectName(d, r.projectId) : undefined;
};
const patchKeys = (patch: object) => Object.keys(patch).sort().join(',');
const safeMonth = (m: string) => (/^\d{4}-\d{2}$/.test(m) ? monthLabel(m) : m);
const safeWeek = (w: string) => {
  const month = w.slice(0, 7);
  try {
    return `${safeMonth(month)} ${weekLabel(w)}`;
  } catch {
    return w;
  }
};

const PROJECT_FIELD: Record<string, string> = {
  name: 'Rename project',
  description: 'Edit description',
  fundingSource: 'Edit funding source',
  descoped: 'Edit descoped',
  archived: 'Archive project',
  clientEstimate: 'Edit client estimate',
  creditWo: 'Edit credit Work Order',
};

export const HISTORY_LABELS: { [K in keyof Actions]: Describe<K> } = {
  // Capacity / Team
  addSkillProfile: ([name]) => ({ label: join('Add skill profile', name) }),
  updateSkillProfile: ([id, patch], d) => ({
    label: join('Edit skill profile', skillName(d, id)),
    key: `updateSkillProfile:${id}:${patchKeys(patch)}`,
  }),
  removeSkillProfile: ([id], d) => ({ label: join('Remove skill profile', skillName(d, id)) }),
  reorderSkillProfiles: () => ({ label: 'Reorder skill profiles' }),
  addResource: ([input]) => ({ label: join('Add person', input.name, input.quarterKey) }),
  updateResource: ([id, patch], d) => ({
    label: join('Edit person', resourceName(d, id)),
    key: `updateResource:${id}:${patchKeys(patch)}`,
  }),
  addExistingResourceToQuarter: ([id, q], d) => ({
    label: join('Add to roster', resourceName(d, id), q),
  }),
  removeResourceFromQuarter: ([id, q], d) => ({
    label: join('Remove from roster', resourceName(d, id), q),
  }),
  removeResource: ([id], d) => ({ label: join('Remove person', resourceName(d, id)) }),
  copyRosterFromQuarter: ([from, to]) => ({ label: join('Copy roster', `${from} → ${to}`) }),
  setAllocation: ([id, week], d) => ({
    label: join('Edit allocation', resourceName(d, id), safeWeek(week)),
    key: `setAllocation:${id}:${week}`,
  }),

  // Quotations
  addProject: ([name]) => ({ label: join('Add project', name) }),
  updateProject: ([id, patch], d) => {
    const fields = Object.keys(patch);
    const verb =
      fields.length === 1
        ? fields[0] === 'archived' && patch.archived === false
          ? 'Restore project'
          : (PROJECT_FIELD[fields[0]] ?? 'Edit project')
        : 'Edit project';
    return {
      label: join(verb, projectName(d, id)),
      key: `updateProject:${id}:${patchKeys(patch)}`,
    };
  },
  setProjectFundingSplit: ([id], d) => ({ label: join('Edit funding split', projectName(d, id)) }),
  setProjectQuarterWO: ([id, q, sow], d) => ({
    label: join(sow === null ? 'Decontract' : `Contract to ${sow}`, projectName(d, id), q),
  }),
  removeProject: ([id], d) => ({ label: join('Remove project', projectName(d, id)) }),
  duplicateProject: ([id, q], d) => ({ label: join('Duplicate project', projectName(d, id), q) }),
  extendProjectHorizon: ([id], d) => ({ label: join('Extend horizon', projectName(d, id)) }),
  removeProjectEstimateMonth: ([id, m], d) => ({
    label: join('Remove month', projectName(d, id), safeMonth(m)),
  }),
  shiftProjectHorizon: ([id, delta], d) => ({
    label: join(
      `Shift ${delta > 0 ? '+' : ''}${delta} month${Math.abs(delta) === 1 ? '' : 's'}`,
      projectName(d, id),
    ),
  }),
  setProjectArchived: ([id, archived], d) => ({
    label: join(archived ? 'Archive project' : 'Restore project', projectName(d, id)),
  }),
  setManualOrder: () => ({ label: 'Reorder projects' }),

  // Estimates
  addEstimateRow: ([projectId, role], d) => ({
    label: join('Add role', role, projectName(d, projectId)),
  }),
  updateEstimateRow: ([id, patch], d) => ({
    label: join('Edit role', row(d, id)?.roleLabel, rowProject(d, id)),
    key: `updateEstimateRow:${id}:${patchKeys(patch)}`,
  }),
  setRowRateOverride: ([id, rate], d) => ({
    label: join(rate === null ? 'Clear rate override' : 'Edit rate override', rowProject(d, id)),
    key: `setRowRateOverride:${id}`,
  }),
  removeEstimateRow: ([id], d) => ({
    label: join('Remove role', row(d, id)?.roleLabel, rowProject(d, id)),
  }),
  reorderEstimateRows: ([projectId], d) => ({
    label: join('Reorder roles', projectName(d, projectId)),
  }),
  setEstimate: ([rowId, month], d) => ({
    label: join('Edit estimate', rowProject(d, rowId), safeMonth(month)),
    key: `setEstimate:${rowId}:${month}`,
  }),

  // Contract
  addSow: ([code]) => ({ label: join('Add Work Order', code) }),
  updateSow: ([code, patch]) => ({
    label: join('Edit Work Order', code),
    key: `updateSow:${code}:${patchKeys(patch)}`,
  }),
  removeSow: ([code]) => ({ label: join('Remove Work Order', code) }),
  reorderSows: () => ({ label: 'Reorder Work Orders' }),

  // Data & Settings
  replaceAll: () => ({ label: 'Import data' }),
  resetToSeed: () => ({ label: 'Reset to demo data' }),
  updateRateConfig: ([patch]) => ({
    label: 'Edit rate card',
    key: `updateRateConfig:${patchKeys(patch)}`,
  }),
  setBusinessDayOverride: ([m, days]) => ({
    label: join(days === null ? 'Clear business days' : 'Edit business days', safeMonth(m)),
    key: `setBusinessDayOverride:${m}`,
  }),
  addProjectName: ([name]) => ({ label: join('Add standard name', name) }),
  addProjectNames: ([names]) => ({ label: `Add ${names.length} standard names` }),
  renameProjectName: ([id], d) => ({
    label: join('Rename standard name', d.projectNames.find((n) => n.id === id)?.name),
  }),
  removeProjectName: ([id], d) => ({
    label: join('Remove standard name', d.projectNames.find((n) => n.id === id)?.name),
  }),

  // Plans
  linkPlan: ([id], d) => ({ label: join('Link plan', projectName(d, id)) }),
  unlinkPlan: ([id], d) => ({ label: join('Unlink plan', projectName(d, id)) }),
};

/** The description for one action call. Unknown actions read "Edit". */
export function describeAction(name: string, args: unknown[], data: AppState): StepDescription {
  const entry = (HISTORY_LABELS as Record<string, Describe<keyof Actions> | undefined>)[name];
  if (!entry) return { label: 'Edit' };
  try {
    return entry(args as never, data);
  } catch {
    return { label: 'Edit' };
  }
}
