// The presence model: initials, the four-chip overflow and the row lookup.

import { describe, expect, it } from 'vitest';
import { initialsOf, onTaskLabel, presenceByRow, presenceChips } from './presence';

const p = (name: string, rowIds: string[] = []) => ({ name, rowIds });

describe('initialsOf', () => {
  it('takes the first and last word, upper-cased', () => {
    expect(initialsOf('Bob Ray')).toBe('BR');
    expect(initialsOf('ann marie lee')).toBe('AL');
    expect(initialsOf('Cher')).toBe('CH');
    expect(initialsOf('  ')).toBe('?');
  });
});

describe('presenceChips', () => {
  it('is empty with no label when nobody else is here', () => {
    expect(presenceChips([])).toEqual({ shown: [], more: 0, moreNames: [], label: '' });
  });

  it('shows four people as chips', () => {
    const four = ['Ann Lee', 'Bob Ray', 'Cat Doe', 'Dan Fox'].map((n) => p(n));
    const out = presenceChips(four);
    expect(out.shown.map((c) => c.initials)).toEqual(['AL', 'BR', 'CD', 'DF']);
    expect(out.more).toBe(0);
  });

  it('shows four and "+n" past four, naming the rest', () => {
    const six = ['Ann Lee', 'Bob Ray', 'Cat Doe', 'Dan Fox', 'Eve Kim', 'Fay Orr'].map((n) => p(n));
    const out = presenceChips(six);
    expect(out.shown).toHaveLength(4);
    expect(out.more).toBe(2);
    expect(out.moreNames).toEqual(['Eve Kim', 'Fay Orr']);
    expect(out.label).toBe(
      'Also on this plan: Ann Lee, Bob Ray, Cat Doe, Dan Fox, Eve Kim, Fay Orr',
    );
  });
});

describe('presenceByRow', () => {
  it('maps each selected task to the people on it', () => {
    const map = presenceByRow([p('Bob Ray', ['row-1', 'row-2']), p('Cat Doe', ['row-1'])]);
    expect(map.get('row-1')).toEqual([
      { initials: 'BR', name: 'Bob Ray' },
      { initials: 'CD', name: 'Cat Doe' },
    ]);
    expect(map.get('row-2')).toEqual([{ initials: 'BR', name: 'Bob Ray' }]);
    expect(map.has('row-3')).toBe(false);
  });

  it('labels the badge for one person and for several', () => {
    expect(onTaskLabel([{ initials: 'BR', name: 'Bob Ray' }])).toBe('Bob Ray is on this task');
    expect(
      onTaskLabel([
        { initials: 'BR', name: 'Bob Ray' },
        { initials: 'CD', name: 'Cat Doe' },
        { initials: 'DF', name: 'Dan Fox' },
      ]),
    ).toBe('Bob Ray, Cat Doe and Dan Fox are on this task');
  });
});
