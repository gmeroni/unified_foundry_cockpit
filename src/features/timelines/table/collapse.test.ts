// Levels 1/2/3: which containers to collapse so only the first N levels show.

import { describe, expect, it } from 'vitest';
import { buildTree } from '@/features/timelines/engine';
import { leaf, row } from '@/features/timelines/engine/testkit';
import { collapsedForLevel, toggleAllGroups } from './collapse';

function tree() {
  return buildTree([
    row({ id: 'g1', level: 1, position: 1000 }),
    row({ id: 'i1', level: 2, parentId: 'g1', position: 1000 }),
    leaf('s1', 'i1', 0, 1, { level: 3 }),
    leaf('i2', 'g1', 0, 1, { position: 2000 }),
    row({ id: 'g2', level: 1, position: 2000 }),
    leaf('i3', 'g2', 0, 1),
    row({ id: 'g3', level: 1, position: 3000 }),
  ]);
}

describe('collapsedForLevel', () => {
  it('level 1 collapses every container, so only groups show', () => {
    expect(collapsedForLevel(tree(), 1).sort()).toEqual(['g1', 'g2', 'i1']);
  });

  it('level 2 collapses items that hold sub-items, keeping groups open', () => {
    expect(collapsedForLevel(tree(), 2)).toEqual(['i1']);
  });

  it('level 3 collapses nothing', () => {
    expect(collapsedForLevel(tree(), 3)).toEqual([]);
  });

  it('never lists a leaf, including an empty group', () => {
    expect(collapsedForLevel(tree(), 1)).not.toContain('g3');
  });
});

describe('toggleAllGroups', () => {
  it('collapses the groups, then expands them when all are collapsed', () => {
    const t = tree();
    const once = toggleAllGroups(t, []);
    expect(once.sort()).toEqual(['g1', 'g2']);
    expect(toggleAllGroups(t, once)).toEqual([]);
  });

  it('keeps unrelated collapsed ids when expanding', () => {
    expect(toggleAllGroups(tree(), ['g1', 'g2', 'i1'])).toEqual(['i1']);
  });
});
