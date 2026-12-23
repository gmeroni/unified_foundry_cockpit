// mappingModel -- every decision the Mapping view makes, as pure functions: which
// DevOps tag counts under which project name, in what band, with what figures,
// and what a new rule would change. Not in the .tsx: react-refresh wants
// component files to export components only, and a number that reaches the
// screen is a number a test should be able to reach first.
//
// THE UNIT IS A TAG, NOT A STORY. DevOps stories carry tags and some tags are
// project names; this view shows, per tag, which name it counts under. The
// ENGINE decides (src/engine/devopsMatch.ts, the rules in src/domain/plan.ts);
// this file reads `model.report` and never re-derives a match. The one place it
// calls the engine again is `connectPreview`, which asks it "what if this rule
// existed" so the number on the confirm bar is the engine's own.
//
// A TAG IS ONE OF SIX KINDS, decided in this order:
//   name    its key is a project name's key. Rule 1. A rule never beats it.
//   rule    a tag rule with a live target: a name, or "not project work".
//   prefix  starts with a name and a space or hyphen, and the engine matched a
//           story through it (`report.byPrefix`, rule 5). Not editable here.
//   stale   a tag rule whose project name no longer exists. It decides nothing.
//   open    on at least one UNMATCHED story: the work. "Not connected".
//   ride    on stories, none of them unmatched: they are already counted through
//           another tag (or set aside, or ambiguous). Hidden until asked for.
// A rule beats a prefix because rule 3 runs before rule 5; a stale rule loses
// to one because it decides nothing, so the story falls through to the prefix.
//
// STORY POINTS ARE THE RAW DEVOPS EFFORT. `model.report` was matched on items
// already multiplied by `mdPerSp`, but every figure here is summed from
// `devopsImport.payload.items`, which are raw: a tag row says "71 SP" and
// DevOps agrees, whatever the conversion factor. Man-days appear only for the
// quotations (`projectMD`: each one's client Estimate in man-days, the feed's
// `quotedMD`), which are man-days in the first place.
//
// STORIES ARE COUNTED TWO WAYS, and each is labelled by what it is:
//   a tag row     the live stories that CARRY the tag; for a RULE, the stories
//                 it DECIDED (the report's own count), because a rule never
//                 moves a story that already names its project;
//   the group     "Not connected" counts DISTINCT stories: a story with three
//                 unconnected tags is one story, not three, so the header adds
//                 up to what the matching report says.
//
// ORDER: bands follow `model.names` (the standard list, then off-list names),
// except that names with nothing connected go last: thirteen idle names ahead
// of the first line pushed every real mapping below the fold;
// inside a band a name tag comes first, then prefixes, then your rules, each by
// story points, biggest first, so the locked rows sit at the top of a band and
// the ones an editor made at the bottom.

import type { DevopsItem, MatchReport, NameRef, StoryMatch, TagRule } from '@/domain/plan';
import type { ID } from '@/domain/types';
import type { QuotedProject } from '@/domain/monitor';
import { projectNameKey } from '@/derive/projectNames';
import { matchStories } from '@/engine/devopsMatch';
import type { PlansModel } from './plansModel';
import type { ViewHead } from './plansView';

export const NOT_PROJECT_WORK = 'Not project work';

/** The id of the "Not project work" node: the one node that is not a name. */
export const ASIDE_NODE = 'aside';
export const nameNodeId = (key: string): string => `n:${key}`;
/** The node a stale rule's line ends at: its missing target, by key. */
export const checkNodeId = (name: string): string => `c:${projectNameKey(name)}`;

export type TagKind = 'name' | 'rule' | 'prefix' | 'stale' | 'open' | 'ride';

export interface MapTag {
  /** `projectNameKey(tag)`: "PMO/SM" and "pmo/sm" are one row. */
  key: string;
  /** The tag as the first story spells it, or as the rule spells it. */
  tag: string;
  kind: TagKind;
  /** Live stories carrying the tag; for a rule, the stories it decided. */
  stories: number;
  /** The same in story points, as DevOps holds them. */
  sp: number;
  /** The node its line ends at, or null (open, ride). */
  node: string | null;
  /** What it counts as: a name as the list spells it, "Not project work", or a stale rule's missing name. */
  target: string | null;
  /** Can an editor drag it or Connect it: open, ride, rule, stale. Never a name tag or a prefix. */
  connectable: boolean;
}

export interface Quotation {
  id: ID;
  name: string;
  /** "Jan–Jun 2026", "Oct 2026–Mar 2027", "Jan 2026". */
  months: string;
  /** The Work Orders it is contracted to, in quarter order, joined; "no WO" when it has none. */
  wo: string;
  md: number;
}

export interface NameBand {
  key: string;
  name: string;
  quotations: Quotation[];
  quotedMD: number;
  /** No story matched this name: "no DevOps work". */
  idle: boolean;
  tags: MapTag[];
}

/** A stale rule's target: the name the rule points at, which no project carries. */
export interface CheckBand {
  name: string;
  node: string;
  tags: MapTag[];
}

export interface AmbiguousGroup {
  /** The names one story could belong to, by name. */
  names: string[];
  stories: number;
}

export interface RailRule {
  tag: string;
  /** What it counts as. */
  target: string;
  stale: boolean;
  /** Stories it decided in this extract; null with no extract. */
  stories: number | null;
  sp: number;
}

export interface MappingModel {
  hasExtract: boolean;
  bands: NameBand[];
  check: CheckBand[];
  /** Tags ruled "not project work". */
  aside: MapTag[];
  open: { tags: MapTag[]; stories: number; sp: number };
  /** Unmatched stories with no tag at all: nothing to connect, fix them in DevOps. */
  untagged: number;
  ride: MapTag[];
  /** Every tag by key, for lookups. */
  byKey: Map<string, MapTag>;
  /** Story points counted under each name key in the current extract. */
  routedSp: Map<string, number>;
  rail: { ambiguous: AmbiguousGroup[]; idle: { name: string; md: number }[]; rules: RailRule[] };
  mdPerSp: number;
}

/** What the pointer or focus is on: a node (name, set-aside, check) or a tag row. */
export type Hot = { kind: 'node'; id: string } | { kind: 'tag'; key: string } | null;

/** Is this tag the one being read, or does it count under the node being read. */
export function isRelated(hot: Hot, tag: Pick<MapTag, 'key' | 'node'>): boolean {
  if (hot === null) return false;
  return hot.kind === 'node' ? tag.node === hot.id : tag.key === hot.key;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** What a row is, in words: its label for a screen reader and the title of its handle. */
export function kindWords(tag: MapTag): string {
  switch (tag.kind) {
    case 'name':
      return 'name tag, locked';
    case 'prefix':
      return `prefix of ${tag.target}`;
    case 'rule':
      return tag.target === NOT_PROJECT_WORK
        ? 'your rule, set aside as not project work'
        : `your rule, counts as ${tag.target}`;
    case 'stale':
      return `rule needs a look, ${tag.target} is gone`;
    case 'open':
      return 'not connected';
    case 'ride':
      return 'rides on stories already matched';
  }
}

/** Up to one decimal, trailing .0 dropped, thousands separated: "1,204", "0.5". */
export function formatSp(n: number): string {
  return (Math.round(n * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 });
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

// ---------------------------------------------------------------------------
// Reading the extract
// ---------------------------------------------------------------------------

interface Agg {
  key: string;
  tag: string;
  stories: number;
  sp: number;
  unmatched: number;
  /** Story points on the unmatched stories carrying the tag. */
  unmatchedSp: number;
}

function isLiveStory(it: DevopsItem): boolean {
  return it.type.trim() === 'User Story' && it.state.trim().toLowerCase() !== 'removed';
}

const rawItemsOf = (model: PlansModel): DevopsItem[] => model.devopsImport?.payload.items ?? [];

/** Story points counted under each name key by a report, from the RAW items. */
function routedSpOf(items: DevopsItem[], report: MatchReport): Map<string, number> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out = new Map<string, number>();
  for (const m of report.matches) {
    if (m.nameKey === null) continue;
    out.set(m.nameKey, (out.get(m.nameKey) ?? 0) + (byId.get(m.storyId)?.effort ?? 0));
  }
  return out;
}

/** What each tag rule decided: stories and story points, by the rule tag's key. */
function decidedBy(
  items: DevopsItem[],
  report: MatchReport,
): Map<string, { stories: number; sp: number }> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out = new Map<string, { stories: number; sp: number }>();
  for (const m of report.matches) {
    const decided = m.rule === 'mapped' || m.rule === 'set-aside' || m.rule === 'inherited';
    if (!decided || m.candidates.length === 0) continue;
    const key = projectNameKey(m.candidates[0]);
    const hit = out.get(key) ?? { stories: 0, sp: 0 };
    hit.stories += 1;
    hit.sp += byId.get(m.storyId)?.effort ?? 0;
    out.set(key, hit);
  }
  return out;
}

function firstRules(rules: readonly TagRule[]): Map<string, TagRule> {
  const out = new Map<string, TagRule>();
  for (const r of rules) {
    const key = projectNameKey(r.tag);
    if (key !== '' && !out.has(key)) out.set(key, r);
  }
  return out;
}

const RANK: Record<TagKind, number> = { name: 0, prefix: 1, rule: 2, stale: 3, open: 4, ride: 5 };

function byWeight(a: MapTag, b: MapTag): number {
  return RANK[a.kind] - RANK[b.kind] || b.sp - a.sp || a.tag.localeCompare(b.tag);
}

interface Classified {
  tags: MapTag[];
  openStories: number;
  openSp: number;
  routedSp: Map<string, number>;
}

function classify(model: PlansModel): Classified {
  const report = model.report;
  const items = rawItemsOf(model);
  if (!report) return { tags: [], openStories: 0, openSp: 0, routedSp: new Map() };

  const known = new Set(model.names.map((n) => n.key));
  const nameByKey = new Map(model.names.map((n) => [n.key, n.name]));
  const rules = firstRules(model.rules);
  const decided = decidedBy(items, report);
  const matchById = new Map(report.matches.map((m): [string, StoryMatch] => [m.storyId, m]));

  const prefix = new Map<string, string>();
  for (const m of report.byPrefix) {
    const key = projectNameKey(m.candidates[0] ?? '');
    if (key !== '' && m.nameKey !== null && !prefix.has(key)) prefix.set(key, m.nameKey);
  }

  const aggs = new Map<string, Agg>();
  const unmatched: { keys: string[]; sp: number }[] = [];
  for (const it of items) {
    if (!isLiveStory(it)) continue;
    const match = matchById.get(it.id);
    if (!match) continue;
    const keys = new Set<string>();
    for (const tag of it.tags) {
      const key = projectNameKey(tag);
      if (key === '' || keys.has(key)) continue;
      keys.add(key);
      const agg = aggs.get(key) ?? {
        key,
        tag: tag.trim(),
        stories: 0,
        sp: 0,
        unmatched: 0,
        unmatchedSp: 0,
      };
      agg.stories += 1;
      agg.sp += it.effort ?? 0;
      if (match.rule === 'unmatched') {
        agg.unmatched += 1;
        agg.unmatchedSp += it.effort ?? 0;
      }
      aggs.set(key, agg);
    }
    if (match.rule === 'unmatched' && keys.size > 0) {
      unmatched.push({ keys: [...keys], sp: it.effort ?? 0 });
    }
  }
  // A rule whose tag is on no live story (a Feature's tag, say) still has a row.
  for (const [key, rule] of rules) {
    if (!aggs.has(key))
      aggs.set(key, { key, tag: rule.tag, stories: 0, sp: 0, unmatched: 0, unmatchedSp: 0 });
  }

  const tags: MapTag[] = [];
  for (const agg of aggs.values()) {
    const rule = rules.get(agg.key);
    const ruleKey = rule?.projectName == null ? null : projectNameKey(rule.projectName);
    let tag: MapTag;
    if (known.has(agg.key)) {
      tag = {
        ...base(agg),
        kind: 'name',
        node: nameNodeId(agg.key),
        target: nameByKey.get(agg.key) ?? agg.tag,
        connectable: false,
      };
    } else if (rule && rule.projectName === null) {
      const d = decided.get(agg.key) ?? { stories: 0, sp: 0 };
      tag = {
        ...base(agg),
        kind: 'rule',
        stories: d.stories,
        sp: d.sp,
        node: ASIDE_NODE,
        target: NOT_PROJECT_WORK,
        connectable: true,
      };
    } else if (rule && ruleKey !== null && known.has(ruleKey)) {
      const d = decided.get(agg.key) ?? { stories: 0, sp: 0 };
      tag = {
        ...base(agg),
        kind: 'rule',
        stories: d.stories,
        sp: d.sp,
        node: nameNodeId(ruleKey),
        target: nameByKey.get(ruleKey) ?? rule.projectName,
        connectable: true,
      };
    } else if (prefix.has(agg.key)) {
      const key = prefix.get(agg.key) as string;
      tag = {
        ...base(agg),
        kind: 'prefix',
        node: nameNodeId(key),
        target: nameByKey.get(key) ?? key,
        connectable: false,
      };
    } else if (rule) {
      tag = {
        ...base(agg),
        kind: 'stale',
        node: checkNodeId(rule.projectName ?? ''),
        target: rule.projectName,
        connectable: true,
      };
    } else if (agg.unmatched > 0) {
      // ONLY THE STORIES A RULE WOULD MOVE. "Data Foundation" rides on 59
      // stories, but 35 of them already count under a project by their name
      // tag, and a rule never beats a name tag: the row says 24, the stories
      // that would actually move, not 59.
      tag = {
        ...base(agg),
        kind: 'open',
        stories: agg.unmatched,
        sp: round1(agg.unmatchedSp),
        node: null,
        target: null,
        connectable: true,
      };
    } else {
      tag = { ...base(agg), kind: 'ride', node: null, target: null, connectable: true };
    }
    tags.push(tag);
  }
  tags.sort(byWeight);
  // DISTINCT stories, and only those with a tag that is itself in "Not connected":
  // a story whose only tag is a stale rule's is in "Check", and counting it
  // here would make the header say more than its rows do.
  const openKeys = new Set(tags.filter((t) => t.kind === 'open').map((t) => t.key));
  const inOpen = unmatched.filter((u) => u.keys.some((k) => openKeys.has(k)));
  return {
    tags,
    openStories: inOpen.length,
    openSp: round1(inOpen.reduce((n, u) => n + u.sp, 0)),
    routedSp: routedSpOf(items, report),
  };
}

function base(agg: Agg): Pick<MapTag, 'key' | 'tag' | 'stories' | 'sp'> {
  return { key: agg.key, tag: agg.tag, stories: agg.stories, sp: round1(agg.sp) };
}

// ---------------------------------------------------------------------------
// Quotations
// ---------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'YYYY-MM' months as one span: "Jan–Jun 2026", "Oct 2026–Mar 2027", "Jan 2026". */
export function monthsSpan(months: readonly string[]): string {
  const sorted = [...months].filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  if (sorted.length === 0) return 'no months';
  const label = (m: string) => MONTHS[Number(m.slice(5, 7)) - 1] ?? m.slice(5, 7);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (first === last) return `${label(first)} ${first.slice(0, 4)}`;
  return first.slice(0, 4) === last.slice(0, 4)
    ? `${label(first)}–${label(last)} ${first.slice(0, 4)}`
    : `${label(first)} ${first.slice(0, 4)}–${label(last)} ${last.slice(0, 4)}`;
}

function quotationOf(p: QuotedProject, projectMD: Map<ID, number>): Quotation {
  const wos = Object.entries(p.woByQuarter)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, code]) => code)
    .filter((code, i, all) => code !== '' && all.indexOf(code) === i);
  return {
    id: p.id,
    name: p.name,
    months: monthsSpan(p.estimateMonths),
    wo: wos.length > 0 ? wos.join(', ') : 'no WO',
    md: projectMD.get(p.id) ?? 0,
  };
}

/** The quotations under a name: non-archived, non-descoped, the same name key. */
export function quotationsOf(
  key: string,
  projects: QuotedProject[],
  projectMD: Map<ID, number>,
): Quotation[] {
  return projects
    .filter((p) => !p.archived && !p.descoped && projectNameKey(p.name) === key)
    .map((p) => quotationOf(p, projectMD));
}

// ---------------------------------------------------------------------------
// The mapping
// ---------------------------------------------------------------------------

export function buildMapping(
  model: PlansModel,
  projects: QuotedProject[],
  projectMD: Map<ID, number>,
): MappingModel {
  const report = model.report;
  const { tags, openStories, openSp, routedSp } = classify(model);
  const idleKeys = new Set((report?.unusedNames ?? []).map((n) => n.key));

  const underNode = (node: string) => tags.filter((t) => t.node === node);
  const allBands: NameBand[] = model.names.map((n) => {
    const quotations = quotationsOf(n.key, projects, projectMD);
    return {
      key: n.key,
      name: n.name,
      quotations,
      quotedMD: round1(quotations.reduce((s, q) => s + q.md, 0)),
      idle: report !== null && idleKeys.has(n.key),
      tags: underNode(nameNodeId(n.key)),
    };
  });
  const bands = [
    ...allBands.filter((b) => b.tags.length > 0),
    ...allBands.filter((b) => b.tags.length === 0),
  ];

  const checkNames = new Map<string, CheckBand>();
  for (const t of tags) {
    if (t.kind !== 'stale' || t.target === null) continue;
    const node = checkNodeId(t.target);
    const band = checkNames.get(node) ?? { name: t.target, node, tags: [] };
    band.tags.push(t);
    checkNames.set(node, band);
  }

  const byKey = new Map(tags.map((t) => [t.key, t]));
  const nameByKey = new Map(model.names.map((n) => [n.key, n.name]));

  const ambiguous = new Map<string, AmbiguousGroup>();
  for (const m of report?.ambiguous ?? []) {
    const keys = [...m.candidates].sort();
    const id = keys.join('\u0000');
    const group = ambiguous.get(id) ?? {
      names: keys.map((k) => nameByKey.get(k) ?? k),
      stories: 0,
    };
    group.stories += 1;
    ambiguous.set(id, group);
  }

  const decided = report
    ? decidedBy(rawItemsOf(model), report)
    : new Map<string, { stories: number; sp: number }>();
  const live = new Map(
    (report?.tagRules ?? []).map((u) => [projectNameKey(u.tag), u.stale] as const),
  );
  const rules: RailRule[] = [...firstRules(model.rules).values()].map((r) => {
    const key = projectNameKey(r.tag);
    const targetKey = r.projectName === null ? null : projectNameKey(r.projectName);
    const stale = report
      ? (live.get(key) ?? false)
      : targetKey !== null && !nameByKey.has(targetKey);
    const d = decided.get(key) ?? { stories: 0, sp: 0 };
    return {
      tag: r.tag,
      target:
        targetKey === null
          ? NOT_PROJECT_WORK
          : (nameByKey.get(targetKey) ?? (r.projectName as string)),
      stale,
      stories: report ? d.stories : null,
      sp: round1(d.sp),
    };
  });

  return {
    hasExtract: report !== null,
    bands,
    check: [...checkNames.values()],
    aside: underNode(ASIDE_NODE),
    open: {
      tags: tags.filter((t) => t.kind === 'open'),
      stories: openStories,
      sp: openSp,
    },
    untagged: report?.untagged ?? 0,
    ride: tags.filter((t) => t.kind === 'ride'),
    byKey,
    routedSp,
    rail: {
      ambiguous: [...ambiguous.values()].sort(
        (a, b) => b.stories - a.stories || a.names.join().localeCompare(b.names.join()),
      ),
      idle: bands.filter((b) => b.idle).map((b) => ({ name: b.name, md: b.quotedMD })),
      rules,
    },
    mdPerSp: model.mdPerSp,
  };
}

/** How many tags count under no project: the head's claim, without the rest of the mapping. */
export function openTagCount(model: PlansModel): number {
  return classify(model).tags.filter((t) => t.kind === 'open').length;
}

export function mappingHead(model: PlansModel): ViewHead {
  if (model.devopsImport === null) {
    return {
      title: 'Nothing to map until a DevOps extract is in',
      note: 'Your tag rules are kept and apply to the next extract.',
    };
  }
  const open = openTagCount(model);
  return {
    title:
      open === 0
        ? 'Every DevOps tag counts under a project'
        : `${open} DevOps ${open === 1 ? 'tag counts' : 'tags count'} under no project`,
    note: 'Each tag counts under one project name. Lines show where: name tags are locked, prefixes follow the name, your rules can be changed.',
  };
}

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------

const norm = (s: string): string => s.trim().toLowerCase();

/** Does a tag or name answer the find box. An empty query answers everything. */
export function matchesFind(text: string, query: string): boolean {
  const q = norm(query);
  return q === '' || norm(text).includes(q);
}

/** The tags of a band the find box leaves in: all of them when the name matches. */
export function visibleTags(name: string | null, tags: MapTag[], query: string): MapTag[] {
  if (norm(query) === '' || (name !== null && matchesFind(name, query))) return tags;
  return tags.filter((t) => matchesFind(t.tag, query));
}

// ---------------------------------------------------------------------------
// The confirm bar's numbers
// ---------------------------------------------------------------------------

export interface ConnectPreview {
  tag: string;
  /** The project name as the list spells it; null = not project work. */
  target: string | null;
  stories: number;
  sp: number;
  /** The target's story points routed before and after; null for not project work. */
  before: number | null;
  after: number | null;
  /** The bar's sentence. */
  headline: string;
  /** Its second line. */
  detail: string;
}

/**
 * What a rule `tag -> target` would do, run through the engine against the
 * current extract with every other rule kept: the same call as a saved rule,
 * so the number on the bar is the number the page shows after Save.
 */
export function connectPreview(
  model: PlansModel,
  mapping: MappingModel,
  tag: string,
  target: string | null,
): ConnectPreview {
  const items = rawItemsOf(model);
  const key = projectNameKey(tag);
  const names: NameRef[] = model.names;
  const targetKey = target === null ? null : projectNameKey(target);
  const targetName =
    targetKey === null ? null : (names.find((n) => n.key === targetKey)?.name ?? target);

  const rules: TagRule[] = [
    { tag, projectName: target },
    ...model.rules.filter((r) => projectNameKey(r.tag) !== key),
  ];
  const next = matchStories(items, names, rules);
  const hit = decidedBy(items, next).get(key) ?? { stories: 0, sp: 0 };
  const stories = hit.stories;
  const sp = round1(hit.sp);

  // THROUGH A PARENT. A story with no name tag and no rule tag of its own
  // inherits from the nearest ancestor that resolves, so a rule on a tag a
  // Feature carries also moves the Feature's untagged children. The open row
  // counts only stories tagged directly; without this line the bar's figure
  // beats the row's and nothing on screen says why.
  const byId = new Map(items.map((i) => [i.id, i]));
  let viaStories = 0;
  let viaSp = 0;
  for (const m of next.matches) {
    if (m.rule !== 'inherited' || m.candidates.length === 0) continue;
    if (projectNameKey(m.candidates[0]) !== key) continue;
    viaStories += 1;
    viaSp += byId.get(m.storyId)?.effort ?? 0;
  }
  const via =
    viaStories === 0
      ? ''
      : ` ${viaStories} of the ${plural(stories, 'story', 'stories')} (${formatSp(round1(viaSp))} SP) ${viaStories === 1 ? 'is' : 'are'} not tagged “${tag}” ${viaStories === 1 ? 'itself: it counts' : 'themselves: they count'} through a parent that is.`;

  const prev = firstRules(model.rules).get(key);
  const prevLabel =
    prev === undefined
      ? ''
      : prev.projectName === null
        ? 'Moves from not project work. '
        : `Moves from ${names.find((n) => n.key === projectNameKey(prev.projectName as string))?.name ?? prev.projectName}. `;
  const amount = `${plural(stories, 'story', 'stories')}, ${formatSp(sp)} SP`;
  const nothing =
    stories === 0
      ? ' Every story with this tag already counts under a project of its own, so nothing moves in this extract.'
      : '';

  if (targetKey === null) {
    return {
      tag,
      target: null,
      stories,
      sp,
      before: null,
      after: null,
      headline: `${prevLabel}Every story tagged “${tag}” is set aside as not project work: ${amount} ${stories === 1 ? 'is' : 'are'} counted nowhere, in this extract and later extracts too.`,
      detail: `Nothing is added to any project.${nothing}${via}`,
    };
  }

  const before = mapping.routedSp.get(targetKey) ?? 0;
  const after = routedSpOf(items, next).get(targetKey) ?? 0;
  return {
    tag,
    target: targetName,
    stories,
    sp,
    before: round1(before),
    after: round1(after),
    headline: `${prevLabel}Every story tagged “${tag}” counts under ${targetName}: ${amount}, in this extract and later extracts too.`,
    detail: `${targetName} goes from ${formatSp(before)} to ${formatSp(after)} SP routed.${nothing}${via}`,
  };
}
