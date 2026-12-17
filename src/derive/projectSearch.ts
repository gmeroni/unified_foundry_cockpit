// Finding a project by what a person would type: its name, its free-text
// description, or a Work Order code it is contracted to.
//
// SHARED BY TWO VIEWS, which is why it is here and not in either of them: the
// Demand page's finder (src/views/Demand/projectFinder.ts re-exports these, and
// its header says why the search is not quarter-scoped) and the Delivery plans
// page's quotation tray. ESLint forbids a view reaching into another view.
//
// WHAT IT MATCHES: the description is in because it is the only field that
// records why an estimate exists and who asked for it -- there is no
// `requestedBy` -- so it is where that context lives when it lives anywhere.

import type { Project } from '@/domain/types';

export type Searchable = Pick<Project, 'name' | 'description' | 'woByQuarter'>;

/** Normalise once in the caller, so a list scan does not redo it per project. */
export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase();
}

/**
 * True when `project` matches `query` (already normalised). An empty query
 * matches everything, so the caller can apply this unconditionally.
 */
export function matchesQuery(project: Searchable, query: string): boolean {
  if (query === '') return true;
  if (project.name.toLowerCase().includes(query)) return true;
  if (project.description.toLowerCase().includes(query)) return true;
  for (const code of Object.values(project.woByQuarter)) {
    if (code.toLowerCase().includes(query)) return true;
  }
  return false;
}
