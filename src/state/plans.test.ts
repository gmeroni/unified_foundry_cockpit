// Plan links in the client store: idempotent link / unlink, and -- the case the
// database's ON DELETE CASCADE cannot cover for the client -- every path that
// drops a project drops its links, or the next snapshot would carry a dangling
// link and the save would 400 on plan_link's foreign key.

import { beforeEach, describe, expect, it } from 'vitest';
import { fxState } from '@/test/fixtures';
import { seedState } from './seed';
import { useStore } from './store';

const s = () => useStore.getState();
const ids = () => s().data.projects.map((p) => p.id);

beforeEach(() => {
  s().resetToSeed();
});

describe('linkPlan / unlinkPlan', () => {
  it('links, and linking again returns the SAME state (idempotent, no save)', () => {
    const [a] = ids();
    s().linkPlan(a!, 'plan-1');
    expect(s().data.planLinks).toEqual([{ projectId: a, planId: 'plan-1' }]);
    const before = s().data;
    s().linkPlan(a!, 'plan-1');
    expect(s().data).toBe(before);
  });

  it('is many-to-many: one plan on two quotations, one quotation on two plans', () => {
    const [a, b] = ids();
    s().linkPlan(a!, 'p1');
    s().linkPlan(b!, 'p1');
    s().linkPlan(a!, 'p2');
    expect(s().data.planLinks).toHaveLength(3);
  });

  it('refuses a link to an unknown project and an empty plan id, and trims the id', () => {
    const [a] = ids();
    const before = s().data;
    s().linkPlan('ghost', 'p1');
    s().linkPlan(a!, '   ');
    expect(s().data).toBe(before);
    s().linkPlan(a!, '  p1 ');
    expect(s().data.planLinks).toEqual([{ projectId: a, planId: 'p1' }]);
  });

  it('unlinks one pair, and unlinking a pair that is not there is a no-op', () => {
    const [a, b] = ids();
    s().linkPlan(a!, 'p1');
    s().linkPlan(b!, 'p1');
    s().unlinkPlan(a!, 'p1');
    expect(s().data.planLinks).toEqual([{ projectId: b, planId: 'p1' }]);
    const before = s().data;
    s().unlinkPlan(a!, 'p1');
    expect(s().data).toBe(before);
  });
});

describe('removing a project prunes its links in client state', () => {
  it("removeProject drops that project's links and keeps the others", () => {
    const [a, b] = ids();
    s().linkPlan(a!, 'p1');
    s().linkPlan(a!, 'p2');
    s().linkPlan(b!, 'p1');
    s().removeProject(a!);
    expect(s().data.planLinks).toEqual([{ projectId: b, planId: 'p1' }]);
  });

  it('replaceAll (Data -> Import) prunes links to projects the file does not carry', () => {
    const [a] = ids();
    const incoming = fxState({ planLinks: [{ projectId: 'ghost', planId: 'p' }] });
    s().linkPlan(a!, 'p1');
    s().replaceAll(incoming);
    expect(s().data.planLinks).toEqual([]);
  });

  it('resetToSeed leaves no link behind', () => {
    s().linkPlan(ids()[0]!, 'p1');
    s().resetToSeed();
    expect(s().data.planLinks).toEqual(seedState().planLinks);
  });

  it('an unrelated edit keeps the links array identity', () => {
    s().linkPlan(ids()[0]!, 'p1');
    const links = s().data.planLinks;
    s().removeProject(ids()[1]!);
    expect(s().data.planLinks).toBe(links);
  });
});

describe('setTagRule / removeTagRule', () => {
  it('adds a rule, normalising the tag and trimming the name', () => {
    s().setTagRule('  PMO   SM ', '  Lumen ');
    expect(s().data.tagRules).toEqual([{ tag: 'PMO SM', projectName: 'Lumen' }]);
  });

  it('stores null as "not project work"', () => {
    s().setTagRule('Admin', null);
    expect(s().data.tagRules).toEqual([{ tag: 'Admin', projectName: null }]);
  });

  it('is an upsert by KEY: keeps the position, adopts the new spelling', () => {
    s().setTagRule('PMO/SM', 'A');
    s().setTagRule('Other', 'B');
    s().setTagRule('pmo/sm', 'C');
    expect(s().data.tagRules).toEqual([
      { tag: 'pmo/sm', projectName: 'C' },
      { tag: 'Other', projectName: 'B' },
    ]);
  });

  it('returns the SAME state for an empty tag, a blank name and an identical rule', () => {
    s().setTagRule('PMO/SM', 'A');
    const before = s().data;
    s().setTagRule('   ', 'A');
    s().setTagRule('PMO/SM', '   ');
    s().setTagRule('PMO/SM', 'A');
    expect(s().data).toBe(before);
  });

  it('removes by key, and returns the SAME state when there is none', () => {
    s().setTagRule('PMO/SM', 'A');
    s().removeTagRule('pmo/sm');
    expect(s().data.tagRules).toEqual([]);
    const before = s().data;
    s().removeTagRule('PMO/SM');
    expect(s().data).toBe(before);
  });

  it('survives removing a project: a rule is not tied to one', () => {
    s().setTagRule('PMO/SM', ids()[0]!);
    s().removeProject(ids()[0]!);
    expect(s().data.tagRules).toHaveLength(1);
  });
});

describe('setMdPerSp', () => {
  it('sets the factor, and returns the SAME state when it is unchanged', () => {
    expect(s().data.deliveryConfig).toEqual({ mdPerSp: 1 });
    s().setMdPerSp(0.8);
    expect(s().data.deliveryConfig).toEqual({ mdPerSp: 0.8 });
    const before = s().data;
    s().setMdPerSp(0.8);
    expect(s().data).toBe(before);
  });

  it('refuses zero, negatives, NaN and Infinity with no state change', () => {
    const before = s().data;
    for (const bad of [0, -1, Number.NaN, Infinity, -Infinity]) s().setMdPerSp(bad);
    expect(s().data).toBe(before);
  });
});

describe('archiveBurnName / restoreBurnName', () => {
  it('archives a normalised name, once, by key', () => {
    s().archiveBurnName('  VCO   Warehouse ');
    expect(s().data.burnArchive).toEqual([{ projectName: 'VCO Warehouse' }]);
    const before = s().data;
    s().archiveBurnName('vco warehouse');
    expect(s().data).toBe(before);
  });

  it('ignores a blank name', () => {
    const before = s().data;
    s().archiveBurnName('   ');
    expect(s().data).toBe(before);
  });

  it('restores by key, and returns the SAME state when it is not archived', () => {
    s().archiveBurnName('Lumen');
    s().archiveBurnName('Other');
    s().restoreBurnName('LUMEN');
    expect(s().data.burnArchive).toEqual([{ projectName: 'Other' }]);
    const before = s().data;
    s().restoreBurnName('Lumen');
    expect(s().data).toBe(before);
  });
});
