// In-app find: folding, which fields match, board order (collapsed groups and
// sort included), stepping with wrap, collapsed-ancestor lookup, and the cost of
// a keystroke over 1,000 rows.

import { describe, expect, it } from 'vitest';
import type { TlRow } from '@/domain/timelines';
import { buildTree, deriveAll } from '@/features/timelines/engine';
import { leaf, person, row, wd } from '@/features/timelines/engine/testkit';
import {
  buildFindIndex,
  collapsedAncestors,
  findMatches,
  findSegments,
  firstFrom,
  fold,
  stepMatch,
} from './findModel';
import { boardRows } from './rowModel';
import type { RowModelInput } from './rowModel';

const TODAY = wd(10);

function rows(): TlRow[] {
  return [
    row({ id: 'g1', level: 1, num: 1, position: 1000, name: 'Discovery' }),
    row({ id: 'm1', level: 2, parentId: 'g1', num: 2, position: 1000, name: 'Workshops' }),
    leaf('a', 'm1', 0, 2, { num: 3, position: 1000, name: 'Café audit', ownerId: 'p1' }),
    leaf('b', 'm1', 3, 6, { num: 4, position: 2000, name: 'Plan', tags: ['Finance'], adoId: 4821 }),
    row({ id: 'g2', level: 1, num: 5, position: 2000, name: 'Build' }),
    leaf('c', 'g2', 0, 3, { num: 6, position: 1000, name: 'Café menu', status: 'done', pct: 100 }),
  ];
}

function input(over: Partial<RowModelInput> = {}): RowModelInput {
  const tree = buildTree(rows());
  return {
    tree,
    derived: deriveAll(tree, TODAY),
    people: new Map([['p1', person('p1', 'Zoë Martin')]]),
    today: TODAY,
    workingDays: 31,
    filter: {},
    collapsed: new Set(),
    sort: null,
    canEdit: true,
    ...over,
  };
}

function index(over: Partial<RowModelInput> = {}) {
  const i = input(over);
  return buildFindIndex(boardRows(i), i.people);
}

describe('fold', () => {
  it('ignores case and diacritics', () => {
    expect(fold('Zoë CAFÉ')).toBe('zoe cafe');
  });
});

describe('findMatches', () => {
  it('matches the name, ignoring case and accents', () => {
    expect(findMatches(index(), 'CAFE')).toEqual(['a', 'c']);
  });

  it('matches owner names, tags, the DevOps id, the row number and the status label', () => {
    const ix = index();
    expect(findMatches(ix, 'zoe')).toEqual(['a']);
    expect(findMatches(ix, 'financ')).toEqual(['b']);
    expect(findMatches(ix, '4821')).toEqual(['b']);
    expect(findMatches(ix, '#6')).toEqual(['c']);
    expect(findMatches(ix, 'complet')).toEqual(['g2', 'c']);
  });

  it('does not match across two fields', () => {
    expect(findMatches(index(), 'planfinance')).toEqual([]);
  });

  it('matches nothing for a blank query', () => {
    expect(findMatches(index(), '   ')).toEqual([]);
  });
});

describe('board order', () => {
  it('walks depth-first, including rows inside collapsed groups', () => {
    const i = input({ collapsed: new Set(['g1', 'm1']) });
    expect(boardRows(i).map((r) => r.row.id)).toEqual(['g1', 'm1', 'a', 'b', 'g2', 'c']);
    expect(findMatches(buildFindIndex(boardRows(i), i.people), 'cafe')).toEqual(['a', 'c']);
  });

  it('follows the table sort among siblings', () => {
    const i = input({ sort: { column: 'name', direction: 'desc' } });
    expect(boardRows(i).map((r) => r.row.id)).toEqual(['g1', 'm1', 'b', 'a', 'g2', 'c']);
  });

  it('leaves out rows the filter hides', () => {
    const i = input({ filter: { text: 'menu' } });
    expect(boardRows(i).map((r) => r.row.id)).toEqual(['g2', 'c']);
  });
});

describe('collapsedAncestors', () => {
  it('lists the collapsed groups that hide a row, nearest first', () => {
    const { tree } = input();
    expect(collapsedAncestors('a', tree.byId, new Set(['g1', 'm1']))).toEqual(['m1', 'g1']);
    expect(collapsedAncestors('a', tree.byId, new Set(['g2']))).toEqual([]);
  });
});

describe('stepMatch', () => {
  it('wraps at both ends', () => {
    expect(stepMatch(2, 3, 1)).toBe(0);
    expect(stepMatch(0, 3, -1)).toBe(2);
    expect(stepMatch(1, 3, 1)).toBe(2);
  });

  it('starts at the first or last from no current match', () => {
    expect(stepMatch(-1, 3, 1)).toBe(0);
    expect(stepMatch(-1, 3, -1)).toBe(2);
    expect(stepMatch(-1, 0, 1)).toBe(-1);
  });
});

describe('firstFrom', () => {
  it('keeps the view at the first match at or after the current row', () => {
    const ix = index();
    const m = findMatches(ix, 'cafe');
    expect(firstFrom(ix, m, null)).toBe(0);
    expect(firstFrom(ix, m, 'b')).toBe(1);
    expect(firstFrom(ix, m, 'c')).toBe(1);
  });
});

describe('findSegments', () => {
  it('marks accent-insensitive matches in the original text', () => {
    expect(findSegments('Café audit', 'cafe')).toEqual([
      { text: 'Café', hit: true },
      { text: ' audit', hit: false },
    ]);
  });

  it('returns the text whole without a match', () => {
    expect(findSegments('Plan', 'zzz')).toEqual([{ text: 'Plan', hit: false }]);
  });
});

describe('cost', () => {
  it('matches 1,000 rows in well under a frame', () => {
    const all: TlRow[] = [row({ id: 'g', level: 1, num: 1, position: 1000, name: 'Group' })];
    for (let i = 0; i < 1000; i += 1) {
      all.push(
        leaf(`r${i}`, 'g', 0, 3, {
          num: i + 2,
          position: (i + 1) * 1000,
          name: `Task ${i} café delivery`,
          tags: ['alpha', 'beta'],
          adoId: 9000 + i,
        }),
      );
    }
    const tree = buildTree(all);
    const people = new Map([['p1', person('p1', 'Zoë Martin')]]);
    const t0 = performance.now();
    const ix = buildFindIndex(
      boardRows({
        tree,
        derived: deriveAll(tree, TODAY),
        people,
        today: TODAY,
        workingDays: 31,
        filter: {},
        collapsed: new Set(),
        sort: null,
        canEdit: true,
      }),
      people,
    );
    const build = performance.now() - t0;
    const t1 = performance.now();
    let n = 0;
    for (let k = 0; k < 20; k += 1)
      n += findMatches(ix, 'cafe del' + 'ivery'.slice(0, k % 6)).length;
    const perKey = (performance.now() - t1) / 20;
    console.log(
      `find: index of 1001 rows ${build.toFixed(1)} ms, one keystroke ${perKey.toFixed(3)} ms`,
    );
    expect(n).toBeGreaterThan(0);
    expect(perKey).toBeLessThan(4);
  });
});
