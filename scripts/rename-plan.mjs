// rename-plan — the pure half of scripts/rename-projects.mjs: given the store's
// projects and an { "<current name>": "<new name>" } map, decide what changes.
//
// ITS OWN MODULE so a test can import it. The CLI opens the live store at top
// level; importing that from a test would open production.
//
// KEYED BY CURRENT NAME, NOT BY ID, and that only works because the names it is
// keyed by are unique at the moment of the run. The convention this script
// exists to apply makes duplicate names NORMAL afterwards ("Upload Hub" in Q3
// and "Upload Hub" in Q4), so a second run with a list keyed by a name that is
// now shared is ambiguous by construction, and refused for it rather than
// resolved to whichever project happens to come first.
//
// ALL OR NOTHING. Any problem anywhere in the map means no change is returned
// as safe to write: the caller prints the problems and writes nothing. A
// half-applied rename list is a naming convention applied to half the data.

/** A name the app would store as typed: trimmed, single-spaced, one line. */
function nameProblem(name) {
  if (typeof name !== 'string') return 'is not a string';
  if (name.length === 0) return 'is empty';
  if (name !== name.trim()) return 'has leading or trailing spaces';
  if (/\s{2,}|[\r\n\t]/.test(name)) return 'has doubled spaces or a line break';
  return null;
}

/**
 * @param {ReadonlyArray<{ id: string, name: string }>} projects the store's projects
 * @param {Record<string, unknown>} renames current name -> new name
 * @returns {{ problems: string[], changes: { id: string, from: string, to: string }[], unchanged: string[] }}
 */
export function planRenames(projects, renames) {
  const problems = [];
  const changes = [];
  const unchanged = [];

  if (typeof renames !== 'object' || renames === null || Array.isArray(renames)) {
    return {
      problems: ['the rename list must be an object of current name -> new name'],
      changes,
      unchanged,
    };
  }

  const byName = new Map();
  for (const project of projects) {
    const list = byName.get(project.name) ?? [];
    list.push(project);
    byName.set(project.name, list);
  }

  for (const [from, to] of Object.entries(renames)) {
    const label = JSON.stringify(from);
    const bad = nameProblem(to);
    if (bad !== null) {
      problems.push(`${label}: new name ${bad}`);
      continue;
    }
    const matches = byName.get(from) ?? [];
    if (matches.length === 0) {
      problems.push(`${label}: no project has this name`);
      continue;
    }
    if (matches.length > 1) {
      problems.push(`${label}: ${matches.length} projects share this name — ambiguous`);
      continue;
    }
    if (from === to) {
      unchanged.push(from);
      continue;
    }
    changes.push({ id: matches[0].id, from, to });
  }

  return problems.length > 0
    ? { problems, changes: [], unchanged: [] }
    : { problems, changes, unchanged };
}
