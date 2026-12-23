// The curve between a node and a tag row. measureMap reads layout, which jsdom
// does not have; its null answer for an empty box is checked in MappingView.test.tsx.

import { describe, expect, it } from 'vitest';
import { curve } from './mappingGeometry';

describe('curve', () => {
  it('leaves and arrives horizontally, with its handles at the midpoint in x', () => {
    expect(curve({ x: 0, y: 10 }, { x: 100, y: 50 })).toBe('M0,10C50,10 50,50 100,50');
  });

  it('is a straight run when both ends are level', () => {
    expect(curve({ x: 4, y: 20 }, { x: 24, y: 20 })).toBe('M4,20C14,20 14,20 24,20');
  });
});
