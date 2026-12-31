import { describe, expect, it } from 'vitest';
import { toDay } from './calendar';
import { LINK_REFUSAL_TEXT, canDepend, cleanDeps, depLimit, isViolated } from './deps';
import { buildTree } from './tree';
import { dep, leaf, row, wd } from './testkit';
import type { TlDepType } from '@/domain/timelines';
import { LINK_CASES, LINK_CASE_DEPS, LINK_CASE_ROWS } from '@/domain/timelinesLinks.cases';

const span = (s: number | null, e: number | null) => ({
  start: s === null ? null : wd(s),
  end: e === null ? null : wd(e),
});
const day = (i: number) => toDay(wd(i));

describe('depLimit', () => {
  // pred wd(2)..wd(4) = Wed..Fri
  const pred = span(2, 4);
  it.each<[TlDepType, number, number]>([
    ['FS', -2, 3], // FS: anchor end + 1 + lag -> wd(4) + (-1) = wd(3)
    ['FS', 0, 5], // wd(4) + 1 working day = Monday wd(5)
    ['FS', 3, 8],
    ['SS', -2, 0],
    ['SS', 0, 2],
    ['SS', 3, 5],
    ['FF', -2, 2],
    ['FF', 0, 4],
    ['FF', 3, 7],
    ['SF', -2, 0],
    ['SF', 0, 2],
    ['SF', 3, 5],
  ])('%s lag %i', (type, lagDays, expected) => {
    expect(depLimit(pred, { type, lagDays })).toBe(day(expected));
  });
  it('falls back to the other date, and is null when the predecessor is undated', () => {
    expect(depLimit(span(null, 4), { type: 'SS', lagDays: 0 })).toBe(day(4));
    expect(depLimit(span(2, null), { type: 'FF', lagDays: 0 })).toBe(day(2));
    expect(depLimit(span(null, null), { type: 'FS', lagDays: 0 })).toBeNull();
  });
  it('FS lag -1 returns the anchor itself (addWork with k = 0)', () => {
    expect(depLimit(pred, { type: 'FS', lagDays: -1 })).toBe(day(4));
  });
  it('uses the mask', () => {
    // Sunday-to-Thursday week: Thursday + 1 working day = Sunday.
    expect(
      depLimit({ start: '2026-03-05', end: '2026-03-05' }, { type: 'FS', lagDays: 0 }, 79),
    ).toBe(toDay('2026-03-08'));
  });
});

describe('isViolated', () => {
  const pred = span(2, 4);
  it.each<[TlDepType, number, number, number, boolean]>([
    // type, lag, succ start, succ end, expected
    ['FS', 0, 5, 6, false],
    ['FS', 0, 4, 6, true],
    ['FS', 3, 7, 9, true],
    ['FS', 3, 8, 9, false],
    ['FS', -2, 3, 5, false],
    ['FS', -2, 2, 5, true],
    ['SS', 0, 2, 6, false],
    ['SS', 0, 1, 6, true],
    ['SS', 3, 4, 6, true],
    ['SS', 3, 5, 6, false],
    ['SS', -2, 0, 6, false],
    ['FF', 0, 1, 4, false],
    ['FF', 0, 1, 3, true],
    ['FF', 3, 1, 6, true],
    ['FF', 3, 1, 7, false],
    ['FF', -2, 0, 2, false],
    ['FF', -2, 0, 1, true],
    ['SF', 0, 0, 2, false],
    ['SF', 0, 0, 1, true],
    ['SF', 3, 0, 5, false],
    ['SF', 3, 0, 4, true],
    ['SF', -2, 0, 0, false],
  ])('%s lag %i succ %i-%i is violated: %s', (type, lagDays, s, e, expected) => {
    expect(isViolated(pred, span(s, e), { type, lagDays })).toBe(expected);
  });
  it('compares the other date when the successor lacks the one it needs', () => {
    expect(isViolated(pred, span(null, 3), { type: 'FS', lagDays: 0 })).toBe(true); // *S falls back to end
    expect(isViolated(pred, span(1, null), { type: 'FF', lagDays: 0 })).toBe(true); // *F falls back to start
  });
  it('is never violated with a missing date on either side', () => {
    expect(isViolated(span(null, null), span(0, 1), { type: 'FS', lagDays: 0 })).toBe(false);
    expect(isViolated(pred, span(null, null), { type: 'FS', lagDays: 0 })).toBe(false);
  });
});

describe('canDepend', () => {
  const rows = [
    row({ id: 'G' }),
    leaf('A', 'G', 0, 1),
    leaf('B', 'G', 2, 3),
    row({ id: 'H' }),
    leaf('C', 'H', 4, 5),
    leaf('D', 'H', 6, 7),
    leaf('Z', 'H', 6, 7, { deletedAt: '2026-01-01T00:00:00Z' }),
  ];
  const tree = buildTree(rows);
  it('accepts an ordinary link', () => {
    expect(canDepend(tree, [], 'A', 'C')).toEqual({ ok: true });
    expect(canDepend(tree, [], 'G', 'C')).toEqual({ ok: true }); // container to leaf elsewhere
  });
  it('refuses a self link', () => {
    const r = canDepend(tree, [], 'A', 'A');
    expect(r.ok).toBe(false);
  });
  it('refuses a missing or deleted row', () => {
    expect(canDepend(tree, [], 'A', 'nope').ok).toBe(false);
    expect(canDepend(tree, [], 'nope', 'A').ok).toBe(false);
    expect(canDepend(tree, [], 'A', 'Z').ok).toBe(false);
  });
  it('refuses ancestor and descendant pairs, both ways', () => {
    expect(canDepend(tree, [], 'G', 'A').ok).toBe(false);
    expect(canDepend(tree, [], 'A', 'G').ok).toBe(false);
  });
  it('refuses a cycle, direct and transitive', () => {
    const deps = [dep('A', 'C'), dep('C', 'D')];
    expect(canDepend(tree, deps, 'C', 'A').ok).toBe(false);
    expect(canDepend(tree, deps, 'D', 'A').ok).toBe(false);
    expect(canDepend(tree, deps, 'A', 'D').ok).toBe(true);
    expect(canDepend(tree, deps, 'B', 'A').ok).toBe(true);
  });
  it('gives one plain sentence per reason, all different', () => {
    const reasons = [
      canDepend(tree, [], 'A', 'A'),
      canDepend(tree, [], 'A', 'nope'),
      canDepend(tree, [], 'G', 'A'),
      canDepend(tree, [dep('A', 'C')], 'C', 'A'),
    ].map((r) => (r.ok ? '' : r.reason));
    expect(new Set(reasons).size).toBe(4);
    for (const r of reasons) expect(r).toMatch(/^[A-Z][^.]*\.$/);
  });
});

// The same table db/timelinesOps.test.ts runs against the server's applier.
describe('canDepend agrees with the server (shared case table)', () => {
  const tree = buildTree(
    LINK_CASE_ROWS.map((r) =>
      row({
        id: r.id,
        parentId: r.parentId,
        level: r.level,
        deletedAt: r.deleted ? '2026-01-01T00:00:00Z' : null,
      }),
    ),
  );
  const deps = LINK_CASE_DEPS.map((d) => dep(d.predId, d.succId));
  it.each(LINK_CASES)('$name', (c) => {
    const verdict = canDepend(tree, deps, c.predId, c.succId);
    expect(verdict).toEqual(
      c.expect === null ? { ok: true } : { ok: false, reason: LINK_REFUSAL_TEXT[c.expect] },
    );
  });
});

describe('cleanDeps', () => {
  const tree = buildTree([
    row({ id: 'G' }),
    leaf('A', 'G', 0, 1),
    leaf('B', 'G', 2, 3),
    row({ id: 'H' }),
    leaf('C', 'H', 4, 5),
    leaf('D', 'H', 6, 7, { deletedAt: '2026-01-01T00:00:00Z' }),
  ]);
  it('keeps valid links and drops duplicates, self, missing, related and loops', () => {
    const good = dep('A', 'C');
    const dup = { ...dep('A', 'C', 'SS', 2), id: 'dup' };
    const self = dep('B', 'B');
    const gone = dep('A', 'D');
    const gone2 = dep('nope', 'A');
    const rel = dep('G', 'B');
    const ok2 = dep('C', 'B');
    const loop = dep('B', 'A', 'FS', 0); // A->C->B, so B->A closes a loop
    const r = cleanDeps(tree, [good, dup, self, gone, gone2, rel, ok2, loop]);
    expect(r.kept).toEqual([good, ok2]);
    expect(r.dropped).toEqual([dup, self, gone, gone2, rel, loop]);
  });
  it('is a no-op on a clean list', () => {
    const deps = [dep('A', 'C'), dep('C', 'B')];
    expect(cleanDeps(tree, deps)).toEqual({ kept: deps, dropped: [] });
  });
});
