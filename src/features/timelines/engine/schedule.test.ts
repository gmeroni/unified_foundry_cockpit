import { describe, expect, it } from 'vitest';
import { cascade } from './schedule';
import { buildTree } from './tree';
import { dep, leaf, row, wd } from './testkit';
import type { TlRow } from '@/domain/timelines';

const dates = (s: number, e: number) => ({ start: wd(s), end: wd(e) });

/** A 0-1, B 2-4, C 5-6 chained by FS; E 12-13 hangs off B with a gap. */
function chain(): TlRow[] {
  return [
    row({ id: 'G' }),
    leaf('A', 'G', 0, 1),
    leaf('B', 'G', 2, 4),
    leaf('C', 'G', 5, 6),
    leaf('E', 'G', 12, 13),
  ];
}
const chainDeps = [dep('A', 'B'), dep('B', 'C'), dep('B', 'E')];

describe('cascade: none', () => {
  it('returns no patches', () => {
    const r = cascade({
      tree: buildTree(chain()),
      deps: chainDeps,
      mode: 'none',
      changed: [{ id: 'A', ...dates(0, 3) }],
    });
    expect(r.patches).toEqual([]);
  });
});

describe('cascade: flexible', () => {
  it('pushes a violated successor by just enough, keeping its length, transitively', () => {
    const r = cascade({
      tree: buildTree(chain()),
      deps: chainDeps,
      mode: 'flexible',
      changed: [{ id: 'A', ...dates(0, 3) }],
    });
    // A ends wd(3): B must start wd(4); length 3 -> 4..6. C must start wd(7) -> 7..8.
    // E starts wd(12) >= wd(7): not violated, untouched.
    expect(r.patches).toEqual([
      { id: 'B', ...dates(4, 6) },
      { id: 'C', ...dates(7, 8) },
    ]);
  });

  it('moves nothing when no link is violated (a gap is not closed)', () => {
    const r = cascade({
      tree: buildTree(chain()),
      deps: chainDeps,
      mode: 'flexible',
      changed: [{ id: 'A', ...dates(0, 0) }],
    });
    expect(r.patches).toEqual([]);
  });

  it('keeps the working-day length across a weekend', () => {
    // B Wed..Fri (3 days) pushed to start Thursday: Thu, Fri, Mon.
    const r = cascade({
      tree: buildTree([leaf('A', null, 0, 2), leaf('B', null, 3, 5)]),
      deps: [dep('A', 'B')],
      mode: 'flexible',
      changed: [{ id: 'A', ...dates(0, 3) }],
    });
    expect(r.patches).toEqual([{ id: 'B', ...dates(4, 6) }]);
  });

  it('anchors the end for *F links and the start for *S links', () => {
    const rows = [leaf('P', null, 0, 4), leaf('S1', null, 0, 1), leaf('S2', null, 0, 2)];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('P', 'S1', 'FF', 2), dep('P', 'S2', 'SS', 3)],
      mode: 'flexible',
      changed: [{ id: 'P', ...dates(0, 4) }],
    });
    // FF+2: end >= wd(6); length 2 -> 5..6. SS+3: start >= wd(3); length 3 -> 3..5.
    expect(r.patches).toEqual([
      { id: 'S1', ...dates(5, 6) },
      { id: 'S2', ...dates(3, 5) },
    ]);
  });

  it('satisfies several predecessors with the strictest', () => {
    const rows = [leaf('P1', null, 0, 1), leaf('P2', null, 0, 5), leaf('S', null, 2, 3)];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('P1', 'S'), dep('P2', 'S')],
      mode: 'flexible',
      changed: [{ id: 'P1', ...dates(0, 1) }],
    });
    expect(r.patches).toEqual([{ id: 'S', ...dates(6, 7) }]);
  });

  it('a board of undated linked rows (a duplicate with dates cleared) gives no patches', () => {
    const rows = [leaf('A', null, null, null), leaf('B', null, null, null)];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('A', 'B')],
      mode: 'flexible',
      changed: [],
    });
    expect(r.patches).toEqual([]);
  });

  it('never patches changed rows, undated rows or containers', () => {
    const rows = [
      leaf('A', null, 0, 1),
      leaf('U', null, null, null),
      leaf('H', null, 2, null),
      row({ id: 'P' }),
      leaf('P1', 'P', 2, 3),
      leaf('X', null, 2, 3),
    ];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('A', 'U'), dep('A', 'H'), dep('A', 'P'), dep('A', 'X')],
      mode: 'flexible',
      changed: [
        { id: 'A', ...dates(0, 8) },
        { id: 'X', ...dates(2, 3) }, // also changed: left exactly as given
      ],
    });
    expect(r.patches).toEqual([]);
  });

  it('reads a container predecessor as its derived dates', () => {
    const rows = [
      row({ id: 'P' }),
      leaf('P1', 'P', 0, 1),
      leaf('P2', 'P', 2, 3),
      leaf('Z', null, 4, 5),
    ];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('P', 'Z')],
      mode: 'flexible',
      changed: [{ id: 'P2', ...dates(2, 6) }],
    });
    // P now ends wd(6): Z must start wd(7), length 2.
    expect(r.patches).toEqual([{ id: 'Z', ...dates(7, 8) }]);
  });

  it('orders a leaf before the container above it (chain through a container)', () => {
    const rows = [
      leaf('A', null, 0, 1),
      row({ id: 'P' }),
      leaf('P1', 'P', 2, 3),
      leaf('Z', null, 4, 5),
    ];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('A', 'P1'), dep('P', 'Z')],
      mode: 'flexible',
      changed: [{ id: 'A', ...dates(0, 4) }],
    });
    // P1 -> 5..6 (length 2); P ends 6, Z -> 7..8.
    expect(r.patches).toEqual([
      { id: 'P1', ...dates(5, 6) },
      { id: 'Z', ...dates(7, 8) },
    ]);
  });

  it('terminates on a loop', () => {
    const rows = [leaf('A', null, 0, 1), leaf('B', null, 2, 3)];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('A', 'B'), dep('B', 'A')],
      mode: 'flexible',
      changed: [{ id: 'A', ...dates(0, 5) }],
    });
    expect(r.patches.length).toBeLessThanOrEqual(1);
  });

  it('ignores links to rows that do not exist', () => {
    const r = cascade({
      tree: buildTree([leaf('A', null, 0, 1)]),
      deps: [dep('A', 'ghost')],
      mode: 'flexible',
      changed: [{ id: 'A', ...dates(0, 3) }],
    });
    expect(r.patches).toEqual([]);
  });
});

describe('cascade: strict', () => {
  it('shifts every transitive successor by the same working-day delta, keeping spacing', () => {
    const r = cascade({
      tree: buildTree(chain()),
      deps: chainDeps,
      mode: 'strict',
      changed: [{ id: 'A', ...dates(0, 3) }], // end +2
    });
    expect(r.patches).toEqual([
      { id: 'B', ...dates(4, 6) },
      { id: 'C', ...dates(7, 8) },
      { id: 'E', ...dates(14, 15) }, // the gap is kept
    ]);
  });

  it('moves a chain back by a negative delta', () => {
    const r = cascade({
      tree: buildTree(chain()),
      deps: chainDeps,
      mode: 'strict',
      changed: [{ id: 'A', ...dates(0, 0) }], // end -1
    });
    expect(r.patches).toEqual([
      { id: 'B', ...dates(1, 3) },
      { id: 'C', ...dates(4, 5) },
      { id: 'E', ...dates(11, 12) },
    ]);
  });

  it('drives *S links by the start delta and *F links by the end delta', () => {
    const rows = [leaf('P', null, 0, 4), leaf('S', null, 1, 2), leaf('F', null, 5, 6)];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('P', 'S', 'SS', 1), dep('P', 'F', 'FF', 0)],
      mode: 'strict',
      changed: [{ id: 'P', ...dates(1, 4) }], // start +1, end unchanged
    });
    expect(r.patches).toEqual([{ id: 'S', ...dates(2, 3) }]);
  });

  it('takes the largest forward delta when several predecessors moved', () => {
    const rows = [leaf('P1', null, 0, 1), leaf('P2', null, 0, 1), leaf('S', null, 3, 4)];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('P1', 'S'), dep('P2', 'S')],
      mode: 'strict',
      changed: [
        { id: 'P1', ...dates(0, 2) },
        { id: 'P2', ...dates(0, 4) },
      ],
    });
    expect(r.patches).toEqual([{ id: 'S', ...dates(6, 7) }]);
  });

  it('leaves successors alone when the predecessor did not move, and skips undated rows', () => {
    const rows = [leaf('A', null, 0, 1), leaf('B', null, 4, 5), leaf('U', null, null, 3)];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('A', 'B'), dep('A', 'U')],
      mode: 'strict',
      changed: [{ id: 'A', ...dates(0, 1) }],
    });
    expect(r.patches).toEqual([]);
    const r2 = cascade({
      tree: buildTree(rows),
      deps: [dep('A', 'B'), dep('A', 'U')],
      mode: 'strict',
      changed: [{ id: 'A', ...dates(0, 3) }],
    });
    expect(r2.patches).toEqual([{ id: 'B', ...dates(6, 7) }]);
  });

  it('never moves containers, and reads a container predecessor delta from its leaves', () => {
    const rows = [
      row({ id: 'P' }),
      leaf('P1', 'P', 0, 1),
      leaf('P2', 'P', 2, 3),
      leaf('Z', null, 6, 7),
      row({ id: 'Q' }),
      leaf('Q1', 'Q', 8, 9),
    ];
    const r = cascade({
      tree: buildTree(rows),
      deps: [dep('P', 'Z'), dep('Z', 'Q')],
      mode: 'strict',
      changed: [{ id: 'P2', ...dates(2, 5) }], // P end +2
    });
    expect(r.patches).toEqual([{ id: 'Z', ...dates(8, 9) }]);
  });
});
