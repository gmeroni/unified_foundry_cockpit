// Delivery Monitor's ops: the rules the store's slice had before A3 (they moved
// here with the settings), the SAME-object contract both the server and the
// browser lean on, and the body parser POST /api/monitor trusts.

import { describe, expect, it } from 'vitest';
import {
  applyMonitorOp,
  parseMonitorOp,
  withArchived,
  withoutArchived,
  withoutTagRule,
  withTagRule,
  type MonitorSettings,
} from './monitor';

const settings = (over: Partial<MonitorSettings> = {}): MonitorSettings => ({
  tagRules: [],
  deliveryConfig: { mdPerSp: 1 },
  burnArchive: [],
  ...over,
});

describe('withTagRule / withoutTagRule', () => {
  it('adds a rule, normalising the tag and trimming the name', () => {
    expect(withTagRule([], '  PMO   SM ', '  Lumen ')).toEqual([
      { tag: 'PMO SM', projectName: 'Lumen' },
    ]);
  });

  it('stores null as "not project work"', () => {
    expect(withTagRule([], 'Admin', null)).toEqual([{ tag: 'Admin', projectName: null }]);
  });

  it('is an upsert by KEY: keeps the position, adopts the new spelling', () => {
    let rules = withTagRule([], 'PMO/SM', 'A');
    rules = withTagRule(rules, 'Other', 'B');
    rules = withTagRule(rules, 'pmo/sm', 'C');
    expect(rules).toEqual([
      { tag: 'pmo/sm', projectName: 'C' },
      { tag: 'Other', projectName: 'B' },
    ]);
  });

  it('returns the SAME list for an empty tag, a blank name and an identical rule', () => {
    const rules = withTagRule([], 'PMO/SM', 'A');
    expect(withTagRule(rules, '   ', 'A')).toBe(rules);
    expect(withTagRule(rules, 'PMO/SM', '   ')).toBe(rules);
    expect(withTagRule(rules, 'PMO/SM', 'A')).toBe(rules);
  });

  it('removes by key, and returns the SAME list when there is none', () => {
    const rules = withTagRule([], 'PMO/SM', 'A');
    expect(withoutTagRule(rules, 'pmo/sm')).toEqual([]);
    const none = withoutTagRule(rules, 'Other');
    expect(none).toBe(rules);
  });
});

describe('withArchived / withoutArchived', () => {
  it('archives a normalised name, once, by key', () => {
    const archive = withArchived([], '  VCO   Warehouse ');
    expect(archive).toEqual([{ projectName: 'VCO Warehouse' }]);
    expect(withArchived(archive, 'vco warehouse')).toBe(archive);
  });

  it('ignores a blank name', () => {
    const archive = [{ projectName: 'Lumen' }];
    expect(withArchived(archive, '   ')).toBe(archive);
  });

  it('restores by key, and returns the SAME list when it is not archived', () => {
    const archive = withArchived(withArchived([], 'Lumen'), 'Other');
    const restored = withoutArchived(archive, 'LUMEN');
    expect(restored).toEqual([{ projectName: 'Other' }]);
    expect(withoutArchived(restored, 'Lumen')).toBe(restored);
  });
});

describe('applyMonitorOp', () => {
  it('applies each op to its own field and leaves the others by reference', () => {
    const before = settings();
    const after = applyMonitorOp(before, { op: 'tagRule.set', tag: 'Admin', projectName: null });
    expect(after.tagRules).toEqual([{ tag: 'Admin', projectName: null }]);
    expect(after.burnArchive).toBe(before.burnArchive);
    expect(after.deliveryConfig).toBe(before.deliveryConfig);

    const archived = applyMonitorOp(after, { op: 'archive.add', projectName: 'Lumen' });
    expect(archived.burnArchive).toEqual([{ projectName: 'Lumen' }]);
    expect(archived.tagRules).toBe(after.tagRules);

    const factor = applyMonitorOp(archived, { op: 'config.set', mdPerSp: 0.8 });
    expect(factor.deliveryConfig).toEqual({ mdPerSp: 0.8 });

    const removed = applyMonitorOp(factor, { op: 'tagRule.remove', tag: 'ADMIN' });
    expect(removed.tagRules).toEqual([]);
    const restored = applyMonitorOp(removed, { op: 'archive.remove', projectName: 'lumen' });
    expect(restored.burnArchive).toEqual([]);
  });

  it('keeps the fields it does not know, so the browser can apply it to a whole feed', () => {
    const feed = { ...settings(), projects: [], projectNames: [], planLinks: [] };
    const after = applyMonitorOp(feed, { op: 'config.set', mdPerSp: 2 });
    expect(after.projects).toBe(feed.projects);
    expect(after.deliveryConfig.mdPerSp).toBe(2);
  });

  it('returns the SAME object when nothing changes: nothing to write, nothing to send', () => {
    const before = settings({
      tagRules: [{ tag: 'Admin', projectName: null }],
      burnArchive: [{ projectName: 'Lumen' }],
    });
    for (const op of [
      { op: 'tagRule.set', tag: 'Admin', projectName: null },
      { op: 'tagRule.remove', tag: 'Other' },
      { op: 'archive.add', projectName: 'LUMEN' },
      { op: 'archive.remove', projectName: 'Other' },
      { op: 'config.set', mdPerSp: 1 },
      { op: 'config.set', mdPerSp: 0 },
      { op: 'config.set', mdPerSp: -1 },
      { op: 'config.set', mdPerSp: Number.NaN },
      { op: 'config.set', mdPerSp: Infinity },
    ] as const) {
      expect(applyMonitorOp(before, op)).toBe(before);
    }
  });
});

describe('parseMonitorOp', () => {
  it('accepts each shape exactly', () => {
    expect(parseMonitorOp({ op: 'tagRule.set', tag: 'A', projectName: 'B' })).toEqual({
      op: 'tagRule.set',
      tag: 'A',
      projectName: 'B',
    });
    expect(parseMonitorOp({ op: 'tagRule.set', tag: 'A', projectName: null })).toEqual({
      op: 'tagRule.set',
      tag: 'A',
      projectName: null,
    });
    expect(parseMonitorOp({ op: 'tagRule.remove', tag: 'A' })).toEqual({
      op: 'tagRule.remove',
      tag: 'A',
    });
    expect(parseMonitorOp({ op: 'archive.add', projectName: 'A' })).toEqual({
      op: 'archive.add',
      projectName: 'A',
    });
    expect(parseMonitorOp({ op: 'archive.remove', projectName: 'A' })).toEqual({
      op: 'archive.remove',
      projectName: 'A',
    });
    expect(parseMonitorOp({ op: 'config.set', mdPerSp: 0.5 })).toEqual({
      op: 'config.set',
      mdPerSp: 0.5,
    });
  });

  it('refuses an extra key rather than ignoring it', () => {
    expect(parseMonitorOp({ op: 'tagRule.remove', tag: 'A', projectName: 'B' })).toBeNull();
    expect(parseMonitorOp({ op: 'config.set', mdPerSp: 1, tagRules: [] })).toBeNull();
  });

  it('refuses a missing key, a wrong type, blank or overlong text and a bad factor', () => {
    for (const body of [
      null,
      [],
      'tagRule.set',
      {},
      { op: 'nope' },
      { op: 'tagRule.set', tag: 'A' },
      { op: 'tagRule.set', tag: '   ', projectName: 'B' },
      { op: 'tagRule.set', tag: 'A', projectName: '' },
      { op: 'tagRule.set', tag: 'A', projectName: 3 },
      { op: 'tagRule.remove', tag: 'x'.repeat(201) },
      { op: 'archive.add', projectName: '' },
      { op: 'archive.remove' },
      { op: 'config.set', mdPerSp: 0 },
      { op: 'config.set', mdPerSp: '1' },
    ]) {
      expect(parseMonitorOp(body)).toBeNull();
    }
  });
});
