// The Mapping view's decisions: what each tag is, where it sits, what it counts
// and what a new rule would change. Fixtures in mappingFixtures.ts (mdPerSp 0.5,
// so a raw story-point figure and a converted one are never the same number).

import { describe, expect, it } from 'vitest';
import type { DevopsItem } from '@/domain/plan';
import { story } from './plansFixtures';
import { MAP_ITEMS, MAP_MD, MAP_PROJECTS, mapModel } from './mappingFixtures';
import {
  ASIDE_NODE,
  NOT_PROJECT_WORK,
  buildMapping,
  checkNodeId,
  connectPreview,
  formatSp,
  isRelated,
  mappingHead,
  matchesFind,
  monthsSpan,
  nameNodeId,
  openTagCount,
  visibleTags,
} from './mappingModel';

const md = new Map(Object.entries(MAP_MD));
const build = (model = mapModel()) => buildMapping(model, MAP_PROJECTS, md);
const tag = (m: ReturnType<typeof build>, key: string) => {
  const t = m.byKey.get(key);
  if (!t) throw new Error(`no tag ${key}`);
  return t;
};

describe('buildMapping: line kinds', () => {
  const m = build();

  it('a name tag is locked, solid, under its name, whatever its spelling', () => {
    const t = tag(m, 'atlas');
    expect(t).toMatchObject({
      kind: 'name',
      connectable: false,
      node: nameNodeId('atlas'),
      target: 'Atlas',
      tag: 'ATLAS',
    });
  });

  it('a rule never beats a name tag', () => {
    expect(tag(m, 'basalt').kind).toBe('name');
    expect(tag(m, 'basalt').node).toBe(nameNodeId('basalt'));
  });

  it('a prefix tag follows the name and cannot be connected', () => {
    expect(tag(m, 'basalt edge')).toMatchObject({
      kind: 'prefix',
      connectable: false,
      target: 'Basalt',
      node: nameNodeId('basalt'),
    });
  });

  it('your rule is connectable and ends at its name; a rule to not project work at the set-aside node', () => {
    expect(tag(m, 'harbor mobile')).toMatchObject({
      kind: 'rule',
      connectable: true,
      target: 'Cinder',
      node: nameNodeId('cinder'),
    });
    expect(tag(m, 'legacy')).toMatchObject({
      kind: 'rule',
      target: NOT_PROJECT_WORK,
      node: ASIDE_NODE,
    });
    expect(m.aside.map((t) => t.tag)).toEqual(['Legacy']);
  });

  it('a rule whose name no project carries is stale, dotted to a Check node of its own', () => {
    expect(tag(m, 'stale tag')).toMatchObject({
      kind: 'stale',
      connectable: true,
      target: 'Gone Name',
      node: checkNodeId('Gone Name'),
    });
    expect(m.check).toHaveLength(1);
    expect(m.check[0]).toMatchObject({ name: 'Gone Name', node: checkNodeId('Gone Name') });
    expect(m.check[0].tags.map((t) => t.tag)).toEqual(['Stale Tag']);
  });

  it('a tag on unmatched stories is open; one only on stories already matched rides along', () => {
    expect(tag(m, 'recon rework')).toMatchObject({ kind: 'open', node: null, connectable: true });
    expect(tag(m, 'contracts').kind).toBe('open');
    expect(tag(m, 'data foundation')).toMatchObject({ kind: 'ride', node: null });
    expect(m.ride.map((t) => t.tag)).toEqual(['Data Foundation']);
  });

  it('a rule on a Feature tag has a row though no story carries it, with what it decided', () => {
    expect(tag(m, 'epic rule tag')).toMatchObject({
      kind: 'rule',
      stories: 1,
      sp: 9,
      target: 'Atlas',
    });
  });

  it('a name tag with no work sits in no stale or open group', () => {
    expect(m.open.tags.map((t) => t.tag).sort()).toEqual(['Contracts', 'Recon Rework']);
  });
});

describe('buildMapping: bands', () => {
  const m = build();

  it('one band per name, in the names order, tags weighed name, prefix, rule', () => {
    expect(m.bands.map((b) => b.name)).toEqual(['Atlas', 'Basalt', 'Cinder', 'Echo']);
    expect(m.bands[0].tags.map((t) => [t.tag, t.kind])).toEqual([
      ['ATLAS', 'name'],
      ['Epic Rule Tag', 'rule'],
    ]);
    expect(m.bands[1].tags.map((t) => t.kind)).toEqual(['name', 'prefix']);
  });

  it('a name with no matched story is idle, one a rule feeds is not', () => {
    expect(m.bands.map((b) => [b.name, b.idle])).toEqual([
      ['Atlas', false],
      ['Basalt', false],
      ['Cinder', false],
      ['Echo', true],
    ]);
  });

  it('quotations are the non-archived, non-descoped projects with that name key', () => {
    const atlas = m.bands[0];
    expect(atlas.quotations.map((q) => q.id)).toEqual(['a1', 'a2']);
    expect(atlas.quotations[0]).toEqual({
      id: 'a1',
      name: 'Atlas',
      months: 'Jan–Jun 2026',
      wo: 'WO03, WO04',
      md: 60,
    });
    expect(atlas.quotations[1]).toMatchObject({ months: 'Jul–Sep 2026', wo: 'WO07', md: 40 });
    expect(atlas.quotedMD).toBe(100);
    expect(m.bands[1].quotations[0]).toMatchObject({
      months: 'Oct 2026–Mar 2027',
      wo: 'no WO',
      md: 120,
    });
    expect(m.bands[2].quotations[0].months).toBe('Jul 2026');
  });

  it('matches a quotation to its name by key, not by spelling', () => {
    const projects = MAP_PROJECTS.map((p) => (p.id === 'b1' ? { ...p, name: ' BASALT ' } : p));
    const bands = buildMapping(mapModel(), projects, md).bands;
    expect(bands[1].quotations.map((q) => q.id)).toEqual(['b1']);
  });
});

describe('buildMapping: figures', () => {
  const m = build();

  it('story points are the raw DevOps effort, not multiplied by mdPerSp', () => {
    expect(tag(m, 'recon rework')).toMatchObject({ stories: 2, sp: 21 });
    expect(tag(m, 'harbor mobile')).toMatchObject({ stories: 1, sp: 4 });
    expect(m.mdPerSp).toBe(0.5);
    // The same extract at a factor of 1: every SP figure is unchanged.
    const one = build(mapModel({ mdPerSp: 1 }));
    expect(tag(one, 'recon rework').sp).toBe(21);
    expect(one.open.sp).toBe(m.open.sp);
  });

  it('a tag row counts the stories that carry the tag', () => {
    // ATLAS is on s1, s2 and the ambiguous s9; the removed s10 is not live.
    expect(tag(m, 'atlas')).toMatchObject({ stories: 3, sp: 15 });
  });

  it('"Not connected" counts DISTINCT stories: a story with two open tags is one', () => {
    const perTag = tag(m, 'recon rework').stories + tag(m, 'contracts').stories;
    expect(perTag).toBe(3);
    expect(m.open.stories).toBe(2);
    expect(m.open.sp).toBe(21);
  });

  it('a story whose only tag is a stale rule is in Check, not in the Not connected count', () => {
    expect(m.open.stories).toBe(2);
    expect(tag(m, 'stale tag')).toMatchObject({ stories: 1, sp: 6 });
  });

  it('untagged stories are counted apart', () => {
    expect(m.untagged).toBe(1);
  });

  it('routed story points per name come from the matches, raw', () => {
    expect(m.routedSp.get('atlas')).toBe(17); // s1 5 + s2 3 + s11 9 (inherited)
    expect(m.routedSp.get('basalt')).toBe(8);
    expect(m.routedSp.get('cinder')).toBe(4);
  });
});

describe('buildMapping: the rail', () => {
  const m = build();

  it('groups ambiguous stories by the names they could be', () => {
    expect(m.rail.ambiguous).toEqual([{ names: ['Atlas', 'Basalt'], stories: 1 }]);
  });

  it('lists the names with no DevOps work with their quoted man-days', () => {
    expect(m.rail.idle).toEqual([{ name: 'Echo', md: 20 }]);
  });

  it('lists every rule with what it decided; a stale one decides nothing', () => {
    const byTag = Object.fromEntries(m.rail.rules.map((r) => [r.tag, r]));
    expect(byTag['Legacy']).toMatchObject({ target: NOT_PROJECT_WORK, stale: false, stories: 1 });
    expect(byTag['Harbor Mobile']).toMatchObject({ target: 'Cinder', stale: false, sp: 4 });
    expect(byTag['Stale Tag']).toMatchObject({ target: 'Gone Name', stale: true, stories: 0 });
    expect(byTag['basalt']).toMatchObject({ stale: false, stories: 0 });
    expect(m.rail.rules).toHaveLength(5);
  });
});

describe('no extract', () => {
  const m = build(mapModel({ items: null }));

  it('has the bands and the rules, and no tags', () => {
    expect(m.hasExtract).toBe(false);
    expect(m.bands.map((b) => b.name)).toEqual(['Atlas', 'Basalt', 'Cinder', 'Echo']);
    expect(m.bands.every((b) => b.tags.length === 0 && !b.idle)).toBe(true);
    expect(m.open.tags).toEqual([]);
    expect(m.rail.rules.map((r) => [r.tag, r.stale, r.stories])).toEqual([
      ['Legacy', false, null],
      ['Harbor Mobile', false, null],
      ['Stale Tag', true, null],
      ['Epic Rule Tag', false, null],
      ['basalt', false, null],
    ]);
  });
});

describe('mappingHead', () => {
  it('says nothing can be mapped without an extract', () => {
    expect(mappingHead(mapModel({ items: null })).title).toBe(
      'Nothing to map until a DevOps extract is in',
    );
  });

  it('counts the tags that count under no project', () => {
    expect(openTagCount(mapModel())).toBe(2);
    expect(mappingHead(mapModel()).title).toBe('2 DevOps tags count under no project');
    expect(
      mappingHead(mapModel({ items: [story('x', ['Recon Rework'], 1)], rules: [] })).title,
    ).toBe('1 DevOps tag counts under no project');
  });

  it('says every tag counts when none is open', () => {
    const model = mapModel({ items: [story('x', ['Atlas'], 1)], rules: [] });
    expect(mappingHead(model).title).toBe('Every DevOps tag counts under a project');
    expect(mappingHead(model).note).toBeTruthy();
  });
});

describe('connectPreview', () => {
  const model = mapModel();
  const m = build(model);

  it('counts what the rule would decide and what the name goes from and to, in SP', () => {
    const p = connectPreview(model, m, 'Recon Rework', 'Atlas');
    expect(p).toMatchObject({ stories: 2, sp: 21, before: 17, after: 38, target: 'Atlas' });
    expect(p.headline).toBe(
      'Every story tagged “Recon Rework” counts under Atlas: 2 stories, 21 SP, in this extract and later extracts too.',
    );
    expect(p.detail).toBe('Atlas goes from 17 to 38 SP routed.');
  });

  it('says how many count through a parent, so the bar can beat the tag row without a mystery', () => {
    // A Feature carries the tag; one story under it carries other tags only.
    // The open row counts the stories tagged directly (2); the rule also moves
    // the child (3), because a story with no name inherits from its parent.
    const feature: DevopsItem = { ...story('f2', ['Recon Rework'], null), type: 'Feature' };
    const child: DevopsItem = { ...story('s13', ['Contracts'], 5), parent: 'f2' };
    const withChild = mapModel({ items: [...MAP_ITEMS, feature, child] });
    const mm = build(withChild);
    expect(tag(mm, 'recon rework').stories).toBe(2);
    const p = connectPreview(withChild, mm, 'Recon Rework', 'Atlas');
    expect(p).toMatchObject({ stories: 3, sp: 26 });
    expect(p.detail).toBe(
      'Atlas goes from 17 to 43 SP routed. 1 of the 3 stories (5 SP) is not tagged “Recon Rework” itself: it counts through a parent that is.',
    );
  });

  it('spells the target as the list does, whatever the caller passed', () => {
    expect(connectPreview(model, m, 'Contracts', 'ATLAS').target).toBe('Atlas');
  });

  it('a rule to not project work adds nothing to any name', () => {
    const p = connectPreview(model, m, 'Recon Rework', null);
    expect(p).toMatchObject({ stories: 2, sp: 21, target: null, before: null, after: null });
    expect(p.headline).toBe(
      'Every story tagged “Recon Rework” is set aside as not project work: 2 stories, 21 SP are counted nowhere, in this extract and later extracts too.',
    );
    expect(p.detail).toBe('Nothing is added to any project.');
  });

  it('moving an existing rule says where it moves from', () => {
    const p = connectPreview(model, m, 'Harbor Mobile', 'Atlas');
    expect(p.headline.startsWith('Moves from Cinder. ')).toBe(true);
    expect(p).toMatchObject({ before: 17, after: 21 });
    expect(connectPreview(model, m, 'Legacy', 'Atlas').headline).toContain(
      'Moves from not project work. ',
    );
  });

  it('a tag whose stories already name a project moves nothing, and says so', () => {
    const p = connectPreview(model, m, 'Data Foundation', 'Basalt');
    expect(p).toMatchObject({ stories: 0, sp: 0, before: 8, after: 8 });
    expect(p.detail).toContain('nothing moves in this extract');
  });

  it('keeps every other rule in force', () => {
    // Pointing Harbor Mobile at Atlas must not undo the Legacy rule.
    const p = connectPreview(model, m, 'Harbor Mobile', 'Atlas');
    expect(p.after).toBe(21);
    const aside = connectPreview(model, m, 'Legacy', null);
    expect(aside.stories).toBe(1);
  });

  it('uses one story as the singular', () => {
    const p = connectPreview(model, m, 'Harbor Mobile', 'Cinder');
    expect(p.headline).toContain(': 1 story, 4 SP,');
  });
});

describe('the find box', () => {
  it('matches case-insensitively, and an empty query matches everything', () => {
    expect(matchesFind('Recon Rework', 'recon')).toBe(true);
    expect(matchesFind('Recon Rework', '  ')).toBe(true);
    expect(matchesFind('Recon Rework', 'atlas')).toBe(false);
  });

  it('a name that matches keeps all of its tags; otherwise only the tags that match', () => {
    const m = build();
    const atlas = m.bands[0];
    expect(visibleTags('Atlas', atlas.tags, 'atl')).toHaveLength(2);
    expect(visibleTags('Atlas', atlas.tags, 'epic').map((t) => t.tag)).toEqual(['Epic Rule Tag']);
    expect(visibleTags(null, m.open.tags, 'contr').map((t) => t.tag)).toEqual(['Contracts']);
  });
});

describe('small helpers', () => {
  it('spans months', () => {
    expect(monthsSpan(['2026-03'])).toBe('Mar 2026');
    expect(monthsSpan(['2026-06', '2026-01'])).toBe('Jan–Jun 2026');
    expect(monthsSpan(['2026-10', '2027-03'])).toBe('Oct 2026–Mar 2027');
    expect(monthsSpan([])).toBe('no months');
  });

  it('formats story points to one decimal, thousands separated', () => {
    expect(formatSp(71)).toBe('71');
    expect(formatSp(0.5)).toBe('0.5');
    expect(formatSp(1204.04)).toBe('1,204');
  });

  it('relates a tag to the node or the tag being read', () => {
    const t = { key: 'a', node: 'n:x' };
    expect(isRelated(null, t)).toBe(false);
    expect(isRelated({ kind: 'node', id: 'n:x' }, t)).toBe(true);
    expect(isRelated({ kind: 'node', id: 'n:y' }, t)).toBe(false);
    expect(isRelated({ kind: 'tag', key: 'a' }, t)).toBe(true);
  });
});

describe('the fixture itself', () => {
  it('keeps the removed story out of every figure', () => {
    const m = build(mapModel({ items: [...MAP_ITEMS] }));
    expect(m.routedSp.get('atlas')).toBe(17);
  });
});
