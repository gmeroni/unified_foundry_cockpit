import { describe, expect, it } from 'vitest';
import { criticalPath } from './cpm';
import { buildTree } from './tree';
import { dep, leaf, row } from './testkit';

// Working-day indices from Monday 2026-03-02 (see testkit wd()).
//
//   A 0-1   B 2-4   C 2-3   D 5-7   E 4-5   F 8-9   K = { K1 10-11, K2 10-12 }
//   FS links: A>B, A>C, B>D, C>E, D>F, E>F, F>K (the link ends on the container)
//   G 0-3 has no link at all.
//
// Forward: A 0-1, B 2-4, C 2-3, D 5-7, E 4-5, F 8-9, K1 10-11, K2 10-12; end = 12.
// Backward from 12: K2 LS 10 (float 0), K1 LS 11 (float 1), F LF 9 (0), D LF 7 (0),
// E LF 7 LS 6 (float 2), B LF 4 (0), C LF 5 LS 4 (float 2), A LF 1 (0).
// Critical: A B D F K2. G is unlinked and never reported.
describe('criticalPath', () => {
  const rows = [
    leaf('A', null, 0, 1),
    leaf('B', null, 2, 4),
    leaf('C', null, 2, 3),
    leaf('D', null, 5, 7),
    leaf('E', null, 4, 5),
    leaf('F', null, 8, 9),
    row({ id: 'K' }),
    leaf('K1', 'K', 10, 11),
    leaf('K2', 'K', 10, 12),
    leaf('G', null, 0, 3),
  ];
  const deps = [
    dep('A', 'B'),
    dep('A', 'C'),
    dep('B', 'D'),
    dep('C', 'E'),
    dep('D', 'F'),
    dep('E', 'F'),
    dep('F', 'K'),
  ];

  it('finds the zero-float chain, expanding a container successor to its leaves', () => {
    expect([...criticalPath(buildTree(rows), deps)].sort()).toEqual(['A', 'B', 'D', 'F', 'K2']);
  });

  it('expands a container predecessor to its leaves', () => {
    // K1 > Z and K2 > Z through the container; Z 13-13. K2 (ends 12) drives Z; K1 has slack.
    const t = buildTree([...rows, leaf('Z', null, 13, 13)]);
    const r = criticalPath(t, [...deps, dep('K', 'Z')]);
    expect([...r].sort()).toEqual(['A', 'B', 'D', 'F', 'K2', 'Z']);
  });

  it('treats a plan gap as slack, not criticality', () => {
    const t = buildTree([leaf('X', null, 0, 1), leaf('Y', null, 6, 8)]);
    const r = criticalPath(t, [dep('X', 'Y')]);
    expect([...r]).toEqual(['Y']);
  });

  it('honours lag: a positive FS lag makes a tight chain critical', () => {
    const t = buildTree([leaf('X', null, 0, 1), leaf('Y', null, 4, 6)]);
    expect([...criticalPath(t, [dep('X', 'Y', 'FS', 2)])].sort()).toEqual(['X', 'Y']);
    expect([...criticalPath(t, [dep('X', 'Y', 'FS', 1)])]).toEqual(['Y']);
  });

  it('SS: start-to-start with lag', () => {
    // X 0-3, Y 1-5, SS lag 1: tight. Y starts later (3-7): X has float 2.
    const tight = buildTree([leaf('X', null, 0, 3), leaf('Y', null, 1, 5)]);
    expect([...criticalPath(tight, [dep('X', 'Y', 'SS', 1)])].sort()).toEqual(['X', 'Y']);
    const loose = buildTree([leaf('X', null, 0, 3), leaf('Y', null, 3, 7)]);
    expect([...criticalPath(loose, [dep('X', 'Y', 'SS', 1)])]).toEqual(['Y']);
  });

  it('FF and SF', () => {
    // FF lag 0: Y must finish no earlier than X. X 0-4, Y 2-4: tight on the end.
    const ff = buildTree([leaf('X', null, 0, 4), leaf('Y', null, 2, 4)]);
    expect([...criticalPath(ff, [dep('X', 'Y', 'FF')])].sort()).toEqual(['X', 'Y']);
    // SF lag 0: Y finishes no earlier than X starts. X 3-6, Y 0-3.
    const sf = buildTree([leaf('X', null, 3, 6), leaf('Y', null, 0, 3)]);
    expect([...criticalPath(sf, [dep('X', 'Y', 'SF')])]).toEqual(['X']);
  });

  it('excludes undated rows and ignores loops', () => {
    const t = buildTree([
      leaf('X', null, 0, 1),
      leaf('U', null, null, null),
      leaf('Y', null, 2, 3),
    ]);
    expect([...criticalPath(t, [dep('X', 'U'), dep('U', 'Y')])]).toEqual([]);
    const loop = buildTree([leaf('X', null, 0, 1), leaf('Y', null, 2, 3)]);
    expect(criticalPath(loop, [dep('X', 'Y'), dep('Y', 'X')]).size).toBe(0);
  });

  it('returns an empty set with no links', () => {
    expect(criticalPath(buildTree(rows), []).size).toBe(0);
  });

  it('skips weekends: a Friday-to-Monday FS is tight', () => {
    const t = buildTree([leaf('X', null, 3, 4), leaf('Y', null, 5, 6)]);
    expect([...criticalPath(t, [dep('X', 'Y')])].sort()).toEqual(['X', 'Y']);
  });
});
