// The Levels buttons and Ctrl+G, over a small tree with invented rows.

import { describe, expect, it } from 'vitest';
import { buildTree } from '@/engine/timelines';
import { leaf, row } from '@/engine/timelines/testkit';
import { collapsedForLevel, shownLevel, toggleAllGroups } from './levels';

// g1 > item a > sub a1 ; g1 > leaf b ; g2 (empty group, a leaf)
const tree = buildTree([
  row({ id: 'g1', level: 1, num: 1 }),
  row({ id: 'a', level: 2, parentId: 'g1', num: 2, position: 0 }),
  leaf('a1', 'a', 0, 2, { num: 3, level: 3 }),
  leaf('b', 'g1', 0, 2, { num: 4, position: 1 }),
  row({ id: 'g2', level: 1, num: 5 }),
]);

describe('collapsedForLevel', () => {
  it('level 1 collapses every container, level 2 only items with sub-items, level 3 nothing', () => {
    expect(collapsedForLevel(tree, 1).sort()).toEqual(['a', 'g1']);
    expect(collapsedForLevel(tree, 2)).toEqual(['a']);
    expect(collapsedForLevel(tree, 3)).toEqual([]);
  });
});

describe('shownLevel', () => {
  it('names the uniform level and null for a mixed state', () => {
    expect(shownLevel(tree, [])).toBe(3);
    expect(shownLevel(tree, ['a'])).toBe(2);
    expect(shownLevel(tree, ['a', 'g1'])).toBe(1);
    expect(shownLevel(tree, ['g1'])).toBeNull();
  });
});

describe('toggleAllGroups', () => {
  it('collapses every group, then expands them', () => {
    const once = toggleAllGroups(tree, []);
    expect(once).toContain('g1');
    expect(toggleAllGroups(tree, once)).toEqual([]);
  });
  it('leaves other collapsed rows alone when expanding', () => {
    expect(toggleAllGroups(tree, ['g1', 'a'])).toEqual(['a']);
  });
});
