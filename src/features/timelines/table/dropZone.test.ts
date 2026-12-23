// Row drag geometry and rules: zones, the store target each resolves to, no-ops
// and refusals.

import { describe, expect, it } from 'vitest';
import { buildTree } from '@/features/timelines/engine';
import { leaf, row } from '@/features/timelines/engine/testkit';
import { DEPTH_REFUSAL, dropZone, resolveDrop } from './dropZone';

function tree() {
  return buildTree([
    row({ id: 'g1', level: 1, position: 1000 }),
    leaf('a', 'g1', 0, 1, { position: 1000 }),
    row({ id: 'b', level: 2, parentId: 'g1', position: 2000 }),
    leaf('b1', 'b', 0, 1, { level: 3, position: 1000 }),
    leaf('c', 'g1', 0, 1, { position: 3000 }),
    row({ id: 'g2', level: 1, position: 2000 }),
    leaf('d', 'g2', 0, 1),
  ]);
}

describe('dropZone', () => {
  it('splits a row 28 / 44 / 28', () => {
    expect(dropZone(2, 32)).toBe('above');
    expect(dropZone(16, 32)).toBe('inside');
    expect(dropZone(30, 32)).toBe('below');
    expect(dropZone(8.96, 32)).toBe('inside');
  });
});

describe('resolveDrop', () => {
  it('above a sibling targets "before" that sibling at its level', () => {
    const r = resolveDrop(tree(), 'c', 'a', 'above', false);
    expect(r).toEqual({
      kind: 'ok',
      zone: 'above',
      target: { parentId: 'g1', level: 2, beforeId: 'a' },
    });
  });

  it('below a sibling targets the sibling after it (excluding the dragged row)', () => {
    const r = resolveDrop(tree(), 'c', 'a', 'below', false);
    expect(r).toMatchObject({ kind: 'ok', target: { parentId: 'g1', level: 2, beforeId: 'b' } });
  });

  it('inside makes the target the parent, one level down, last', () => {
    const r = resolveDrop(tree(), 'd', 'a', 'inside', false);
    expect(r).toMatchObject({
      kind: 'ok',
      target: { parentId: 'a', level: 3, beforeId: undefined },
    });
  });

  it('below an expanded container lands as its first child', () => {
    const r = resolveDrop(tree(), 'd', 'b', 'below', true);
    expect(r).toMatchObject({ kind: 'ok', target: { parentId: 'b', level: 3, beforeId: 'b1' } });
  });

  it('is a no-op where the row already sits', () => {
    expect(resolveDrop(tree(), 'a', 'a', 'inside', false)).toEqual({ kind: 'noop' });
    expect(resolveDrop(tree(), 'a', 'b', 'above', false)).toEqual({ kind: 'noop' });
    expect(resolveDrop(tree(), 'c', 'b', 'below', false)).toEqual({ kind: 'noop' });
  });

  it('refuses a drop that would pass three levels', () => {
    // Dropping container b (height 1) inside a level-2 row makes it level 3 with a child at 4.
    expect(resolveDrop(tree(), 'b', 'a', 'inside', false)).toEqual({
      kind: 'refused',
      reason: DEPTH_REFUSAL,
    });
    // A leaf cannot go inside a level-3 row.
    expect(resolveDrop(tree(), 'd', 'b1', 'inside', false)).toEqual({
      kind: 'refused',
      reason: DEPTH_REFUSAL,
    });
  });

  it('refuses a drop inside itself or its own descendant', () => {
    expect(resolveDrop(tree(), 'b', 'b1', 'inside', false)).toMatchObject({ kind: 'refused' });
    expect(resolveDrop(tree(), 'g1', 'a', 'above', false)).toMatchObject({ kind: 'refused' });
  });

  it('moves a group before another group', () => {
    const r = resolveDrop(tree(), 'g2', 'g1', 'above', true);
    expect(r).toMatchObject({ kind: 'ok', target: { parentId: null, level: 1, beforeId: 'g1' } });
  });
});
