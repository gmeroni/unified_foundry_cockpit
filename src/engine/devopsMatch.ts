// Which project NAME each DevOps user story belongs to. The five rules, their
// order and the reasons are specified in src/domain/plan.ts ("THE MATCH RULES");
// this file implements them without interpretation. What that header leaves
// open, decided here:
//
//   * NAMES COMPARE BY `projectNameKey` (trimmed, whitespace collapsed, case
//     folded). Two own tags that differ only in case are ONE name, not two: a
//     story tagged "ZETA HUB" and "Zeta Hub" is not ambiguous with itself.
//   * ONLY `type === 'User Story'` is a story, and `Removed` (any case) is
//     dropped before anything else. Epics, Features, Tasks, Bugs are never
//     counted; they matter only as ANCESTORS, whose own tags can decide.
//   * ANCESTORS are walked through `parent` over ALL items of any type, nearest
//     first, at most 10 deep, and a cycle or a dangling parent id simply ends
//     the walk. An ancestor that matches ZERO or SEVERAL names is skipped, not
//     fatal: the walk goes on to its parent.
//   * AN ANCESTOR MATCHES ONLY THROUGH ITS OWN EXACT TAGS, never by prefix: a
//     Feature tagged "ALPHA DATA VIZ" gives its stories nothing.
//   * THE PREFIX RULE reads the story's own tags only. A tag matches a name when
//     its key is the name's key, then a space or a hyphen (so " - " too), then
//     more text. "alphabet" is not "alpha"; "alpha" alone is rule 1, not 4.
//     Exactly one NAME may qualify across the story's tags; two is ambiguous.
//   * `candidates` holds name KEYS for ambiguous stories, the matched TAG for a
//     prefix match, and nothing for the rest.
//   * `untagged` counts unmatched stories with no tags at all; an ambiguous
//     story is in neither it nor `unmatchedTagSets`, because it is "counted
//     nowhere" for a different reason.
//   * `unmatchedTagSets` groups the other unmatched stories by their WHOLE set
//     of tags (keys, sorted; the first story's spelling shown), so each story is
//     in one row and the rows add up. It was one row per tag, which counted a
//     story tagged "Core Asset; Data Foundation; Supply Chain" three times and
//     made each co-tag look like the one to fix (user, 2026-12-17).
//   * TAG RULES compare tags by `projectNameKey`; the first rule given for a
//     key wins. A rule whose tag is itself a name never applies (rules 1-2 take
//     the tag first). A STALE rule (its project name is not among `names`)
//     decides nothing, so a story it would have mapped falls through to the
//     later rules, and `tagRules` reports it stale with 0 stories.
//   * A RULE'S STORIES are those it decided: `mapped` and `set-aside` through
//     the story's own tag, `inherited` through an ancestor's. `candidates[0]`
//     carries the rule's tag in all three, which is how they are counted.
//
// Pure: no state, no clock.

import type {
  DevopsItem,
  MatchReport,
  NameRef,
  NamedProject,
  ProjectName,
  StoryMatch,
  TagRule,
  TagRuleUse,
  UnmatchedTagSet,
} from '@/domain/plan';
import { normaliseProjectName, projectNameKey } from '@/derive/projectNames';

const MAX_DEPTH = 10;

const round4 = (v: number): number => Math.round(v * 1e4) / 1e4;

/**
 * The names stories are matched against: the standard list, in its order and
 * spelling, THEN every other distinct name of a NON-archived project -- spelled
 * as most projects spell it (first seen on a tie).
 *
 * THE UNION, NOT THE STANDARD LIST ALONE. A delivery group is keyed by its
 * projects' own names (burn.ts `deliveryGroups`), so a quotation whose name is
 * off the standard list still forms a group -- and with the list alone, no
 * story could ever match it: its group would read "no DevOps work" however its
 * stories are tagged. Filling the list in part would silently empty those
 * groups. Off-list names are drift the Project Estimates page already reports;
 * they are not a reason to drop the effort.
 */
export function matchNames(projectNames: ProjectName[], projects: NamedProject[]): NameRef[] {
  const out: NameRef[] = [];
  const seen = new Set<string>();
  for (const n of projectNames) {
    const key = projectNameKey(n.name);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name: normaliseProjectName(n.name) });
  }
  const spellings = new Map<string, Map<string, number>>();
  for (const p of projects) {
    if (p.archived) continue;
    const key = projectNameKey(p.name);
    if (key === '') continue;
    const counts = spellings.get(key) ?? new Map<string, number>();
    const spelling = normaliseProjectName(p.name);
    counts.set(spelling, (counts.get(spelling) ?? 0) + 1);
    spellings.set(key, counts);
  }
  for (const [key, counts] of spellings) {
    if (seen.has(key)) continue;
    let best = '';
    let bestN = 0;
    for (const [spelling, n] of counts) {
      if (n > bestN) {
        best = spelling;
        bestN = n;
      }
    }
    out.push({ key, name: best });
  }
  return out;
}

/** Distinct name keys among an item's own tags, in tag order. */
function ownNameKeys(item: DevopsItem, known: Set<string>): string[] {
  const out: string[] = [];
  for (const tag of item.tags) {
    const key = projectNameKey(tag);
    if (known.has(key) && !out.includes(key)) out.push(key);
  }
  return out;
}

/** Name keys qualifying by prefix over the story's tags, with the first tag that did. */
function prefixCandidates(item: DevopsItem, names: NameRef[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const tag of item.tags) {
    const tagKey = projectNameKey(tag);
    for (const n of names) {
      if (n.key === '' || out.has(n.key) || tagKey.length <= n.key.length) continue;
      if (!tagKey.startsWith(n.key)) continue;
      const sep = tagKey[n.key.length];
      if (sep !== ' ' && sep !== '-') continue;
      if (tagKey.slice(n.key.length + 1).replace(/^[\s-]+/, '') === '') continue;
      out.set(n.key, tag);
    }
  }
  return out;
}

interface RuleRef {
  tag: string;
  /** The project's name key; null = not project work. */
  nameKey: string | null;
}

export function matchStories(
  items: DevopsItem[],
  names: NameRef[],
  rules: readonly TagRule[] = [],
): MatchReport {
  const known = new Set(names.map((n) => n.key));

  // Live rules by tag key. Stale ones (a name no longer among `names`) are
  // left out here, so they decide nothing, and reported below.
  const ruleByTag = new Map<string, RuleRef>();
  const seenRule = new Set<string>();
  const ruleOrder: { rule: TagRule; tagKey: string; nameKey: string | null; stale: boolean }[] = [];
  for (const rule of rules) {
    const tagKey = projectNameKey(rule.tag);
    if (tagKey === '' || seenRule.has(tagKey)) continue;
    seenRule.add(tagKey);
    const nameKey = rule.projectName === null ? null : projectNameKey(rule.projectName);
    const stale = nameKey !== null && !known.has(nameKey);
    ruleOrder.push({ rule, tagKey, nameKey, stale });
    if (!stale) ruleByTag.set(tagKey, { tag: rule.tag, nameKey });
  }

  /** Distinct names an item's own tags reach through rules, with the first tag for each. */
  const mappedOf = (it: DevopsItem): Map<string, string> => {
    const out = new Map<string, string>();
    for (const tag of it.tags) {
      const r = ruleByTag.get(projectNameKey(tag));
      if (r && r.nameKey !== null && !out.has(r.nameKey)) out.set(r.nameKey, r.tag);
    }
    return out;
  };

  /** The first own tag ruled "not project work", if any. */
  const setAsideTagOf = (it: DevopsItem): string | null => {
    for (const tag of it.tags) {
      const r = ruleByTag.get(projectNameKey(tag));
      if (r && r.nameKey === null) return r.tag;
    }
    return null;
  };
  const byId = new Map<string, DevopsItem>();
  for (const it of items) if (!byId.has(it.id)) byId.set(it.id, it);

  const ownCache = new Map<string, string[]>();
  const ownOf = (it: DevopsItem): string[] => {
    let v = ownCache.get(it.id);
    if (!v) {
      v = ownNameKeys(it, known);
      ownCache.set(it.id, v);
    }
    return v;
  };

  const ancestorsOf = (it: DevopsItem): DevopsItem[] => {
    const out: DevopsItem[] = [];
    const seen = new Set<string>([it.id]);
    let cur = it;
    for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
      if (!cur.parent || seen.has(cur.parent)) break;
      const parent = byId.get(cur.parent);
      if (!parent) break;
      seen.add(parent.id);
      out.push(parent);
      cur = parent;
    }
    return out;
  };

  const matches: StoryMatch[] = [];
  const ambiguous: StoryMatch[] = [];
  const byPrefix: StoryMatch[] = [];
  const unmatchedAgg = new Map<string, UnmatchedTagSet>();
  const matchedKeys = new Set<string>();
  let untagged = 0;
  const setAside = { stories: 0, sizedStories: 0, md: 0 };
  const ruleHits = new Map<string, { stories: number; md: number }>();

  const stories = items.filter(
    (it) => it.type.trim() === 'User Story' && it.state.trim().toLowerCase() !== 'removed',
  );

  for (const story of stories) {
    const own = ownOf(story);
    let m: StoryMatch;

    if (own.length === 1) {
      m = { storyId: story.id, nameKey: own[0], rule: 'own-tag', candidates: [], decidedBy: null };
    } else if (own.length > 1) {
      let decided: StoryMatch | null = null;
      for (const anc of ancestorsOf(story)) {
        const hit = ownOf(anc).filter((k) => own.includes(k));
        if (hit.length === 1) {
          decided = {
            storyId: story.id,
            nameKey: hit[0],
            rule: 'own-tags-parent',
            candidates: [],
            decidedBy: anc.id,
          };
          break;
        }
      }
      m = decided ?? {
        storyId: story.id,
        nameKey: null,
        rule: 'ambiguous',
        candidates: [...own],
        decidedBy: null,
      };
    } else {
      const mapped = mappedOf(story);
      let decided: StoryMatch | null = null;
      if (mapped.size === 1) {
        const [[key, tag]] = [...mapped];
        decided = {
          storyId: story.id,
          nameKey: key,
          rule: 'mapped',
          candidates: [tag],
          decidedBy: null,
        };
      } else if (mapped.size > 1) {
        decided = {
          storyId: story.id,
          nameKey: null,
          rule: 'ambiguous',
          candidates: [...mapped.keys()],
          decidedBy: null,
        };
      } else {
        for (const anc of ancestorsOf(story)) {
          // An ancestor resolves through its own name tags, and through its
          // tag rules only when it has none.
          const hit = ownOf(anc);
          if (hit.length === 1) {
            decided = {
              storyId: story.id,
              nameKey: hit[0],
              rule: 'inherited',
              candidates: [],
              decidedBy: anc.id,
            };
            break;
          }
          if (hit.length === 0) {
            const viaRule = mappedOf(anc);
            if (viaRule.size === 1) {
              const [[key, tag]] = [...viaRule];
              decided = {
                storyId: story.id,
                nameKey: key,
                rule: 'inherited',
                candidates: [tag],
                decidedBy: anc.id,
              };
              break;
            }
          }
        }
      }
      if (decided) {
        m = decided;
      } else {
        const pre = prefixCandidates(story, names);
        if (pre.size === 1) {
          const [[key, tag]] = [...pre];
          m = {
            storyId: story.id,
            nameKey: key,
            rule: 'prefix',
            candidates: [tag],
            decidedBy: null,
          };
        } else if (pre.size > 1) {
          m = {
            storyId: story.id,
            nameKey: null,
            rule: 'ambiguous',
            candidates: [...pre.keys()],
            decidedBy: null,
          };
        } else {
          const aside = setAsideTagOf(story);
          m = {
            storyId: story.id,
            nameKey: null,
            rule: aside === null ? 'unmatched' : 'set-aside',
            candidates: aside === null ? [] : [aside],
            decidedBy: null,
          };
        }
      }
    }

    matches.push(m);
    if (m.nameKey !== null) matchedKeys.add(m.nameKey);
    if (m.rule === 'ambiguous') ambiguous.push(m);
    if (m.rule === 'prefix') byPrefix.push(m);
    if (m.rule === 'set-aside') {
      setAside.stories += 1;
      if (story.effort !== null) {
        setAside.sizedStories += 1;
        setAside.md += story.effort;
      }
    }
    if (
      (m.rule === 'mapped' || m.rule === 'set-aside' || m.rule === 'inherited') &&
      m.candidates.length > 0
    ) {
      const k = projectNameKey(m.candidates[0]);
      const hit = ruleHits.get(k) ?? { stories: 0, md: 0 };
      hit.stories += 1;
      hit.md += story.effort ?? 0;
      ruleHits.set(k, hit);
    }
    if (m.rule === 'unmatched') {
      // ONE ROW PER STORY'S SET OF TAGS, never one per tag: the set is what
      // the story carries, and only the set says which tags travel together.
      const byKey = new Map<string, string>();
      for (const tag of story.tags) {
        const key = projectNameKey(tag);
        if (key !== '' && !byKey.has(key)) byKey.set(key, tag.trim());
      }
      if (byKey.size === 0) {
        untagged += 1;
      } else {
        const keys = [...byKey.keys()].sort();
        const setKey = keys.join('\u0000');
        const agg = unmatchedAgg.get(setKey) ?? {
          tags: keys.map((k) => byKey.get(k) as string),
          stories: 0,
          sizedStories: 0,
          md: 0,
        };
        agg.stories += 1;
        if (story.effort !== null) {
          agg.sizedStories += 1;
          agg.md += story.effort;
        }
        unmatchedAgg.set(setKey, agg);
      }
    }
  }

  const unmatchedTagSets = [...unmatchedAgg.values()]
    .map((u) => ({ ...u, md: round4(u.md) }))
    .sort(
      (a, b) =>
        b.md - a.md || b.stories - a.stories || a.tags.join(' ').localeCompare(b.tags.join(' ')),
    );

  return {
    matches,
    ambiguous,
    byPrefix,
    unmatchedTagSets,
    untagged,
    setAside: { ...setAside, md: round4(setAside.md) },
    tagRules: ruleOrder.map(
      ({ rule, tagKey, nameKey, stale }): TagRuleUse => ({
        tag: rule.tag,
        projectName: rule.projectName,
        nameKey,
        stale,
        stories: ruleHits.get(tagKey)?.stories ?? 0,
        md: round4(ruleHits.get(tagKey)?.md ?? 0),
      }),
    ),
    unusedNames: names.filter((n) => !matchedKeys.has(n.key)),
  };
}
