import { describe, expect, it } from 'vitest';
import type { ColumnKey } from '@/features/timelines/state';
import { moveShown, orderedKeys, sameShown, setShown, shownKeys } from './columnOrder';

const KEYS: ColumnKey[] = ['owner', 'status', 'start', 'end', 'pct'];

describe('orderedKeys', () => {
  it('an empty order is catalogue order', () => {
    expect(orderedKeys(KEYS, [])).toEqual(KEYS);
  });

  it('follows the order, drops what is not offered or repeated, and appends what it misses', () => {
    expect(orderedKeys(KEYS, ['end', 'devops', 'owner', 'end'])).toEqual([
      'end',
      'owner',
      'status',
      'start',
      'pct',
    ]);
  });
});

describe('setShown', () => {
  it('a column switched on goes to the end of the shown ones; nothing else moves', () => {
    // The reported case: End on, then Owner on. Owner used to slide in front of End.
    let l = { hidden: [...KEYS], order: [] as ColumnKey[] };
    l = setShown(KEYS, l, 'end', true);
    l = setShown(KEYS, l, 'owner', true);
    l = setShown(KEYS, l, 'start', true);
    expect(shownKeys(KEYS, l)).toEqual(['end', 'owner', 'start']);
  });

  it('a column switched off leaves the rest in place; back on, it is last', () => {
    const l = { hidden: [] as ColumnKey[], order: [] as ColumnKey[] };
    const off = setShown(KEYS, l, 'status', false);
    expect(shownKeys(KEYS, off)).toEqual(['owner', 'start', 'end', 'pct']);
    expect(shownKeys(KEYS, setShown(KEYS, off, 'status', true))).toEqual([
      'owner',
      'start',
      'end',
      'pct',
      'status',
    ]);
  });

  it('writes the whole order, so the next read is exact', () => {
    const next = setShown(KEYS, { hidden: ['pct'], order: [] }, 'owner', false);
    expect(next.order).toEqual(['status', 'start', 'end', 'owner', 'pct']);
    expect(next.hidden.sort()).toEqual(['owner', 'pct']);
  });

  it('keeps hidden and order entries the surface does not offer', () => {
    const next = setShown(KEYS, { hidden: ['devops'], order: ['devops', 'end'] }, 'pct', false);
    expect(next.hidden).toContain('devops');
    expect(next.order.at(-1)).toBe('devops');
  });

  it('switching a shown column on (or a hidden one off) changes nothing visible', () => {
    const l = { hidden: ['pct'] as ColumnKey[], order: ['end'] as ColumnKey[] };
    expect(shownKeys(KEYS, setShown(KEYS, l, 'end', true))).toEqual(shownKeys(KEYS, l));
    expect(shownKeys(KEYS, setShown(KEYS, l, 'pct', false))).toEqual(shownKeys(KEYS, l));
  });
});

describe('moveShown', () => {
  const l = { hidden: ['status'] as ColumnKey[], order: [] as ColumnKey[] };

  it('moves among the shown columns, clamped at both ends', () => {
    expect(shownKeys(KEYS, moveShown(KEYS, l, 'pct', 0)!)).toEqual([
      'pct',
      'owner',
      'start',
      'end',
    ]);
    expect(shownKeys(KEYS, moveShown(KEYS, l, 'owner', 99)!)).toEqual([
      'start',
      'end',
      'pct',
      'owner',
    ]);
  });

  it('keeps hidden columns hidden and in their place', () => {
    const next = moveShown(KEYS, l, 'pct', 0)!;
    expect(next.hidden).toEqual(['status']);
    expect(next.order).toEqual(['pct', 'owner', 'start', 'end', 'status']);
  });

  it('is null for a hidden column or a move to where it already is', () => {
    expect(moveShown(KEYS, l, 'status', 0)).toBeNull();
    expect(moveShown(KEYS, l, 'owner', 0)).toBeNull();
    expect(moveShown(KEYS, l, 'owner', -3)).toBeNull();
  });
});

describe('sameShown', () => {
  it('compares the shown columns and their order, not the stored lists', () => {
    const a = { hidden: ['pct'] as ColumnKey[], order: [] as ColumnKey[] };
    expect(sameShown(KEYS, a, { hidden: ['pct'], order: ['owner', 'status', 'start'] })).toBe(true);
    expect(sameShown(KEYS, a, { hidden: ['pct'], order: ['status'] })).toBe(false);
  });
});
