// Which projects use a standard name, and which do not: the project-name
// masterdata measured against the projects.
//
// SUGGEST AND FLAG, NEVER REFUSE. A project may be called anything; the list
// (`AppState.projectNames`, schema v14) only says what it SHOULD be called. So
// this module produces marks and counts -- the off-list marker on the Demand
// page, the Data page's register and its "Off the list" block -- and nothing
// here or downstream of it blocks a save.
//
// THE MATCH, and every word of it is load-bearing:
//
//   * NORMALISED FIRST, by trimming and collapsing every run of whitespace to
//     one space. "Upload  Hub " and "Upload Hub" are one name typed twice, not
//     two names, and flagging a double space would bury the real drift.
//   * THEN EXACT AND CASE-SENSITIVE. "Upload HUB" is OFF the list when "Upload
//     Hub" is on it. Standardising is about the name people read, and a
//     different capitalisation is exactly the inconsistency the list exists to
//     remove. It is reported with the standard name it differs from, so the
//     fix is one rename, not a search.
//
// NO FLAGS WHILE THE LIST IS EMPTY. An empty list is "nobody has standardised
// anything yet", not "every project is wrong" -- and it is what every store
// migrated from v13 starts with (src/state/migrations.ts, migrateV13toV14).
// Flagging all of them would put a warning on every card the day this ships.
// The off-list GROUPS are still returned, because an empty list is exactly
// when the Data page needs them: they are what "Add all" seeds it from.
//
// ARCHIVED PROJECTS ARE COUNTED BUT MARKED. Conformance is "of the LIVE
// projects", because a shelved project is out of the plan (domain/types.ts) and
// renaming it changes nothing anyone reads. But it still carries a name, removing
// a standard name still turns it off-list, and "Add as standard" on a name only
// archived projects use is a decision worth seeing -- so the usage counts and the
// off-list groups include them, and say how many.

import type { Project, ProjectName } from '@/domain/types';

/** Trim, and collapse every run of whitespace to one space. */
export function normaliseProjectName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/**
 * The key two names are "the same name" under for the LIST's uniqueness rule:
 * normalised, then case-folded. Not the matching rule -- a project matches a
 * standard name only exactly -- but the rule the list itself holds to, so
 * "Upload Hub" and "Upload HUB" can never both be standard.
 */
export function projectNameKey(name: string): string {
  return normaliseProjectName(name).toLowerCase();
}

type NamedProject = Pick<Project, 'id' | 'name' | 'archived'>;

export interface StandardNameUsage {
  id: string;
  name: string;
  /** Every project using it, archived included: what removing it turns off-list. */
  projects: number;
  /** Of `projects`, how many are archived. */
  archived: number;
}

export interface OffListGroup {
  /** The name as the projects carry it, normalised. */
  name: string;
  /** Projects carrying it, archived included. */
  projects: number;
  /** Of `projects`, how many are archived. */
  archived: number;
  projectIds: string[];
  /**
   * The standard name this one differs from ONLY IN CASE, if any. Adding this
   * name as standard is then refused (the list is unique ignoring case), so the
   * fix is renaming the projects to that name instead.
   */
  sameButCase: string | null;
  /**
   * A standard name worth suggesting instead: `sameButCase` when there is one,
   * otherwise the longest standard name this one STARTS WITH, followed by a
   * break -- "Upload Hub - Q4.26" -> "Upload Hub", which is the tranche-suffix
   * case the list was created to retire. Null when nothing fits.
   */
  suggestion: string | null;
}

export interface ProjectNameReport {
  /** False while the list is empty: then nothing is flagged and nothing counted. */
  hasList: boolean;
  /** One per standard name, in list order. */
  usage: StandardNameUsage[];
  /**
   * The names projects use that are NOT on the list, most-used live first --
   * every name in use, while the list is empty.
   */
  offList: OffListGroup[];
  /**
   * The off-list names "Add all" would add: `offList` minus every name a
   * standard one already holds ignoring case, and minus later names that repeat
   * an earlier one ignoring case. So every name here can be added, and adding
   * them in order adds every one.
   */
  addable: string[];
  /**
   * What "Add all" adds: `addable` minus every name that carries a suggestion.
   * "Upload Hub - Q4.26" beside a listed "Upload Hub" is almost certainly a
   * tranche of it, and the list holds no tranche names, so standardising it is
   * a decision for its own row rather than a side effect of a bulk button. The
   * row's "Add as standard" still offers it. While the list is empty nothing
   * carries a suggestion, so this is `addable` whole and "Add all" can seed it.
   */
  addAll: string[];
  /** Projects whose name is off the list, archived included. Empty while the list is. */
  offListProjectIds: ReadonlySet<string>;
  /** Off-list project id -> the standard name to suggest, where there is one. */
  suggestionFor: ReadonlyMap<string, string>;
  /** "X of Y live projects use a standard name". Null while the list is empty. */
  conformance: { standard: number; live: number } | null;
}

/** Does `name` start with `prefix` followed by a break (not mid-word)? Case-insensitive. */
function startsWithName(name: string, prefix: string): boolean {
  if (name.length <= prefix.length) return false;
  if (name.slice(0, prefix.length).toLowerCase() !== prefix.toLowerCase()) return false;
  return /^[^\p{L}\p{N}]/u.test(name.slice(prefix.length));
}

const NO_IDS: ReadonlySet<string> = new Set();
const NO_SUGGESTIONS: ReadonlyMap<string, string> = new Map();

export function projectNameReport(
  projects: ReadonlyArray<NamedProject>,
  names: ReadonlyArray<ProjectName>,
): ProjectNameReport {
  // Normalised standard name -> its entry. A list imported with two entries
  // that normalise alike (validation compares them un-normalised, as the
  // database does) keeps the FIRST; the second simply matches nothing.
  const byName = new Map<string, ProjectName>();
  const byKey = new Map<string, string>();
  for (const n of names) {
    const normal = normaliseProjectName(n.name);
    if (!byName.has(normal)) byName.set(normal, n);
    if (!byKey.has(normal.toLowerCase())) byKey.set(normal.toLowerCase(), normal);
  }

  const usageById = new Map<string, { projects: number; archived: number }>();
  const offByName = new Map<string, OffListGroup>();
  const offLive = new Map<string, number>();
  let live = 0;
  let liveStandard = 0;

  for (const p of projects) {
    const normal = normaliseProjectName(p.name);
    if (!p.archived) live += 1;
    const entry = byName.get(normal);
    if (entry) {
      const u = usageById.get(entry.id) ?? { projects: 0, archived: 0 };
      u.projects += 1;
      if (p.archived) u.archived += 1;
      usageById.set(entry.id, u);
      if (!p.archived) liveStandard += 1;
      continue;
    }
    let group = offByName.get(normal);
    if (!group) {
      group = {
        name: normal,
        projects: 0,
        archived: 0,
        projectIds: [],
        sameButCase: byKey.get(normal.toLowerCase()) ?? null,
        suggestion: null,
      };
      offByName.set(normal, group);
    }
    group.projects += 1;
    if (p.archived) group.archived += 1;
    else offLive.set(normal, (offLive.get(normal) ?? 0) + 1);
    group.projectIds.push(p.id);
  }

  const usage: StandardNameUsage[] = names.map((n) => ({
    id: n.id,
    name: n.name,
    projects: usageById.get(n.id)?.projects ?? 0,
    archived: usageById.get(n.id)?.archived ?? 0,
  }));

  // Longest first, so "Upload Hub Archive - Q1" suggests "Upload Hub Archive"
  // over "Upload Hub" when both are standard.
  const standardByLength = [...byName.keys()].sort((a, b) => b.length - a.length);
  const offList = [...offByName.values()];
  for (const g of offList) {
    g.suggestion = g.sameButCase ?? standardByLength.find((s) => startsWithName(g.name, s)) ?? null;
  }
  // Most-used LIVE first, then most-used overall, then by name, so the names
  // that matter to the plan lead and a name only archived projects carry sinks.
  offList.sort(
    (a, b) =>
      (offLive.get(b.name) ?? 0) - (offLive.get(a.name) ?? 0) ||
      b.projects - a.projects ||
      a.name.localeCompare(b.name),
  );

  const taken = new Set(byKey.keys());
  const addable: string[] = [];
  for (const g of offList) {
    const key = g.name.toLowerCase();
    if (taken.has(key)) continue;
    taken.add(key);
    addable.push(g.name);
  }
  const suggested = new Set(offList.filter((g) => g.suggestion !== null).map((g) => g.name));
  const addAll = addable.filter((name) => !suggested.has(name));

  // THE FLAGS, which an empty list does not raise -- see the header. The
  // groups above are still returned, because they are what "Add all" seeds an
  // empty list from.
  if (names.length === 0) {
    return {
      hasList: false,
      usage,
      offList,
      addable,
      addAll,
      offListProjectIds: NO_IDS,
      suggestionFor: NO_SUGGESTIONS,
      conformance: null,
    };
  }

  const offListProjectIds = new Set<string>();
  const suggestionFor = new Map<string, string>();
  for (const g of offList) {
    for (const id of g.projectIds) {
      offListProjectIds.add(id);
      if (g.suggestion) suggestionFor.set(id, g.suggestion);
    }
  }

  return {
    hasList: true,
    usage,
    offList,
    addable,
    addAll,
    offListProjectIds,
    suggestionFor,
    conformance: { standard: liveStandard, live },
  };
}
