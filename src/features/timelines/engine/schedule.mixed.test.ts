// cascade() on boards whose links differ in strictness: each link says for
// itself whether its successor keeps the gap (strict) or moves only when the
// link breaks (flexible). See the header of schedule.ts.

import { describe, expect, it } from 'vitest';
import { effectiveStrictness } from './deps';
import { cascade } from './schedule';
import { dep, leaf, row, wd } from './testkit';
import { buildTree } from './tree';

const dates = (s: number, e: number) => ({ start: wd(s), end: wd(e) });
const strict = (p: string, s: string) => dep(p, s, 'FS', 0, 'strict');
const flexible = (p: string, s: string) => dep(p, s, 'FS', 0, 'flexible');

describe('effectiveStrictness', () => {
  it('is none on a record-only board whatever the link says', () => {
    expect(effectiveStrictness({ strictness: 'strict' }, 'none')).toBe('none');
    expect(effectiveStrictness({ strictness: null }, 'none')).toBe('none');
  });
  it('is the link own value, else the board default', () => {
    expect(effectiveStrictness({ strictness: 'strict' }, 'flexible')).toBe('strict');
    expect(effectiveStrictness({ strictness: 'flexible' }, 'strict')).toBe('flexible');
    expect(effectiveStrictness({ strictness: null }, 'strict')).toBe('strict');
    expect(effectiveStrictness({ strictness: null }, 'flexible')).toBe('flexible');
  });
});

describe('cascade: mixed strictness', () => {
  it('(a) strict then flexible: B keeps its gap, C moves only if violated', () => {
    const rows = (cStart: number, cEnd: number) => [
      row({ id: 'G' }),
      leaf('A', 'G', 0, 1),
      leaf('B', 'G', 2, 4),
      leaf('C', 'G', cStart, cEnd),
    ];
    const deps = [strict('A', 'B'), flexible('B', 'C')];
    const changed = [{ id: 'A', ...dates(3, 4) }];

    // B +3 -> 5..7; C starts wd(5) < wd(8): pushed to 8..9.
    expect(
      cascade({ tree: buildTree(rows(5, 6)), deps, mode: 'flexible', changed }).patches,
    ).toEqual([
      { id: 'B', ...dates(5, 7) },
      { id: 'C', ...dates(8, 9) },
    ]);
    // C far enough out: only B moves.
    expect(
      cascade({ tree: buildTree(rows(12, 13)), deps, mode: 'flexible', changed }).patches,
    ).toEqual([{ id: 'B', ...dates(5, 7) }]);
  });

  it('(b) flexible then strict: slack absorbs the move, a thin slack passes it on', () => {
    const rows = (bStart: number) => [
      row({ id: 'G' }),
      leaf('A', 'G', 0, 1),
      leaf('B', 'G', bStart, bStart + 1),
      leaf('C', 'G', bStart + 3, bStart + 4),
    ];
    const deps = [flexible('A', 'B'), strict('B', 'C')];
    const changed = [{ id: 'A', ...dates(3, 4) }];

    // Slack 5: B starts wd(7), its limit becomes wd(5). Nothing moves.
    expect(cascade({ tree: buildTree(rows(7)), deps, mode: 'strict', changed }).patches).toEqual(
      [],
    );
    // Slack 1: B starts wd(3), pushed to wd(5) (+2); C (wd 6..7) follows by +2.
    expect(cascade({ tree: buildTree(rows(3)), deps, mode: 'strict', changed }).patches).toEqual([
      { id: 'B', ...dates(5, 6) },
      { id: 'C', ...dates(8, 9) },
    ]);
  });

  it('(c) diamond: strict pulls C earlier, flexible holds it at the minimum valid date', () => {
    const rows = (bEnd: number) => [
      row({ id: 'G' }),
      leaf('A', 'G', 4, 5),
      leaf('B', 'G', 0, bEnd),
      leaf('C', 'G', 6, 7),
    ];
    const deps = [strict('A', 'C'), flexible('B', 'C')];
    const changed = [{ id: 'A', ...dates(2, 3) }];

    // B ends wd(1): C may start wd(2); strict -2 gives 4..5, valid.
    expect(cascade({ tree: buildTree(rows(1)), deps, mode: 'flexible', changed }).patches).toEqual([
      { id: 'C', ...dates(4, 5) },
    ]);
    // B ends wd(4): C may not start before wd(5); -2 gives 4..5, pushed to 5..6.
    expect(cascade({ tree: buildTree(rows(4)), deps, mode: 'flexible', changed }).patches).toEqual([
      { id: 'C', ...dates(5, 6) },
    ]);
  });

  it('(d) a record-only board moves nothing, even with explicit strict links', () => {
    const rows = [row({ id: 'G' }), leaf('A', 'G', 0, 1), leaf('B', 'G', 2, 4)];
    expect(
      cascade({
        tree: buildTree(rows),
        deps: [strict('A', 'B')],
        mode: 'none',
        changed: [{ id: 'A', ...dates(3, 4) }],
      }).patches,
    ).toEqual([]);
  });

  it('a link that follows the board takes the board default, next to an explicit one', () => {
    const rows = [
      row({ id: 'G' }),
      leaf('A', 'G', 0, 1),
      leaf('B', 'G', 5, 6),
      leaf('C', 'G', 5, 6),
    ];
    const deps = [dep('A', 'B'), flexible('A', 'C')];
    const changed = [{ id: 'A', ...dates(2, 3) }];
    // Board strict: B (null) follows A by +2; C (flexible) is not violated.
    expect(cascade({ tree: buildTree(rows), deps, mode: 'strict', changed }).patches).toEqual([
      { id: 'B', ...dates(7, 8) },
    ]);
  });
});
