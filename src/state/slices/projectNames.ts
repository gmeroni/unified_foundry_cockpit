// The project-name masterdata: the list of names a project is SUPPOSED to be
// called by (schema v14). Managed on the Data page; read by the Demand page's
// name suggestions and off-list marker (src/domain/projectNames.ts).
//
// EVERY NAME IS STORED NORMALISED -- trimmed, whitespace runs collapsed -- and
// the list is unique IGNORING CASE. Both are refused here, with a reason the
// panel can show inline, before db/wire.ts, src/state/validation.ts or the
// schema's CHECK and `lower(name)` index ever see them: one bad entry would 400
// every autosave after it, and an edit refused by the server stays in the tab.
//
// THE LIST NEVER REFUSES A PROJECT. Nothing here touches a project's name except
// `renameProjectName`, which carries the projects using the old standard name
// over to the new one -- because a rename that left them behind would turn every
// one of them off-list in a single keystroke.

import type { ID, ProjectName } from '@/domain/types';
import { newId } from '@/lib/ids';
import { normaliseProjectName, projectNameKey } from '@/domain/projectNames';
import type { Slice } from './types';
import { touch, withProjects } from './shared';

/** Why a name was refused. The panel prints `message`; tests read `reason`. */
export type ProjectNameRefusal =
  | { ok: false; reason: 'empty'; message: string }
  | { ok: false; reason: 'duplicate'; message: string; existing: ProjectName };

export type AddProjectNameResult = { ok: true; entry: ProjectName } | ProjectNameRefusal;

export type RenameProjectNameResult =
  | {
      ok: true;
      /** Projects whose name was carried over to the new one. 0 for a no-op. */
      renamed: number;
    }
  | ProjectNameRefusal
  | { ok: false; reason: 'missing'; message: string };

export interface AddProjectNamesResult {
  added: ProjectName[];
  /** Names refused as empty or as a duplicate (of the list or of each other). */
  refused: number;
}

export interface ProjectNamesSlice {
  /**
   * Add one standard name, normalised. REFUSED, with the reason, when it is
   * empty or the list already holds it ignoring case.
   */
  addProjectName: (name: string) => AddProjectNameResult;
  /**
   * Add several in ONE snapshot -- the Data page's "Add all" -- refusing each
   * the way `addProjectName` would, including a repeat within `names` itself.
   */
  addProjectNames: (names: ReadonlyArray<string>) => AddProjectNamesResult;
  /**
   * Rename a standard name, and rename every project that used the old one to
   * match. "Used" is the derive's match -- normalised, then exact and
   * case-sensitive (src/domain/projectNames.ts) -- so the count returned is the
   * usage count the register showed. Refused as `addProjectName` refuses, the
   * entry itself excepted, so a change of case alone is allowed.
   */
  renameProjectName: (id: ID, name: string) => RenameProjectNameResult;
  /**
   * Take a name off the list. Projects using it keep their name and become
   * off-list: the list suggests and flags, it never renames on removal.
   */
  removeProjectName: (id: ID) => void;
}

/** The refusal for `name` against `list` (ignoring `exceptId`), or null if it may be stored. */
function refusalFor(
  name: string,
  list: ReadonlyArray<ProjectName>,
  exceptId?: ID,
): ProjectNameRefusal | null {
  if (name === '')
    return { ok: false, reason: 'empty', message: 'A standard name cannot be empty.' };
  const key = name.toLowerCase();
  const existing = list.find((n) => n.id !== exceptId && projectNameKey(n.name) === key);
  if (!existing) return null;
  return {
    ok: false,
    reason: 'duplicate',
    existing,
    message:
      existing.name === name
        ? `“${name}” is already on the list.`
        : `“${existing.name}” is already on the list. Names on it must differ by more than case.`,
  };
}

export const createProjectNamesSlice: Slice<ProjectNamesSlice> = (set) => ({
  addProjectName: (raw) => {
    const name = normaliseProjectName(raw);
    let result: AddProjectNameResult = { ok: false, reason: 'empty', message: '' };
    set((state) => {
      const refused = refusalFor(name, state.data.projectNames);
      if (refused) {
        result = refused;
        return state;
      }
      const entry: ProjectName = { id: newId(), name };
      result = { ok: true, entry };
      return { data: touch(state.data, { projectNames: [...state.data.projectNames, entry] }) };
    });
    return result;
  },

  addProjectNames: (raws) => {
    const result: AddProjectNamesResult = { added: [], refused: 0 };
    set((state) => {
      const list = state.data.projectNames.slice();
      for (const raw of raws) {
        const name = normaliseProjectName(raw);
        if (refusalFor(name, list)) {
          result.refused += 1;
          continue;
        }
        const entry: ProjectName = { id: newId(), name };
        list.push(entry);
        result.added.push(entry);
      }
      if (result.added.length === 0) return state;
      return { data: touch(state.data, { projectNames: list }) };
    });
    return result;
  },

  renameProjectName: (id, raw) => {
    const name = normaliseProjectName(raw);
    let result: RenameProjectNameResult = {
      ok: false,
      reason: 'missing',
      message: 'That name is no longer on the list.',
    };
    set((state) => {
      const index = state.data.projectNames.findIndex((n) => n.id === id);
      if (index < 0) return state;
      const refused = refusalFor(name, state.data.projectNames, id);
      if (refused) {
        result = refused;
        return state;
      }
      const current = state.data.projectNames[index]!;
      if (current.name === name) {
        result = { ok: true, renamed: 0 };
        return state;
      }

      const projectNames = state.data.projectNames.slice();
      projectNames[index] = { ...current, name };

      const old = normaliseProjectName(current.name);
      let renamed = 0;
      const projects = state.data.projects.map((p) => {
        if (normaliseProjectName(p.name) !== old) return p;
        renamed += 1;
        return { ...p, name };
      });
      result = { ok: true, renamed };
      return {
        data:
          renamed > 0
            ? withProjects(state.data, projects, { projectNames })
            : touch(state.data, { projectNames }),
      };
    });
    return result;
  },

  removeProjectName: (id) =>
    set((state) => {
      if (!state.data.projectNames.some((n) => n.id === id)) return state;
      return {
        data: touch(state.data, {
          projectNames: state.data.projectNames.filter((n) => n.id !== id),
        }),
      };
    }),
});
