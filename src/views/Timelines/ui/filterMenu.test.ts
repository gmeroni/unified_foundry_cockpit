// Column filter selection logic: an empty list is "no filter".

import { describe, expect, it } from 'vitest';
import { effectiveSelection, matchesQuery, selectAllState, toggleValue } from './filterMenu';

const all = ['a', 'b', 'c'];

describe('filterMenu', () => {
  it('shows every value ticked when there is no filter', () => {
    expect([...effectiveSelection(all, [])]).toEqual(all);
    expect(selectAllState(all, [])).toBe(true);
  });

  it('unticking one from "all" lists the rest', () => {
    expect(toggleValue(all, [], 'b')).toEqual(['a', 'c']);
    expect(selectAllState(all, ['a', 'c'])).toBe('mixed');
  });

  it('ticking the last one back returns to no filter', () => {
    expect(toggleValue(all, ['a', 'c'], 'b')).toEqual([]);
  });

  it('never ends on an empty selection that would hide every row', () => {
    expect(toggleValue(['a'], [], 'a')).toEqual([]);
    expect(toggleValue(all, ['a'], 'a')).toEqual([]);
  });

  it('keeps catalogue order when ticking up', () => {
    expect(toggleValue(all, ['c'], 'a')).toEqual(['a', 'c']);
  });

  it('matches values on their text', () => {
    expect(matchesQuery({ value: 'p1', text: 'Person A', count: 1 }, 'per')).toBe(true);
    expect(matchesQuery({ value: 'p1', text: 'Person A', count: 1 }, 'zz')).toBe(false);
    expect(matchesQuery({ value: 'p1', text: 'Person A', count: 1 }, ' ')).toBe(true);
  });
});
