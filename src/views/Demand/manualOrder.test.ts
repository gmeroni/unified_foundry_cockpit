// A move is stated against the list on screen and applied to the global order.
//
// The case worth pinning is the one a per-list splice gets wrong: projects the
// list does not show (other sections, other quarters, the search) sit BETWEEN
// two visible neighbours in the global order, and a move must leave them where
// they were relative to everything else.

import { describe, expect, it } from 'vitest';
import { edgeAt, moveInOrder, stepTarget } from './manualOrder';

describe('moveInOrder', () => {
  it('puts the moving id immediately before the target', () => {
    expect(moveInOrder(['a', 'b', 'c', 'd'], 'd', 'b', 'before')).toEqual(['a', 'd', 'b', 'c']);
  });

  it('puts the moving id immediately after the target', () => {
    expect(moveInOrder(['a', 'b', 'c', 'd'], 'a', 'c', 'after')).toEqual(['b', 'c', 'a', 'd']);
  });

  it('leaves hidden projects between two visible ones where they were', () => {
    // Visible list: a, c. Hidden: x between them, y after.
    const global = ['a', 'x', 'c', 'y'];
    // "Move c up" in the visible list = c before a.
    expect(moveInOrder(global, 'c', 'a', 'before')).toEqual(['c', 'a', 'x', 'y']);
    // "Move a down" = a after c; x keeps its place ahead of c.
    expect(moveInOrder(global, 'a', 'c', 'after')).toEqual(['x', 'c', 'a', 'y']);
  });

  it('answers null for a move that changes nothing', () => {
    expect(moveInOrder(['a', 'b'], 'a', 'a', 'before')).toBeNull();
    expect(moveInOrder(['a', 'b'], 'a', 'b', 'before')).toBeNull();
    expect(moveInOrder(['a', 'b'], 'b', 'a', 'after')).toBeNull();
  });

  it('answers null for an id it does not know', () => {
    expect(moveInOrder(['a', 'b'], 'z', 'a', 'before')).toBeNull();
    expect(moveInOrder(['a', 'b'], 'a', 'z', 'after')).toBeNull();
  });
});

describe('stepTarget', () => {
  const list = ['a', 'b', 'c'];

  it('moves up by dropping before the card above', () => {
    expect(stepTarget(list, 'b', -1)).toEqual({ targetId: 'a', edge: 'before' });
  });

  it('moves down by dropping after the card below', () => {
    expect(stepTarget(list, 'b', 1)).toEqual({ targetId: 'c', edge: 'after' });
  });

  it('has nowhere to go at either end, or for a card not in the list', () => {
    expect(stepTarget(list, 'a', -1)).toBeNull();
    expect(stepTarget(list, 'c', 1)).toBeNull();
    expect(stepTarget(list, 'z', 1)).toBeNull();
  });
});

describe('edgeAt', () => {
  const rect = { top: 100, height: 40 };

  it('drops before in the upper half and after in the lower half', () => {
    expect(edgeAt(110, rect)).toBe('before');
    expect(edgeAt(119.9, rect)).toBe('before');
    expect(edgeAt(120, rect)).toBe('after');
    expect(edgeAt(139, rect)).toBe('after');
  });
});
