// Every project that names a Work Order, and how: what removing it would orphan.
//
// THE DATABASE IS WHY THIS EXISTS. `project_wo.sow_code` and `project.credit_wo`
// both REFERENCE `sow(code)` (db/schema.sql), so a snapshot in which a project
// names a code the registry no longer holds is refused by the next save --
// SQLSTATE 23503, which db/api.ts answers 400. The edit stays in the browser, so
// every save after it is refused as well, until the code is added back. The
// registry used to promise "projects keep the code as plain text, so nothing
// breaks"; that stopped being true when the store moved to Postgres.
//
// EVERY PROJECT AND EVERY KEY, not just the ones a screen shows. An archived
// project is out of every figure, but its rows are still written. And
// `woByQuarter` can hold a quarter the project no longer spans (see
// features/demand/projectWo.ts). Both bind the foreign key exactly as a live contract
// does, so both count here, though the registry's Projects column leaves them
// out.

import type { Project } from '@/domain/types';

export interface SowReference {
  projectId: string;
  name: string;
  archived: boolean;
  /** Quarter keys contracted to the WO, in the project's own key order. */
  quarters: string[];
  /** The project's descoped estimate is credited against the WO. */
  credit: boolean;
}

type ReferencingProject = Pick<Project, 'id' | 'name' | 'archived' | 'woByQuarter' | 'creditWo'>;

/** The projects that name `code`, in snapshot order. Empty = safe to remove. */
export function sowReferences(
  projects: ReadonlyArray<ReferencingProject>,
  code: string,
): SowReference[] {
  const out: SowReference[] = [];
  for (const p of projects) {
    const quarters = Object.keys(p.woByQuarter).filter((q) => p.woByQuarter[q] === code);
    const credit = p.creditWo === code;
    if (quarters.length === 0 && !credit) continue;
    out.push({ projectId: p.id, name: p.name, archived: p.archived, quarters, credit });
  }
  return out;
}

/** How many projects a reason names before it says "and N more". */
const NAMED = 3;

/**
 * One line saying who still uses the Work Order, for a disabled control's
 * tooltip and the refusal toast: "Ember Gateway (Q3.26, Q4.26), Cinder Migration
 * (archived; credit) and 2 more". Undefined when nothing does.
 */
export function describeSowReferences(refs: ReadonlyArray<SowReference>): string | undefined {
  if (refs.length === 0) return undefined;
  const named = refs.slice(0, NAMED).map((r) => {
    const how = [
      ...(r.archived ? ['archived'] : []),
      ...(r.quarters.length > 0 ? [r.quarters.join(', ')] : []),
      ...(r.credit ? ['credit'] : []),
    ];
    return `${r.name} (${how.join('; ')})`;
  });
  const rest = refs.length - named.length;
  if (rest > 0) return `${named.join(', ')} and ${rest} more`;
  if (named.length === 1) return named[0];
  return `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
}
