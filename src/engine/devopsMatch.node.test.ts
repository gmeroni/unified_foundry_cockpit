import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { DevopsItem, NameRef, TagRule } from '@/domain/plan';
import { parseDevopsCsv } from '@/importers/parseDevopsCsv';
import { matchNames, matchStories } from './devopsMatch';

const NAMES: NameRef[] = ['Alpha', 'Beta Portal', 'Gamma', 'Epsilon'].map((name) => ({
  key: name.toLowerCase(),
  name,
}));

const item = (id: string, over: Partial<DevopsItem> = {}): DevopsItem => ({
  id,
  type: 'User Story',
  title: id,
  effort: null,
  state: 'Active',
  parent: null,
  tags: [],
  closedDate: null,
  activatedDate: null,
  ...over,
});

const rule = (items: DevopsItem[], id: string, names = NAMES) =>
  matchStories(items, names).matches.find((m) => m.storyId === id)!;

describe('matchNames', () => {
  const p = (id: string, name: string, archived = false) => ({ id, name, archived });

  it('puts the standard list first, in its spelling, then every off-list project name', () => {
    const refs = matchNames(
      [{ id: 'a', name: 'Zeta  Hub' }],
      [p('1', 'Other'), p('2', 'ZETA HUB'), p('3', 'Gone', true)],
    );
    expect(refs).toEqual([
      { key: 'zeta hub', name: 'Zeta Hub' },
      { key: 'other', name: 'Other' },
    ]);
  });

  it('otherwise takes distinct keys of non-archived projects, most frequent spelling, first on a tie', () => {
    const refs = matchNames(
      [],
      [
        p('1', 'Alpha Hub'),
        p('2', 'ALPHA HUB'),
        p('3', 'alpha  hub'),
        p('4', 'Beta'),
        p('5', 'BETA'),
        p('6', 'Old', true),
      ],
    );
    expect(refs).toEqual([
      { key: 'alpha hub', name: 'Alpha Hub' },
      { key: 'beta', name: 'Beta' },
    ]);
  });
});

describe('matchStories: the rules', () => {
  it('1 own-tag: one own tag is a name, case-folded', () => {
    expect(rule([item('s', { tags: ['ALPHA', 'Sprint 3'] })], 's')).toMatchObject({
      nameKey: 'alpha',
      rule: 'own-tag',
    });
  });

  it('1 own-tag: two spellings of one name are one name', () => {
    expect(rule([item('s', { tags: ['ALPHA', 'Alpha'] })], 's').rule).toBe('own-tag');
  });

  it('2 own-tags-parent: the nearest ancestor matching exactly one of them decides', () => {
    const items = [
      item('top', { type: 'Epic', tags: ['ALPHA'] }),
      item('mid', { type: 'Feature', parent: 'top', tags: ['Unrelated'] }),
      item('s', { parent: 'mid', tags: ['ALPHA', 'GAMMA'] }),
    ];
    expect(rule(items, 's')).toMatchObject({
      nameKey: 'alpha',
      rule: 'own-tags-parent',
      decidedBy: 'top',
    });
  });

  it('2 ambiguous: no ancestor decides', () => {
    const items = [
      item('f', { type: 'Feature', tags: ['Misc'] }),
      item('s', { parent: 'f', tags: ['ALPHA', 'GAMMA'] }),
    ];
    expect(rule(items, 's')).toMatchObject({
      nameKey: null,
      rule: 'ambiguous',
      candidates: ['alpha', 'gamma'],
    });
  });

  it('2: an ancestor matching both names does not decide; the walk goes on', () => {
    const items = [
      item('top', { type: 'Epic', tags: ['GAMMA'] }),
      item('mid', { type: 'Feature', parent: 'top', tags: ['ALPHA', 'GAMMA'] }),
      item('s', { parent: 'mid', tags: ['ALPHA', 'GAMMA'] }),
    ];
    expect(rule(items, 's')).toMatchObject({ nameKey: 'gamma', decidedBy: 'top' });
  });

  it('3 inherited: no own tag is a name, the nearest matching ancestor gives it', () => {
    const items = [
      item('e', { type: 'Epic', tags: ['BETA PORTAL'] }),
      item('f', { type: 'Feature', parent: 'e', tags: ['Misc'] }),
      item('s', { parent: 'f', tags: ['Misc Stuff'] }),
    ];
    expect(rule(items, 's')).toMatchObject({
      nameKey: 'beta portal',
      rule: 'inherited',
      decidedBy: 'e',
    });
  });

  it('3: an ancestor matches by its own exact tags only, never by prefix', () => {
    const items = [
      item('f', { type: 'Feature', tags: ['ALPHA DATA VIZ'] }),
      item('s', { parent: 'f' }),
    ];
    expect(rule(items, 's').rule).toBe('unmatched');
  });

  it('4 prefix: name + space / hyphen / spaced hyphen + more; reports the tag', () => {
    for (const tag of ['ALPHA DATA VIZ', 'alpha-viz', 'Alpha - Viz']) {
      expect(rule([item('s', { tags: [tag] })], 's')).toMatchObject({
        nameKey: 'alpha',
        rule: 'prefix',
        candidates: [tag],
      });
    }
  });

  it('4: whole words only, and a bare name or trailing separator is not a prefix', () => {
    for (const tag of ['ALPHABET', 'Alphabet Soup', 'Alpha-', 'Alpha ']) {
      const r = rule([item('s', { tags: [tag] })], 's');
      expect(r.rule).toBe(tag === 'Alpha ' ? 'own-tag' : 'unmatched');
    }
  });

  it('4: two names qualifying is ambiguous', () => {
    const names: NameRef[] = [
      { key: 'up', name: 'Up' },
      { key: 'up hub', name: 'Up Hub' },
    ];
    expect(rule([item('s', { tags: ['Up Hub data'] })], 's', names)).toMatchObject({
      rule: 'ambiguous',
      candidates: ['up', 'up hub'],
    });
  });

  it('4: an inherited match beats a prefix', () => {
    const items = [
      item('f', { type: 'Feature', tags: ['GAMMA'] }),
      item('s', { parent: 'f', tags: ['ALPHA DATA VIZ'] }),
    ];
    expect(rule(items, 's')).toMatchObject({ nameKey: 'gamma', rule: 'inherited' });
  });
});

describe('matchStories: scope and safety', () => {
  it('counts only live User Stories, dropping Removed in any case', () => {
    const items = [
      item('a', { tags: ['ALPHA'] }),
      item('b', { tags: ['ALPHA'], state: 'REMOVED' }),
      item('c', { type: 'Task', tags: ['ALPHA'] }),
      item('d', { type: 'Epic', tags: ['ALPHA'], effort: 250000 }),
    ];
    expect(matchStories(items, NAMES).matches.map((m) => m.storyId)).toEqual(['a']);
  });

  it('survives a parent cycle and a dangling parent', () => {
    const items = [
      item('x', { type: 'Feature', parent: 'y' }),
      item('y', { type: 'Feature', parent: 'x' }),
      item('s', { parent: 'x', tags: ['Misc'] }),
      item('t', { parent: 'ghost', tags: ['Misc'] }),
    ];
    const r = matchStories(items, NAMES);
    expect(r.matches.map((m) => m.rule)).toEqual(['unmatched', 'unmatched']);
  });

  it('gives up past depth 10', () => {
    const chain: DevopsItem[] = [item('c0', { type: 'Epic', tags: ['ALPHA'] })];
    for (let i = 1; i <= 10; i += 1)
      chain.push(item(`c${i}`, { type: 'Feature', parent: `c${i - 1}` }));
    chain.push(item('near', { parent: 'c9' }), item('far', { parent: 'c10' }));
    const r = matchStories(chain, NAMES);
    expect(r.matches.find((m) => m.storyId === 'near')?.rule).toBe('inherited'); // 10 ancestors: c9..c0
    expect(r.matches.find((m) => m.storyId === 'far')?.rule).toBe('unmatched');
  });
});

describe('matchStories: the report on the fixture', () => {
  const text = readFileSync(
    fileURLToPath(new URL('../importers/__fixtures__/devops-extract.csv', import.meta.url)),
    'utf8',
  );
  const { items } = parseDevopsCsv(text);
  const report = matchStories(items, NAMES);
  const byId = (id: string) => report.matches.find((m) => m.storyId === id)!;

  it('classifies each story as hand-worked', () => {
    expect(report.matches).toHaveLength(14);
    expect(byId('200')).toMatchObject({ nameKey: 'alpha', rule: 'own-tag' });
    expect(byId('210')).toMatchObject({
      nameKey: 'beta portal',
      rule: 'own-tags-parent',
      decidedBy: '103',
    });
    expect(byId('211')).toMatchObject({ nameKey: null, rule: 'ambiguous' });
    expect(byId('221')).toMatchObject({ nameKey: 'gamma', rule: 'inherited', decidedBy: '104' });
    expect(byId('230')).toMatchObject({
      nameKey: 'alpha',
      rule: 'prefix',
      candidates: ['ALPHA DATA VIZ'],
    });
    expect(byId('240').rule).toBe('unmatched');
    expect(byId('270')).toMatchObject({ nameKey: 'alpha', rule: 'own-tag' });
  });

  it('reports ambiguous, prefix, unmatched tag sets, untagged and unused names', () => {
    expect(report.ambiguous.map((m) => m.storyId)).toEqual(['211']);
    expect(report.byPrefix.map((m) => m.storyId)).toEqual(['230']);
    // 241 carries "DELTA TEAM; Other": one row for its pair, not a row under
    // each tag. The rows add up to the three unmatched tagged stories.
    expect(report.unmatchedTagSets).toEqual([
      { tags: ['Delta Team'], stories: 2, sizedStories: 1, md: 9 },
      { tags: ['DELTA TEAM', 'Other'], stories: 1, sizedStories: 1, md: 1 },
    ]);
    expect(report.untagged).toBe(1);
    expect(report.unusedNames.map((n) => n.name)).toEqual(['Epsilon']);
  });
});

describe('matchStories: tag rules', () => {
  const ruled = (items: DevopsItem[], rules: TagRule[]) => matchStories(items, NAMES, rules);
  const of = (r: ReturnType<typeof matchStories>, id: string) =>
    r.matches.find((m) => m.storyId === id)!;

  it('3 mapped: a ruled tag counts the story under its project, and the rule says so', () => {
    const r = ruled(
      [item('1', { tags: ['Data Foundation', 'Core Inventory'], effort: 5 })],
      [{ tag: 'Core Inventory', projectName: 'Gamma' }],
    );
    expect(of(r, '1')).toMatchObject({
      nameKey: 'gamma',
      rule: 'mapped',
      candidates: ['Core Inventory'],
    });
    expect(r.unmatchedTagSets).toEqual([]);
    expect(r.tagRules).toEqual([
      {
        tag: 'Core Inventory',
        projectName: 'Gamma',
        nameKey: 'gamma',
        stale: false,
        stories: 1,
        md: 5,
      },
    ]);
  });

  it('compares rule tags by key: case and spacing do not matter', () => {
    const r = ruled(
      [item('1', { tags: ['CORE  inventory'] })],
      [{ tag: 'Core Inventory', projectName: 'Gamma' }],
    );
    expect(of(r, '1').rule).toBe('mapped');
  });

  it('never beats a tag that is a name: a broad rule cannot move a story that names its project', () => {
    const r = ruled(
      [item('1', { tags: ['Alpha', 'Data Foundation'] })],
      [{ tag: 'Data Foundation', projectName: 'Gamma' }],
    );
    expect(of(r, '1')).toMatchObject({ nameKey: 'alpha', rule: 'own-tag' });
    expect(r.tagRules[0].stories).toBe(0);
  });

  it('beats inheritance: the story’s own ruled tag is more specific than its parent', () => {
    const r = ruled(
      [
        item('f', { type: 'Feature', tags: ['Alpha'] }),
        item('1', { parent: 'f', tags: ['Core Inventory'] }),
      ],
      [{ tag: 'Core Inventory', projectName: 'Gamma' }],
    );
    expect(of(r, '1')).toMatchObject({ nameKey: 'gamma', rule: 'mapped' });
  });

  it('two rules to two names is ambiguous, counted nowhere', () => {
    const r = ruled(
      [item('1', { tags: ['Core Inventory', 'Supply'] })],
      [
        { tag: 'Core Inventory', projectName: 'Gamma' },
        { tag: 'Supply', projectName: 'Alpha' },
      ],
    );
    expect(of(r, '1')).toMatchObject({
      nameKey: null,
      rule: 'ambiguous',
      candidates: ['gamma', 'alpha'],
    });
  });

  it('4 inherited through an ancestor’s rule, only when the ancestor has no name tag', () => {
    const items = [
      item('e', { type: 'Epic', tags: ['Core Inventory'] }),
      item('1', { parent: 'e', effort: 2 }),
      item('e2', { type: 'Epic', tags: ['Beta Portal', 'Core Inventory'] }),
      item('2', { parent: 'e2' }),
    ];
    const r = ruled(items, [{ tag: 'Core Inventory', projectName: 'Gamma' }]);
    expect(of(r, '1')).toMatchObject({
      nameKey: 'gamma',
      rule: 'inherited',
      decidedBy: 'e',
      candidates: ['Core Inventory'],
    });
    expect(of(r, '2')).toMatchObject({ nameKey: 'beta portal', rule: 'inherited', candidates: [] });
    expect(r.tagRules[0]).toMatchObject({ stories: 1, md: 2 });
  });

  it('6 set-aside: not project work is counted nowhere and reported apart from unmatched', () => {
    const r = ruled(
      [
        item('1', { tags: ['PMO/SM'], effort: 3 }),
        item('2', { tags: ['pmo/sm', 'Sprint 4'] }),
        item('3', { tags: ['Other'] }),
      ],
      [{ tag: 'PMO/SM', projectName: null }],
    );
    expect(of(r, '1')).toMatchObject({ nameKey: null, rule: 'set-aside', candidates: ['PMO/SM'] });
    expect(of(r, '2').rule).toBe('set-aside');
    expect(r.setAside).toEqual({ stories: 2, sizedStories: 1, md: 3 });
    expect(r.unmatchedTagSets.map((u) => u.tags)).toEqual([['Other']]);
    expect(r.tagRules[0]).toMatchObject({ nameKey: null, stale: false, stories: 2, md: 3 });
  });

  it('a project match beats set-aside on the same story', () => {
    const r = ruled(
      [item('1', { tags: ['PMO/SM', 'Alpha'] })],
      [{ tag: 'PMO/SM', projectName: null }],
    );
    expect(of(r, '1').rule).toBe('own-tag');
  });

  it('a stale rule decides nothing and is reported stale', () => {
    const r = ruled(
      [item('1', { tags: ['Core Inventory'] })],
      [{ tag: 'Core Inventory', projectName: 'Retired Name' }],
    );
    expect(of(r, '1').rule).toBe('unmatched');
    expect(r.tagRules[0]).toMatchObject({ stale: true, nameKey: 'retired name', stories: 0 });
  });

  it('keeps the first rule for a key and reports each kept rule once, in order', () => {
    const r = ruled(
      [item('1', { tags: ['Core Inventory'] })],
      [
        { tag: 'Core Inventory', projectName: 'Gamma' },
        { tag: 'CORE INVENTORY', projectName: 'Alpha' },
        { tag: 'PMO/SM', projectName: null },
      ],
    );
    expect(of(r, '1').nameKey).toBe('gamma');
    expect(r.tagRules.map((u) => u.tag)).toEqual(['Core Inventory', 'PMO/SM']);
  });

  it('with no rules, reports nothing set aside and no rule uses', () => {
    const r = matchStories([item('1', { tags: ['Other'] })], NAMES);
    expect(r.setAside).toEqual({ stories: 0, sizedStories: 0, md: 0 });
    expect(r.tagRules).toEqual([]);
  });
});
