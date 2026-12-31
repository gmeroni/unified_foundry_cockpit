// The field-rule matrix and the dependency cascade, driven through the real
// builders (ops.ts) and the real engine. Pure: no store, no network.

import { describe, expect, it } from 'vitest';
import type { TlBoardOp, TlRow } from '@/domain/timelines';
import { buildTree } from '@/features/timelines/engine';
import {
  buildAddDependency,
  buildAddTags,
  buildAddRow,
  buildBulkSet,
  buildDeleteRows,
  buildDuplicateRows,
  buildIndent,
  buildMoveDown,
  buildMoveUp,
  buildOutdent,
  buildPaste,
  buildSetDates,
  buildUpdateDependency,
  buildShiftDates,
  buildUpdateField,
  collectClip,
  REFUSAL,
} from './ops';
import type { BuildResult, Built } from './ops';
import { ctxFor, dep, leaf, row, wd } from './testkit';

function ok(r: BuildResult): Built {
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  return r;
}
function reason(r: BuildResult): string {
  if (r.ok) throw new Error('expected a refusal');
  return r.reason;
}
const updates = (b: Built): Extract<TlBoardOp, { kind: 'row.update' }>[] =>
  b.ops.filter((o): o is Extract<TlBoardOp, { kind: 'row.update' }> => o.kind === 'row.update');
const rowOf = (b: Built, id: string): TlRow => b.state.rows.get(id) as TlRow;

/** A group with two leaves; the leaf `a` runs wd(0)..wd(2), `b` wd(3)..wd(4). */
function board() {
  const g = row({ id: 'g', level: 1, num: 1, position: 1000 });
  const a = leaf('a', 'g', 0, 2, { num: 2, position: 1000, status: 'in-progress', pct: 50 });
  const b = leaf('b', 'g', 3, 4, { num: 3, position: 2000 });
  return [g, a, b];
}

describe('field rules', () => {
  it('pct 100 sets Completed', () => {
    const b = ok(buildUpdateField(ctxFor(board()), 'a', 'pct', 100));
    expect(rowOf(b, 'a')).toMatchObject({ pct: 100, status: 'done' });
  });

  it('status To start sets 0%', () => {
    const b = ok(buildUpdateField(ctxFor(board()), 'a', 'status', 'not-started'));
    expect(rowOf(b, 'a')).toMatchObject({ pct: 0, status: 'not-started' });
  });

  it('pct 0 leaves the status alone (imported In progress, 0% survives)', () => {
    const b = ok(buildUpdateField(ctxFor(board()), 'a', 'pct', 0));
    expect(rowOf(b, 'a')).toMatchObject({ pct: 0, status: 'in-progress' });
  });

  it('does not force Completed back when % drops', () => {
    const rows = board();
    rows[1] = { ...rows[1], status: 'done', pct: 100 };
    const b = ok(buildUpdateField(ctxFor(rows), 'a', 'pct', 40));
    expect(rowOf(b, 'a')).toMatchObject({ pct: 40, status: 'done' });
  });

  it('refuses % that is not a whole multiple of 5 in 0..100', () => {
    for (const v of [33, 105, -5, 2.5]) {
      expect(reason(buildUpdateField(ctxFor(board()), 'a', 'pct', v))).toBe(REFUSAL.pct);
    }
  });

  it('moving the start past the end shifts the end, keeping the working-day duration', () => {
    const b = ok(buildUpdateField(ctxFor(board()), 'a', 'start', wd(5)));
    expect(rowOf(b, 'a')).toMatchObject({ start: wd(5), end: wd(7) });
  });

  it('keeps the duration across a weekend when shifting', () => {
    // a is 3 working days; start Thu wd(3) is not past end wd(2)? it is: end shifts to wd(5).
    const b = ok(buildUpdateField(ctxFor(board()), 'a', 'start', wd(3)));
    expect(rowOf(b, 'a')).toMatchObject({ start: wd(3), end: wd(5) });
  });

  it('refuses a weekend date with the planning tool sentence', () => {
    const sat = '2026-03-07';
    expect(reason(buildUpdateField(ctxFor(board()), 'a', 'start', sat))).toBe(
      'Saturdays and Sundays cannot be selected',
    );
    expect(reason(buildUpdateField(ctxFor(board()), 'a', 'end', '2026-03-08'))).toBe(
      'Saturdays and Sundays cannot be selected',
    );
  });

  it('refuses an end before the start and an impossible date', () => {
    expect(reason(buildUpdateField(ctxFor(board()), 'a', 'end', wd(-1)))).toBe(
      REFUSAL.endBeforeStart,
    );
    expect(reason(buildUpdateField(ctxFor(board()), 'a', 'end', '2026-02-30'))).toBe(
      REFUSAL.badDate,
    );
  });

  it('allows clearing a date', () => {
    const b = ok(buildUpdateField(ctxFor(board()), 'a', 'end', null));
    expect(rowOf(b, 'a').end).toBeNull();
  });

  it('refuses date, % and status edits on a container', () => {
    const c = ctxFor(board());
    expect(reason(buildUpdateField(c, 'g', 'start', wd(1)))).toBe(REFUSAL.container);
    expect(reason(buildUpdateField(c, 'g', 'pct', 50))).toBe(REFUSAL.container);
    expect(reason(buildUpdateField(c, 'g', 'status', 'done'))).toBe(REFUSAL.container);
  });

  it('lets a container take a status override', () => {
    const b = ok(buildUpdateField(ctxFor(board()), 'g', 'statusOverride', 'on-hold'));
    expect(rowOf(b, 'g').statusOverride).toBe('on-hold');
  });

  it('effort only on levels 2 and 3, and only on the scale', () => {
    const rows = [row({ id: 'g1', level: 1 }), row({ id: 'x', level: 1 })];
    expect(reason(buildUpdateField(ctxFor(rows), 'x', 'effortTenths', 10))).toBe(
      REFUSAL.effortLevel,
    );
    const c = ctxFor(board());
    expect(reason(buildUpdateField(c, 'a', 'effortTenths', 7))).toBe(REFUSAL.effortScale);
    expect(reason(buildUpdateField(c, 'a', 'effortTenths', 310))).toBe(REFUSAL.effortScale);
    expect(rowOf(ok(buildUpdateField(c, 'a', 'effortTenths', 5)), 'a').effortTenths).toBe(5);
    expect(rowOf(ok(buildUpdateField(c, 'a', 'effortTenths', 0)), 'a').effortTenths).toBe(0);
    expect(rowOf(ok(buildUpdateField(c, 'a', 'effortTenths', null)), 'a').effortTenths).toBeNull();
  });

  it('milestone is leaf-only and collapses a range on its first date edit', () => {
    const c = ctxFor(board());
    expect(reason(buildUpdateField(c, 'g', 'milestone', true))).toBe(REFUSAL.milestone);
    const rows = board();
    rows[1] = { ...rows[1], milestone: true };
    const b = ok(buildUpdateField(ctxFor(rows), 'a', 'end', wd(1)));
    expect(rowOf(b, 'a')).toMatchObject({ start: wd(1), end: wd(1) });
  });

  it('keeps ADO ids unique on the board', () => {
    const rows = board();
    rows[2] = { ...rows[2], adoId: 4711 };
    expect(reason(buildUpdateField(ctxFor(rows), 'a', 'adoId', 4711))).toContain('#3');
    expect(rowOf(ok(buildUpdateField(ctxFor(rows), 'a', 'adoId', 4712)), 'a').adoId).toBe(4712);
  });

  it('normalises tags (trim, drop blanks, case-insensitive de-dup)', () => {
    const b = ok(buildUpdateField(ctxFor(board()), 'a', 'tags', [' Quay ', 'quay', '', 'Dock']));
    expect(rowOf(b, 'a').tags).toEqual(['Quay', 'Dock']);
  });

  it('refuses a blank name and an unknown row', () => {
    expect(reason(buildUpdateField(ctxFor(board()), 'a', 'name', '  '))).toBe(REFUSAL.name);
    expect(reason(buildUpdateField(ctxFor(board()), 'zz', 'name', 'x'))).toBe(REFUSAL.gone);
  });

  it('emits no ops when nothing changes', () => {
    const b = ok(buildUpdateField(ctxFor(board()), 'a', 'name', 'a'));
    expect(b.ops).toHaveLength(0);
  });

  it('bulk set skips rows that refuse a field and reports when none take it', () => {
    const c = ctxFor(board());
    const b = ok(buildBulkSet(c, ['g', 'a', 'b'], { status: 'on-hold' }));
    expect(
      updates(b)
        .map((o) => o.id)
        .sort(),
    ).toEqual(['a', 'b']);
    expect(reason(buildBulkSet(c, ['g'], { status: 'on-hold' }))).toBe(REFUSAL.container);
  });
});

describe('dependency cascade through the builders', () => {
  const chain = () => [leaf('A', null, 0, 2), leaf('B', null, 3, 5), leaf('C', null, 6, 7)];
  const links = () => [dep('A', 'B'), dep('B', 'C')];

  it('flexible: pushes only successors the edit leaves violated, transitively', () => {
    const c = ctxFor(chain(), links(), { dependencyMode: 'flexible' });
    const b = ok(buildUpdateField(c, 'A', 'end', wd(5)));
    expect(b.cascadeMoved).toBe(2);
    expect(rowOf(b, 'B')).toMatchObject({ start: wd(6), end: wd(8) });
    expect(rowOf(b, 'C')).toMatchObject({ start: wd(9), end: wd(10) });
  });

  it('flexible: an edit that keeps the links satisfied moves nothing', () => {
    const c = ctxFor(chain(), links(), { dependencyMode: 'flexible' });
    const b = ok(buildUpdateField(c, 'A', 'end', wd(1)));
    expect(b.cascadeMoved).toBe(0);
  });

  it('strict: successors keep their spacing and move by the same delta', () => {
    const c = ctxFor(chain(), links(), { dependencyMode: 'strict' });
    const b = ok(buildSetDates(c, 'A', wd(1), wd(3)));
    expect(b.cascadeMoved).toBe(2);
    expect(rowOf(b, 'B')).toMatchObject({ start: wd(4), end: wd(6) });
    expect(rowOf(b, 'C')).toMatchObject({ start: wd(7), end: wd(8) });
  });

  it('strict: moving earlier pulls the chain back', () => {
    const c = ctxFor([leaf('A', null, 2, 3), leaf('B', null, 4, 5)], [dep('A', 'B')], {
      dependencyMode: 'strict',
    });
    const b = ok(buildSetDates(c, 'A', wd(0), wd(1)));
    expect(rowOf(b, 'B')).toMatchObject({ start: wd(2), end: wd(3) });
  });

  it('none: flags, never moves', () => {
    const c = ctxFor(chain(), links(), { dependencyMode: 'none' });
    const b = ok(buildUpdateField(c, 'A', 'end', wd(5)));
    expect(b.cascadeMoved).toBe(0);
    expect(rowOf(b, 'B').start).toBe(wd(3));
  });

  it('puts the cascade in the same batch as the edit, and its inverse undoes both', () => {
    const c = ctxFor(chain(), links());
    const b = ok(buildUpdateField(c, 'A', 'end', wd(5)));
    expect(updates(b).map((o) => o.id)).toEqual(['A', 'B', 'C']);
    // Applying the inverse to the result restores every date.
    expect(b.inverse).toHaveLength(3);
    const inv = b.inverse.filter((o) => o.kind === 'row.update');
    expect(inv.map((o) => (o as { id: string }).id)).toEqual(['C', 'B', 'A']);
  });

  it('a bar drag cascades once for all moved rows (shift by working days)', () => {
    const c = ctxFor(chain(), links(), { dependencyMode: 'strict' });
    const b = ok(buildShiftDates(c, ['A'], 2));
    expect(rowOf(b, 'A')).toMatchObject({ start: wd(2), end: wd(4) });
    expect(rowOf(b, 'B').start).toBe(wd(5));
    expect(b.cascadeMoved).toBe(2);
  });

  it('shift refuses when nothing is dated', () => {
    const c = ctxFor([leaf('X', null, null, null)]);
    expect(reason(buildShiftDates(c, ['X'], 1))).toContain('no dated rows');
  });

  it('setDates refuses weekends, reversed ranges and containers', () => {
    const c = ctxFor(board());
    expect(reason(buildSetDates(c, 'a', '2026-03-07', null))).toBe(REFUSAL.weekend);
    expect(reason(buildSetDates(c, 'a', wd(3), wd(1)))).toBe(REFUSAL.endBeforeStart);
    expect(reason(buildSetDates(c, 'g', wd(1), wd(2)))).toBe(REFUSAL.container);
  });
});

describe('rows and structure', () => {
  it('addRow takes the lowest free num and a client id', () => {
    const rows = [
      row({ id: 'g', level: 1, num: 1 }),
      leaf('a', 'g', 0, 1, { num: 2 }),
      leaf('b', 'g', 2, 3, { num: 4 }),
    ];
    const b = ok(buildAddRow(ctxFor(rows), { parentId: 'g', level: 2, name: 'Pier survey' }));
    const create = b.ops.find((o) => o.kind === 'row.create');
    expect(create).toMatchObject({
      row: { id: 'n1', num: 3, name: 'Pier survey', parentId: 'g', level: 2 },
    });
    expect(b.createdIds).toEqual(['n1']);
  });

  it('addRow positions: first, after a sibling, last', () => {
    const c = ctxFor(board());
    const pos = (afterId?: string | null): number => {
      const b = ok(buildAddRow(c, { parentId: 'g', level: 2, afterId }));
      return rowOf(b, b.createdIds[0]).position;
    };
    expect(pos(null)).toBeLessThan(1000);
    expect(pos('a')).toBeGreaterThan(1000);
    expect(pos('a')).toBeLessThan(2000);
    expect(pos()).toBeGreaterThan(2000);
  });

  it('addRow renumbers siblings when no gap is left', () => {
    const rows = [
      row({ id: 'g', level: 1, num: 1 }),
      leaf('a', 'g', 0, 1, { num: 2, position: 10 }),
      leaf('b', 'g', 2, 3, { num: 3, position: 11 }),
    ];
    const b = ok(buildAddRow(ctxFor(rows), { parentId: 'g', level: 2, afterId: 'a' }));
    expect(b.ops.some((o) => o.kind === 'row.move')).toBe(true);
    const sorted = ['a', 'n1', 'b'].map((id) => rowOf(b, id).position);
    expect(sorted).toEqual([...sorted].sort((x, y) => x - y));
  });

  it('enforces depth 3 on add, indent and move', () => {
    const rows = [
      row({ id: 'g', level: 1, num: 1, position: 1000 }),
      leaf('a', 'g', 0, 1, { num: 2 }),
      leaf('s', 'a', 0, 1, { num: 3, level: 3 }),
      row({ id: 'g2', level: 1, num: 4, position: 2000 }),
    ];
    const c = ctxFor(rows);
    expect(reason(buildAddRow(c, { parentId: 's', level: 4 as never }))).toBe(REFUSAL.depth);
    expect(buildAddRow(c, { parentId: 'a', level: 3 }).ok).toBe(true);
    // g2 -> under g would make g2 level 2 (fine, it has no children).
    expect(buildIndent(c, 'g2').ok).toBe(true);
    // g (height 2) under nothing above it: refused for a different reason.
    expect(reason(buildIndent(c, 'g'))).toContain('no row above');
  });

  it('refuses to indent a subtree that would pass level 3', () => {
    const rows = [
      row({ id: 'g1', level: 1, num: 1, position: 1000 }),
      row({ id: 'g2', level: 1, num: 2, position: 2000 }),
      leaf('a', 'g2', 0, 1, { num: 3 }),
      leaf('s', 'a', 0, 1, { num: 4, level: 3 }),
    ];
    expect(reason(buildIndent(ctxFor(rows), 'g2'))).toBe(REFUSAL.depth);
  });

  it('indent nests under the previous sibling, outdent returns after the parent', () => {
    const c = ctxFor(board());
    const ind = ok(buildIndent(c, 'b'));
    expect(rowOf(ind, 'b')).toMatchObject({ parentId: 'a', level: 3 });
    const out = ok(
      buildOutdent(
        ctxFor([...board().slice(0, 2), { ...board()[2], parentId: 'a', level: 3 }]),
        'b',
      ),
    );
    expect(rowOf(out, 'b')).toMatchObject({ parentId: 'g', level: 2 });
    expect(rowOf(out, 'b').position).toBeGreaterThan(rowOf(out, 'a').position);
    expect(reason(buildOutdent(c, 'g'))).toContain('top level');
  });

  it('moveUp and moveDown swap neighbours and refuse at the ends', () => {
    const c = ctxFor(board());
    const up = ok(buildMoveUp(c, 'b'));
    expect(rowOf(up, 'b').position).toBeLessThan(rowOf(up, 'a').position);
    expect(reason(buildMoveUp(c, 'a'))).toContain('first');
    const down = ok(buildMoveDown(c, 'a'));
    expect(rowOf(down, 'a').position).toBeGreaterThan(rowOf(down, 'b').position);
    expect(reason(buildMoveDown(c, 'b'))).toContain('last');
  });

  it('a move keeps num and carries the subtree down a level', () => {
    const rows = [
      row({ id: 'g1', level: 1, num: 1, position: 1000 }),
      row({ id: 'g2', level: 1, num: 2, position: 2000 }),
      leaf('a', 'g2', 0, 1, { num: 3 }),
    ];
    const b = ok(buildIndent(ctxFor(rows), 'g2'));
    expect(rowOf(b, 'g2')).toMatchObject({ level: 2, parentId: 'g1', num: 2 });
    expect(rowOf(b, 'a')).toMatchObject({ level: 3 });
  });

  it('cleans dependencies a structure edit made illegal and reports the count', () => {
    const rows = [
      row({ id: 'g', level: 1, num: 1 }),
      leaf('a', 'g', 0, 1, { num: 2, position: 1000 }),
      leaf('b', 'g', 2, 3, { num: 3, position: 2000 }),
    ];
    const b = ok(buildIndent(ctxFor(rows, [dep('a', 'b')]), 'b'));
    expect(b.depsRemoved).toBe(1);
    expect(b.state.deps.size).toBe(0);
    expect(b.inverse.some((o) => o.kind === 'dep.create')).toBe(true);
  });

  it('delete removes the subtree and its links; the inverse restores both', () => {
    const rows = [...board(), leaf('x', null, 6, 7, { num: 4 })];
    const c = ctxFor(rows, [dep('a', 'x')]);
    const b = ok(buildDeleteRows(c, ['g', 'a']));
    expect(b.ops.filter((o) => o.kind === 'row.delete')).toHaveLength(1); // a is under g
    expect(b.state.rows.has('a')).toBe(false);
    expect(b.depsRemoved).toBe(1);
    expect(b.inverse.map((o) => o.kind)).toEqual(['row.restore', 'dep.create']);
  });

  it('duplicate copies the subtree, remaps internal links, drops external ones, clears ADO ids', () => {
    const rows = [
      row({ id: 'g', level: 1, num: 1, position: 1000 }),
      leaf('c1', 'g', 0, 1, { num: 2, position: 1000, adoId: 90 }),
      leaf('c2', 'g', 2, 3, { num: 3, position: 2000 }),
      row({ id: 'o', level: 1, num: 4, position: 2000 }),
    ];
    const c = ctxFor(rows, [dep('c1', 'c2'), dep('o', 'c1')]);
    const b = ok(buildDuplicateRows(c, ['g']));
    const creates = b.ops.filter((o) => o.kind === 'row.create');
    expect(creates).toHaveLength(3);
    expect(creates[0]).toMatchObject({ row: { name: 'g (copy)', level: 1, num: 5 } });
    expect(creates[1]).toMatchObject({ row: { adoId: null, level: 2 } });
    const depOps = b.ops.filter((o) => o.kind === 'dep.create');
    expect(depOps).toHaveLength(1);
    const ids = creates.map((o) => (o as { row: { id: string } }).row.id);
    expect(depOps[0]).toMatchObject({ dep: { predId: ids[1], succId: ids[2] } });
    // lands right after the original group
    expect(rowOf(b, ids[0]).position).toBeGreaterThan(1000);
    expect(rowOf(b, ids[0]).position).toBeLessThan(2000);
  });
});

describe('paste', () => {
  const rows = () => [
    row({ id: 'g', level: 1, num: 1, position: 1000 }),
    leaf('c1', 'g', 0, 1, { num: 2, position: 1000, adoId: 90 }),
    leaf('c2', 'g', 2, 3, { num: 3, position: 2000 }),
    row({ id: 'h', level: 1, num: 4, position: 2000 }),
    leaf('d1', 'h', 0, 1, { num: 5, position: 1000 }),
  ];

  it('shifts levels to the target: an item pasted after a group becomes a group', () => {
    const c = ctxFor(rows(), [dep('c1', 'c2'), dep('c1', 'd1')]);
    const clip = collectClip(c, ['c1', 'c2']) as NonNullable<ReturnType<typeof collectClip>>;
    const b = ok(buildPaste(c, clip, 'h'));
    const creates = b.ops.filter((o) => o.kind === 'row.create') as {
      row: { level: number; parentId: string | null };
    }[];
    expect(creates.map((o) => o.row.level)).toEqual([1, 1]);
    expect(creates.every((o) => o.row.parentId === null)).toBe(true);
  });

  it('remaps internal links and drops external ones', () => {
    const c = ctxFor(rows(), [dep('c1', 'c2'), dep('c1', 'd1')]);
    const clip = collectClip(c, ['c1', 'c2']) as NonNullable<ReturnType<typeof collectClip>>;
    expect(clip.deps).toHaveLength(2);
    const b = ok(buildPaste(c, clip, 'd1'));
    expect(b.ops.filter((o) => o.kind === 'dep.create')).toHaveLength(1);
  });

  it('keeps the subtree shape and fits depth by shifting up', () => {
    const c = ctxFor(rows());
    const clip = collectClip(c, ['g']) as NonNullable<ReturnType<typeof collectClip>>;
    // Pasting a 2-level subtree after a level-2 item: roots must stay at level 1 or 2.
    const b = ok(buildPaste(c, clip, 'd1'));
    const lv = (b.ops.filter((o) => o.kind === 'row.create') as { row: { level: number } }[]).map(
      (o) => o.row.level,
    );
    expect(Math.max(...lv)).toBeLessThanOrEqual(3);
    expect(lv[0]).toBe(2);
    expect(lv[1]).toBe(3);
  });

  it('drops ADO ids unless this is the first paste after a cut', () => {
    const c = ctxFor(rows());
    const clip = collectClip(c, ['c1']) as NonNullable<ReturnType<typeof collectClip>>;
    const copyPaste = ok(buildPaste(c, clip, 'd1'));
    expect(
      (copyPaste.ops.find((o) => o.kind === 'row.create') as { row: { adoId: number | null } }).row
        .adoId,
    ).toBeNull();
    const cutPaste = ok(buildPaste(c, clip, 'd1', { cutIds: ['c1'], keepAdo: true }));
    expect(
      (cutPaste.ops.find((o) => o.kind === 'row.create') as { row: { adoId: number | null } }).row
        .adoId,
    ).toBe(90);
    expect(cutPaste.ops[0]).toMatchObject({ kind: 'row.delete', id: 'c1' });
    expect(cutPaste.state.rows.has('c1')).toBe(false);
  });

  it('never pastes a cut subtree inside itself', () => {
    const c = ctxFor(rows());
    const clip = collectClip(c, ['g']) as NonNullable<ReturnType<typeof collectClip>>;
    expect(reason(buildPaste(c, clip, 'c1', { cutIds: ['g'], keepAdo: true }))).toContain(
      'inside themselves',
    );
  });

  it('pastes at the end of the board when there is no target', () => {
    const c = ctxFor(rows());
    const clip = collectClip(c, ['d1']) as NonNullable<ReturnType<typeof collectClip>>;
    const b = ok(buildPaste(c, clip, null));
    const created = rowOf(b, b.createdIds[0]);
    expect(created).toMatchObject({ level: 1, parentId: null });
    expect(created.position).toBeGreaterThan(2000);
  });

  it('assigns fresh nums, lowest free first', () => {
    const c = ctxFor(rows());
    const clip = collectClip(c, ['c1', 'c2']) as NonNullable<ReturnType<typeof collectClip>>;
    const b = ok(buildPaste(c, clip, 'h'));
    const nums = (b.ops.filter((o) => o.kind === 'row.create') as { row: { num: number } }[]).map(
      (o) => o.row.num,
    );
    expect(nums).toEqual([6, 7]);
  });
});

describe('dependencies', () => {
  it('refuses self links, ancestor links, loops and duplicates', () => {
    const rows = [...board()];
    const c = ctxFor(rows, [dep('a', 'b')]);
    expect(buildAddDependency(c, 'a', 'a').ok).toBe(false);
    expect(buildAddDependency(c, 'g', 'a').ok).toBe(false);
    expect(reason(buildAddDependency(c, 'b', 'a'))).toContain('loop');
    expect(reason(buildAddDependency(c, 'a', 'b'))).toContain('already linked');
  });

  it('builds a link with a client id', () => {
    const c = ctxFor(board());
    const b = ok(buildAddDependency(c, 'a', 'b', 'SS', 2));
    expect(b.ops[0]).toMatchObject({
      kind: 'dep.create',
      dep: { id: 'n1', type: 'SS', lagDays: 2, strictness: 'flexible' },
    });
  });

  it('stores the board default strictness, or the one asked for', () => {
    const strictBoard = ctxFor(board(), [], { dependencyMode: 'strict' });
    expect(ok(buildAddDependency(strictBoard, 'a', 'b')).ops[0]).toMatchObject({
      dep: { strictness: 'strict' },
    });
    expect(ok(buildAddDependency(strictBoard, 'a', 'b', 'FS', 0, 'flexible')).ops[0]).toMatchObject(
      {
        dep: { strictness: 'flexible' },
      },
    );
    // Record only has no default: new links are flexible.
    const recordOnly = ctxFor(board(), [], { dependencyMode: 'none' });
    expect(ok(buildAddDependency(recordOnly, 'a', 'b')).ops[0]).toMatchObject({
      dep: { strictness: 'flexible' },
    });
  });

  it('patches a link strictness field by field', () => {
    const c = ctxFor(board(), [dep('a', 'b')]);
    const b = ok(buildUpdateDependency(c, 'a>b', { strictness: 'strict' }));
    expect(b.ops[0]).toEqual({
      kind: 'dep.update',
      id: 'a>b',
      fields: { strictness: { from: null, to: 'strict' } },
    });
    expect(ok(buildUpdateDependency(c, 'a>b', { strictness: null })).ops).toEqual([]);
  });
});

describe('tree sanity for the fixtures', () => {
  it('builds', () => {
    expect(buildTree(board()).order.map((r) => r.id)).toEqual(['g', 'a', 'b']);
  });
});

describe('addTags (selection bar, Add tag)', () => {
  it('appends to each row, keeping its own tags and skipping ones it has', () => {
    const rows = [
      row({ id: 'g', level: 1, num: 1, position: 1000 }),
      leaf('a', 'g', 0, 2, { num: 2, position: 1000, tags: ['design'] }),
      leaf('b', 'g', 3, 4, { num: 3, position: 2000, tags: ['Review', 'ops'] }),
    ];
    const b = ok(buildAddTags(ctxFor(rows), ['a', 'b'], [' review ', 'ops', '']));
    expect(rowOf(b, 'a').tags).toEqual(['design', 'review', 'ops']);
    expect(rowOf(b, 'b').tags).toEqual(['Review', 'ops']);
    expect(updates(b).map((u) => u.id)).toEqual(['a']);
  });

  it('refuses nothing to add or no rows', () => {
    const c = ctxFor(board());
    expect(reason(buildAddTags(c, ['a'], [' ', '']))).toBe('Type a tag to add.');
    expect(reason(buildAddTags(c, [], ['x']))).toBe('Select at least one row.');
  });
});
