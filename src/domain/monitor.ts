// Delivery Monitor's own data: what the Monitor reads, and the changes it makes.
//
// WHY THE MONITOR HAS A FEED OF ITS OWN. Until A3 the Monitor booted from the
// Financials snapshot (/api/state), so View on Delivery Monitor sent every rate,
// contract value and named person to the browser, and the admin page had to say
// so. The Monitor needs none of that. It compares DevOps effort with QUOTED
// EFFORT, which is man-days per project name. So GET /api/monitor sends exactly
// the fields below, computed on the server from the same snapshot and the same
// cost engine the Financials pages use, and nothing else.
//
// WHAT IS IN IT, AND WHY EACH IS NOT MONEY:
//   projects       id, name, archived, descoped, months, WO codes, and quotedMD:
//                  the effort a project is quoted at, in man-days -- its client
//                  Estimate converted at its ADR (src/derive/project.ts
//                  `quotedMDByProject`), null with no quote. No rate, no euro, no
//                  person. A WO code is a contract's name, not its value.
//   projectNames   the standard names the matching offers.
//   planLinks      carried but unread: the page has no plan view any more.
//                  `plan_link` references `project`, so it stays in the snapshot.
//   tagRules, deliveryConfig, burnArchive
//                  the Monitor's own settings. They are written here, row by
//                  row, and no longer by a snapshot save (db/snapshot.ts).
//
// ONE DEFINITION OF EACH CHANGE, used twice: the server applies an op to the
// stored rows (db/monitor.ts) and the browser applies the same op to the feed it
// holds while the request is in flight (src/state/monitorFeed.tsx), so the
// optimistic view and the stored result cannot disagree. The rules are the ones
// the store's slice had (src/state/slices/plans.ts before A3): a tag rule is an
// upsert by tag KEY that keeps its position, archive and restore go by name key,
// and every op returns the SAME list when nothing changes.
//
// PORTABLE: relative imports with extensions, so db/monitor.ts can load it.

import { normaliseProjectName, projectNameKey } from '../derive/projectNames.ts';
import type { BurnArchiveEntry, DeliveryConfig, PlanLink, TagRule } from './plan.ts';
import type { AppState, ID, Project, ProjectName } from './types.ts';

/** The fields of a project the Monitor's matching and mapping read. */
export type QuotedProject = Pick<
  Project,
  'id' | 'name' | 'archived' | 'descoped' | 'estimateMonths' | 'woByQuarter'
>;

/** A project as the Monitor receives it: the fields above and its quoted effort. */
export interface MonitorProject extends QuotedProject {
  /**
   * Man-days the project is quoted at: the client Estimate in MD (`quotedMDByProject`),
   * NOT the planned `projectMD`. Null when it has no quote. Effort, not money.
   */
  quotedMD: number | null;
}

/** Everything GET /api/monitor sends. */
export interface MonitorFeed {
  projects: MonitorProject[];
  projectNames: ProjectName[];
  planLinks: PlanLink[];
  tagRules: TagRule[];
  deliveryConfig: DeliveryConfig;
  burnArchive: BurnArchiveEntry[];
}

/**
 * The feed from a snapshot and its quoted man-days (`quotedMDByProject`,
 * computed by the caller so this file stays free of the engine). A project keeps
 * exactly the QuotedProject fields: anything else on it, now or added later,
 * stays on the server unless it is named here.
 */
export function monitorFeedOf(data: AppState, quotedMD: ReadonlyMap<ID, number>): MonitorFeed {
  return {
    projects: data.projects.map((p) => ({
      id: p.id,
      name: p.name,
      archived: p.archived,
      descoped: p.descoped,
      estimateMonths: p.estimateMonths,
      woByQuarter: p.woByQuarter,
      quotedMD: quotedMD.get(p.id) ?? null,
    })),
    projectNames: data.projectNames,
    planLinks: data.planLinks,
    tagRules: data.tagRules,
    deliveryConfig: data.deliveryConfig,
    burnArchive: data.burnArchive,
  };
}

/** One change the Monitor makes. POST /api/monitor takes exactly one. */
export type MonitorOp =
  | { op: 'tagRule.set'; tag: string; projectName: string | null }
  | { op: 'tagRule.remove'; tag: string }
  | { op: 'archive.add'; projectName: string }
  | { op: 'archive.remove'; projectName: string }
  | { op: 'config.set'; mdPerSp: number };

/** The settings a Monitor op can change: the part of the feed that is the Monitor's own. */
export type MonitorSettings = Pick<MonitorFeed, 'tagRules' | 'deliveryConfig' | 'burnArchive'>;

/**
 * Rule that a DevOps tag counts as a project name, or (null) as not project work.
 * Upsert by tag key; a replaced rule keeps its position and adopts the new
 * spelling. The same list on an empty tag, a blank name or an identical rule.
 */
export function withTagRule(rules: TagRule[], tag: string, projectName: string | null): TagRule[] {
  const name = normaliseProjectName(tag);
  if (name === '') return rules;
  // Trimmed only: a project name's inner spacing is the report's to offer.
  const project = projectName === null ? null : projectName.trim();
  if (project === '') return rules;
  const key = projectNameKey(name);
  const at = rules.findIndex((r) => projectNameKey(r.tag) === key);
  const rule = { tag: name, projectName: project };
  if (at === -1) return [...rules, rule];
  const stored = rules[at];
  if (stored.tag === rule.tag && stored.projectName === rule.projectName) return rules;
  return rules.map((r, i) => (i === at ? rule : r));
}

/** Remove the ruling on a tag, by key. The same list when there is none. */
export function withoutTagRule(rules: TagRule[], tag: string): TagRule[] {
  const key = projectNameKey(tag);
  const next = rules.filter((r) => projectNameKey(r.tag) !== key);
  return next.length === rules.length ? rules : next;
}

/** Hide a name's burn line. Upsert by key; the same list on a blank or archived name. */
export function withArchived(archive: BurnArchiveEntry[], name: string): BurnArchiveEntry[] {
  const projectName = normaliseProjectName(name);
  if (projectName === '') return archive;
  const key = projectNameKey(projectName);
  return archive.some((b) => projectNameKey(b.projectName) === key)
    ? archive
    : [...archive, { projectName }];
}

/** Show a name's burn line again, by key. The same list when it is not archived. */
export function withoutArchived(archive: BurnArchiveEntry[], name: string): BurnArchiveEntry[] {
  const key = projectNameKey(name);
  const next = archive.filter((b) => projectNameKey(b.projectName) !== key);
  return next.length === archive.length ? archive : next;
}

/** A finite, strictly positive factor, as `delivery_config`'s CHECKs demand. */
export function isMdPerSp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Apply one op to the Monitor's settings. Returns the SAME object when nothing
 * changes, which is how the server knows there is nothing to write and the
 * browser knows there is nothing to send.
 */
export function applyMonitorOp<T extends MonitorSettings>(settings: T, op: MonitorOp): T {
  switch (op.op) {
    case 'tagRule.set': {
      const tagRules = withTagRule(settings.tagRules, op.tag, op.projectName);
      return tagRules === settings.tagRules ? settings : { ...settings, tagRules };
    }
    case 'tagRule.remove': {
      const tagRules = withoutTagRule(settings.tagRules, op.tag);
      return tagRules === settings.tagRules ? settings : { ...settings, tagRules };
    }
    case 'archive.add': {
      const burnArchive = withArchived(settings.burnArchive, op.projectName);
      return burnArchive === settings.burnArchive ? settings : { ...settings, burnArchive };
    }
    case 'archive.remove': {
      const burnArchive = withoutArchived(settings.burnArchive, op.projectName);
      return burnArchive === settings.burnArchive ? settings : { ...settings, burnArchive };
    }
    case 'config.set':
      if (!isMdPerSp(op.mdPerSp) || settings.deliveryConfig.mdPerSp === op.mdPerSp) return settings;
      return { ...settings, deliveryConfig: { mdPerSp: op.mdPerSp } };
  }
}

/** The sentence a malformed op gets. Names the shapes; echoes nothing back. */
export const INVALID_MONITOR_OP =
  'The request body must be one of {"op":"tagRule.set","tag","projectName"}, ' +
  '{"op":"tagRule.remove","tag"}, {"op":"archive.add","projectName"}, ' +
  '{"op":"archive.remove","projectName"} or {"op":"config.set","mdPerSp"}.';

/** Longest tag or name accepted, so a body cannot grow a row without bound. */
const MAX_TEXT = 200;

const isText = (v: unknown): v is string =>
  typeof v === 'string' && v.trim() !== '' && v.length <= MAX_TEXT;

/**
 * A request body as an op, or null. Exactly the keys of one shape: an extra key
 * is refused rather than ignored, so a client that thinks it sent two changes is
 * told it sent none.
 */
export function parseMonitorOp(body: unknown): MonitorOp | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const keys = Object.keys(record).sort().join(',');
  switch (record.op) {
    case 'tagRule.set':
      if (keys !== 'op,projectName,tag' || !isText(record.tag)) return null;
      if (record.projectName !== null && !isText(record.projectName)) return null;
      return { op: 'tagRule.set', tag: record.tag, projectName: record.projectName };
    case 'tagRule.remove':
      return keys === 'op,tag' && isText(record.tag)
        ? { op: 'tagRule.remove', tag: record.tag }
        : null;
    case 'archive.add':
    case 'archive.remove':
      return keys === 'op,projectName' && isText(record.projectName)
        ? { op: record.op, projectName: record.projectName }
        : null;
    case 'config.set':
      return keys === 'mdPerSp,op' && isMdPerSp(record.mdPerSp)
        ? { op: 'config.set', mdPerSp: record.mdPerSp }
        : null;
    default:
      return null;
  }
}
