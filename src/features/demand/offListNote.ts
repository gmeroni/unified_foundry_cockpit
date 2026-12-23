// The two non-component halves of OffListMark.tsx: the id of the one name
// <datalist>, and the sentence an off-list mark stands for. Apart from the
// component so that file exports nothing but components (react-refresh).

import { useProjectNameReport } from '@/state/hooks';

/** The `<datalist>` every project-name input points at; Demand's index.tsx renders it once. */
export const PROJECT_NAME_LIST_ID = 'project-name-suggestions';

/** The sentence the mark stands for, or null when the project's name is on the list. */
export function useOffListNote(projectId: string): string | null {
  const report = useProjectNameReport();
  if (!report.offListProjectIds.has(projectId)) return null;
  const suggestion = report.suggestionFor.get(projectId);
  return suggestion
    ? `Not a standard project name. The standard name is probably “${suggestion}”.`
    : 'Not a standard project name. Rename it to one on the list, or add it on the Data page.';
}
